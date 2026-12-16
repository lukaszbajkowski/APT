from datetime import date, timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, HTTPException, Request, Response, status
from pydantic import BaseModel, Field, StringConstraints, field_validator
from sqlalchemy import func, select, update
from sqlalchemy.orm import Session

from app import mailer, notify, totp
from app.audit import audit, client_ip, user_agent
from app.config import get_settings
from app.crypto import decrypt_secret, encrypt_secret
from app.deps import (
    Auth,
    AuthMfaPending,
    AuthMfaSetup,
    AuthPwChange,
    DbSession,
    mfa_setup_pending,
    session_cookie,
    set_active_cookie,
    set_session_cookies,
    simulated,
    utcnow,
)
from app.models import AuditLog, PasswordToken, Role, User, UserSession
from app.schemas import ChangePasswordIn, LoginIn, MeOut, UserOut
from app.security import (
    hash_password,
    new_token,
    password_needs_rehash,
    password_problems,
    token_hash,
    verify_password,
)

router = APIRouter(prefix="/api/auth", tags=["auth"])

INVALID_CREDENTIALS = "Nieprawidłowy login lub hasło."


# Sesja czekająca na kod 2FA wygasa szybko.
MFA_PENDING_MINUTES = 10


def _me(user: User, sess: UserSession) -> MeOut:
    return MeOut(
        user=UserOut.model_validate(user),
        csrf_token=sess.csrf_token,
        session_idle_minutes=get_settings().session_idle_minutes,
        mfa_pending=sess.mfa_pending,
        mfa_setup_required=mfa_setup_pending(user, sess),
        recovery_codes_left=user.recovery_codes_left,
        real_role=sess.user.role.value,
        sim_role=sess.sim_role if sess.user.role == Role.admin else None,
        sim_agency_id=sess.sim_agency_id,
        sim_department_id=sess.sim_department_id,
        demo=get_settings().demo,
        demo_url=(get_settings().demo_url or None)
        if sess.user.role == Role.admin and not get_settings().demo
        else None,
        demo_home_url=(get_settings().demo_home_url or None) if get_settings().demo else None,
        tour_pending=sess.user.tour_done_at is None,
        seen_hints=list(sess.user.seen_hints or []),
        nav_side=sess.user.nav_side if sess.user.nav_side in ("right", "dock") else "left",
        prefs=dict(sess.user.prefs or {}),
    )


class SimulateIn(BaseModel):
    role: Role | None = None  # None = koniec symulacji
    agency_id: int | None = None
    department_id: int | None = None


def _register_failure(db: Session, user: User, request: Request, action: str, **details: object) -> bool:
    """Liczy nieudaną próbę (hasło lub kod 2FA). Zwraca True, jeśli konto zostało zablokowane."""
    settings = get_settings()
    user.failed_login_count += 1
    info: dict[str, object] = {"failed_count": user.failed_login_count, **details}
    locked = False
    if user.failed_login_count >= settings.login_max_failures:
        user.locked_until = utcnow() + timedelta(minutes=settings.login_lock_minutes)
        user.failed_login_count = 0
        info["locked"] = True
        locked = True
        notify.security_notice(
            user,
            f"konto zablokowano na {settings.login_lock_minutes} min po kilku nieudanych próbach logowania",
        )
    audit(db, request, action, user=user, details=info)
    return locked


THROTTLED = "Zbyt wiele nieudanych prób logowania. Spróbuj ponownie za kilkanaście minut."
GLOBAL_FAILURES = 30  # nieudane próby na jeden login z wielu adresów w ciągu godziny


def _throttled(db: Session, username: str, request: Request) -> bool:
    """Czy logowanie jest wstrzymane: za dużo porażek z tego adresu IP dla tego loginu albo bardzo dużo
    z wielu adresów. Działa tak samo dla loginów istniejących i nieistniejących, a cudze próby
    nie blokują konta samego użytkownika (osobny licznik na adres IP)."""
    s = get_settings()
    now = utcnow()
    ip = client_ip(request)
    base = (AuditLog.action == "login_failed", AuditLog.username == username)
    per_ip = db.scalar(
        select(func.count()).where(
            *base,
            AuditLog.ip.is_not_distinct_from(ip),
            AuditLog.ts > now - timedelta(minutes=s.login_lock_minutes),
        )
    )
    if (per_ip or 0) >= s.login_max_failures:
        return True
    total = db.scalar(select(func.count()).where(*base, AuditLog.ts > now - timedelta(hours=1)))
    return (total or 0) >= GLOBAL_FAILURES


@router.post("/login", response_model=MeOut)
def login(body: LoginIn, request: Request, response: Response, db: DbSession) -> MeOut:
    settings = get_settings()
    if settings.demo:
        # piaskownica: wejście tylko przepustką z aplikacji (admin demo nie ma znanego hasła)
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Tryb demo otwiera się z aplikacji: menu konta → Otwórz tryb demo.",
        )
    username = body.username.strip().lower()
    now = utcnow()

    user = db.scalar(select(User).where(User.username == username))

    if _throttled(db, username, request):
        audit(db, request, "login_blocked", user=user, username=username[:64], details={"reason": "throttle"})
        db.commit()
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, detail=THROTTLED, headers={"Retry-After": "900"}
        )

    # konta pracowników logują się wyłącznie kluczem dostępu – hasłem nigdy
    password_ok = verify_password(user.password_hash if user else None, body.password) and not (
        user is not None and user.role == Role.employee
    )

    if user is None or not password_ok or not user.is_active:
        if user is not None and not password_ok:
            audit(db, request, "login_failed", user=user)
            db.flush()
            if _throttled(db, username, request):
                notify.security_notice(
                    user,
                    f"wstrzymano logowanie na {settings.login_lock_minutes} min po kilku nieudanych próbach",
                )
        elif user is not None:
            audit(db, request, "login_failed", user=user, details={"reason": "inactive"})
        else:
            audit(db, request, "login_failed", username=username[:64], details={"reason": "unknown"})
        db.commit()
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, detail=INVALID_CREDENTIALS)

    # blokada po błędnych kodach 2FA: widoczna tylko dla kogoś, kto zna poprawne hasło
    if user.locked_until is not None and user.locked_until > now:
        audit(db, request, "login_blocked", user=user)
        db.commit()
        minutes = max(1, int((user.locked_until - now).total_seconds() // 60) + 1)
        raise HTTPException(
            status.HTTP_423_LOCKED,
            detail=(
                "Konto jest tymczasowo zablokowane po zbyt wielu błędnych kodach. "
                f"Spróbuj ponownie za {minutes} min albo poproś administratora o odblokowanie."
            ),
        )

    if password_needs_rehash(user.password_hash):
        user.password_hash = hash_password(body.password)

    pending = user.mfa_enabled
    if not pending:
        user.failed_login_count = 0
        user.locked_until = None
        user.last_login_at = now

    token = new_token()
    sess = UserSession(
        token_hash=token_hash(token),
        csrf_token=new_token(),
        user_id=user.id,
        last_seen_at=now,
        expires_at=now
        + (
            timedelta(minutes=MFA_PENDING_MINUTES) if pending else timedelta(hours=settings.session_max_hours)
        ),
        ip=client_ip(request),
        user_agent=user_agent(request),
        mfa_pending=pending,
    )
    db.add(sess)
    if not pending:
        audit(db, request, "login", user=user)
    db.commit()

    set_session_cookies(response, user.id, token)
    return _me(user, sess)


@router.post("/logout", status_code=status.HTTP_204_NO_CONTENT)
def logout(
    ctx: AuthMfaPending, request: Request, response: Response, db: DbSession, reason: str | None = None
) -> None:
    ctx.session.revoked_at = utcnow()
    audit(db, request, "logout", user=ctx.user, details={"reason": "idle"} if reason == "idle" else None)
    db.commit()
    # wylogowanie dotyczy tylko tego konta; pozostałe zalogowane konta zostają
    response.delete_cookie(session_cookie(ctx.session.user_id), path="/api")


class AccountOut(BaseModel):
    id: int
    username: str
    full_name: str
    role: str


@router.get("/accounts", response_model=list[AccountOut])
def accounts(request: Request, db: DbSession) -> list[AccountOut]:
    """Konta zalogowane w tej przeglądarce (z ważną sesją) – do przełącznika kont."""
    prefix = get_settings().session_cookie_name + "_"
    now = utcnow()
    out: list[AccountOut] = []
    for name, token in request.cookies.items():
        suffix = name[len(prefix) :]
        if not name.startswith(prefix) or not suffix.isdigit():
            continue
        sess = db.scalar(select(UserSession).where(UserSession.token_hash == token_hash(token)))
        if (
            sess is None
            or sess.revoked_at is not None
            or sess.expires_at <= now
            or sess.mfa_pending
            or not sess.user.is_active
            or str(sess.user_id) != suffix
        ):
            continue
        u = sess.user
        out.append(AccountOut(id=u.id, username=u.username, full_name=u.full_name, role=u.role.value))
    return sorted(out, key=lambda a: a.id)


@router.post("/active", status_code=status.HTTP_204_NO_CONTENT)
def set_active(ctx: AuthPwChange, response: Response) -> None:
    """Zapamiętuje konto jako domyślne dla nowych kart tej przeglądarki."""
    set_active_cookie(response, ctx.session.user_id)


class TourIn(BaseModel):
    done: bool = True


@router.post("/tour", status_code=status.HTTP_204_NO_CONTENT)
def set_tour(body: TourIn, ctx: AuthPwChange, db: DbSession) -> None:
    """Oprowadzenie skończone albo pominięte (done) – albo do pokazania ponownie (not done)."""
    ctx.session.user.tour_done_at = utcnow() if body.done else None
    db.commit()


class HintIn(BaseModel):
    key: str = Field(min_length=3, max_length=120, pattern=r"^(phone|desktop):/")


@router.post("/hint-seen", status_code=status.HTTP_204_NO_CONTENT)
def hint_seen(body: HintIn, ctx: AuthPwChange, db: DbSession) -> None:
    """„Pierwszy raz tutaj?” zamknięte na tym rodzaju urządzenia – nie wraca w innej przeglądarce."""
    u = ctx.session.user
    keys = list(u.seen_hints or [])
    if body.key not in keys and len(keys) < 300:
        u.seen_hints = [*keys, body.key]
        db.commit()


class NavSideIn(BaseModel):
    side: Literal["left", "right", "dock"]


@router.post("/nav-side", status_code=status.HTTP_204_NO_CONTENT)
def nav_side(body: NavSideIn, ctx: AuthPwChange, db: DbSession) -> None:
    """Strona menu bocznego na komputerze – zapamiętana na koncie."""
    ctx.session.user.nav_side = body.side
    db.commit()


class QuietIn(BaseModel):
    model_config = {"extra": "forbid"}
    start: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    weekend: bool = False


class PilotIn(BaseModel):
    model_config = {"extra": "forbid"}
    agency_id: int
    department_id: int | None = None
    start: date


class PrefsIn(BaseModel):
    """Zmieniane ustawienia; null usuwa ustawienie (wraca domyślne)."""

    model_config = {"extra": "forbid"}
    start: (
        Literal[
            "/",
            "/pracownicy",
            "/skaner",
            "/wiadomosci",
            "/komunikaty",
            "/zadania",
            "/szkolenia",
            "/dokumenty-pobytowe",
            "/braki",
            "/zgloszenia",
            "/zestawienia",
            "/raporty",
            "/moje-konto",
            "/moje-konto/do-podpisu",
            "/moje-konto/komunikaty",
            "/moje-konto/wiadomosci",
            "/moje-konto/dane",
        ]
        | None
    ) = None
    # kolumny tabeli Pracownicy (komputer) – widoczne, w tej kolejności; nazwisko zawsze pierwsze
    emp_cols: list[Literal["number", "agency", "department", "position", "hire", "attention"]] | None = Field(
        default=None, max_length=6
    )
    emp_phones: list[Literal["pl", "abroad"]] | None = Field(default=None, max_length=2)

    # pasek u dołu (komputer): wielkość, powiększanie, przezroczystość 0–100, podpisy, ikony na pasku
    density: Literal["comfortable", "compact"] | None = None
    # Wiadomości (kadry): zakładka po wejściu; brak = automatycznie
    msg_tab: Literal["new", "in_progress", "done"] | None = None
    # godziny ciszy (kadry): bez powiadomień push i bez „dostępne teraz”; czas polski, przez północ dozwolone
    quiet: QuietIn | None = None
    # „Ogranicz ruch” ręcznie; brak = jak w systemie
    motion: Literal["reduce"] | None = None
    # dźwięki: głośność dzwonka 0–100 (0 = bez dźwięku), sygnał nowej wiadomości przy otwartej aplikacji
    sound_ring: int | None = Field(default=None, ge=0, le=100)
    sound_msg: bool | None = None
    dock_size: int | None = Field(default=None, ge=0, le=100)
    dock_mag: int | None = Field(default=None, ge=0, le=100)
    dock_alpha: int | None = Field(default=None, ge=0, le=100)
    dock_labels: bool | None = None
    dock_items: list[Annotated[str, StringConstraints(pattern=r"^/[a-z0-9/-]{0,40}$")]] | None = Field(
        default=None, max_length=30
    )

    # okno notatki po zakończonej rozmowie głosowej (domyślnie włączone)
    call_note: bool | None = None
    call_note_missed: bool | None = None  # to samo po nieodebranej / odrzuconej
    # ekran „Pilot” (administrator): agencja, wydział i data startu
    pilot: PilotIn | None = None
    # przypięte pozycje menu bocznego (komputer), w tej kolejności
    pins: list[Annotated[str, StringConstraints(pattern=r"^/[a-z0-9/-]{0,40}$")]] | None = Field(
        default=None, max_length=30
    )

    @field_validator("emp_cols", "emp_phones", "dock_items", "pins")
    @classmethod
    def _unique(cls, v: list[str] | None) -> list[str] | None:
        if v is not None and len(set(v)) != len(v):
            raise ValueError("Kolumny nie mogą się powtarzać.")
        return v


@router.patch("/prefs", response_model=dict)
def set_prefs(body: PrefsIn, ctx: AuthPwChange, db: DbSession) -> dict:
    """Ustawienia konta (np. ekran startowy) – zapamiętane na koncie, w każdej przeglądarce."""
    u = ctx.session.user
    prefs = dict(u.prefs or {})
    for k, v in body.model_dump(exclude_unset=True).items():
        if v is None:
            prefs.pop(k, None)
        else:
            prefs[k] = v.isoformat() if hasattr(v, "isoformat") else v
    if isinstance(prefs.get("pilot"), dict) and "start" in prefs["pilot"]:
        prefs["pilot"] = {**prefs["pilot"], "start": str(prefs["pilot"]["start"])}
    u.prefs = prefs
    db.commit()
    if "quiet" in body.model_fields_set:
        from app import live

        live.update_prefs(u.id, prefs)
    return prefs


@router.get("/me", response_model=MeOut)
def me(ctx: AuthMfaPending) -> MeOut:
    return _me(ctx.user, ctx.session)


@router.post("/change-password", response_model=MeOut)
def change_password(body: ChangePasswordIn, ctx: AuthPwChange, request: Request, db: DbSession) -> MeOut:
    user = ctx.user
    if not verify_password(user.password_hash, body.current_password):
        audit(db, request, "password_change_failed", user=user)
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Obecne hasło jest nieprawidłowe.")
    if body.new_password == body.current_password:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nowe hasło musi być inne niż obecne.")
    problems = password_problems(body.new_password, user.username)
    if problems:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=" ".join(problems))

    now = utcnow()
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.password_changed_at = now
    # Wylogowujemy pozostałe sesje tego użytkownika.
    db.execute(
        update(UserSession)
        .where(
            UserSession.user_id == user.id,
            UserSession.id != ctx.session.id,
            UserSession.revoked_at.is_(None),
        )
        .values(revoked_at=now)
    )
    audit(db, request, "password_changed", user=user)
    db.commit()
    notify.security_notice(user, "zmieniono hasło")
    return _me(user, ctx.session)


# --- logowanie dwuetapowe ------------------------------------------------------


class MfaCodeIn(BaseModel):
    code: str = Field(min_length=6, max_length=20)


class MfaSetupOut(BaseModel):
    secret: str
    otpauth_uri: str
    qr_svg: str


class RecoveryCodesOut(BaseModel):
    recovery_codes: list[str]
    me: MeOut


class MfaDisableIn(BaseModel):
    password: str = Field(min_length=1, max_length=256)


def _check_totp(user: User, code: str) -> int | None:
    if user.totp_secret_enc is None:
        return None
    return totp.verify(decrypt_secret(user.totp_secret_enc), code, user.totp_last_step)


def _new_recovery_codes(user: User) -> list[str]:
    codes = totp.new_recovery_codes()
    user.recovery_codes = [totp.hash_recovery(c) for c in codes]
    return codes


@router.post("/mfa/verify", response_model=MeOut)
def mfa_verify(body: MfaCodeIn, ctx: AuthMfaPending, request: Request, db: DbSession) -> MeOut:
    """Drugi krok logowania: kod z aplikacji albo kod zapasowy."""
    user, sess = ctx.user, ctx.session
    if not sess.mfa_pending:
        return _me(user, sess)

    now = utcnow()
    if user.locked_until is not None and user.locked_until > now:
        raise HTTPException(status.HTTP_423_LOCKED, detail="Konto jest tymczasowo zablokowane.")

    method = None
    step = _check_totp(user, body.code)
    if step is not None:
        user.totp_last_step = step
        method = "totp"
    else:
        remaining = totp.use_recovery(user.recovery_codes or [], body.code)
        if remaining is not None:
            user.recovery_codes = remaining
            method = "recovery"

    if method is None:
        if _register_failure(db, user, request, "mfa_failed"):
            sess.revoked_at = now
            db.commit()
            raise HTTPException(
                status.HTTP_423_LOCKED,
                detail="Zbyt wiele błędnych kodów. Konto zostało tymczasowo zablokowane.",
            )
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowy kod. Spróbuj ponownie.")

    settings = get_settings()
    sess.mfa_pending = False
    sess.expires_at = now + timedelta(hours=settings.session_max_hours)
    sess.last_seen_at = now
    user.failed_login_count = 0
    user.locked_until = None
    user.last_login_at = now
    audit(db, request, "login", user=user, details={"mfa": method})
    if method == "recovery":
        audit(db, request, "mfa_recovery_used", user=user, details={"left": user.recovery_codes_left})
    db.commit()
    return _me(user, sess)


@router.post("/mfa/setup", response_model=MfaSetupOut)
def mfa_setup(ctx: AuthMfaSetup, db: DbSession) -> MfaSetupOut:
    """Nowy sekret do zeskanowania. Logowanie dwuetapowe włącza się dopiero po podaniu kodu."""
    user = ctx.user
    if user.mfa_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Logowanie dwuetapowe jest już włączone.")
    secret = totp.new_secret()
    user.totp_secret_enc = encrypt_secret(secret)
    user.totp_last_step = None
    db.commit()
    uri = totp.provisioning_uri(secret, user.username)
    return MfaSetupOut(secret=totp.secret_display(secret), otpauth_uri=uri, qr_svg=totp.qr_svg(uri))


@router.post("/mfa/enable", response_model=RecoveryCodesOut)
def mfa_enable(body: MfaCodeIn, ctx: AuthMfaSetup, request: Request, db: DbSession) -> RecoveryCodesOut:
    user = ctx.user
    if user.mfa_enabled:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Logowanie dwuetapowe jest już włączone.")
    if user.totp_secret_enc is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Najpierw wygeneruj kod QR.")
    step = _check_totp(user, body.code)
    if step is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Kod się nie zgadza. Sprawdź, czy zegar w telefonie jest ustawiony automatycznie.",
        )
    user.totp_last_step = step
    user.totp_enabled_at = utcnow()
    codes = _new_recovery_codes(user)
    audit(db, request, "mfa_enabled", user=user)
    db.commit()
    return RecoveryCodesOut(recovery_codes=codes, me=_me(user, ctx.session))


@router.post("/mfa/recovery-codes", response_model=RecoveryCodesOut)
def mfa_new_recovery_codes(
    body: MfaCodeIn, ctx: AuthMfaSetup, request: Request, db: DbSession
) -> RecoveryCodesOut:
    """Nowe kody zapasowe (stare przestają działać). Wymaga aktualnego kodu z aplikacji."""
    user = ctx.user
    if not user.mfa_enabled:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Logowanie dwuetapowe nie jest włączone.")
    step = _check_totp(user, body.code)
    if step is None:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowy kod z aplikacji.")
    user.totp_last_step = step
    codes = _new_recovery_codes(user)
    audit(db, request, "mfa_recovery_regenerated", user=user)
    db.commit()
    return RecoveryCodesOut(recovery_codes=codes, me=_me(user, ctx.session))


@router.post("/mfa/disable", response_model=MeOut)
def mfa_disable(body: MfaDisableIn, ctx: AuthMfaSetup, request: Request, db: DbSession) -> MeOut:
    user = ctx.user
    if user.mfa_required:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN,
            detail="Dla Twojej roli logowanie dwuetapowe jest obowiązkowe.",
        )
    if not verify_password(user.password_hash, body.password):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowe hasło.")
    totp.clear(user)
    audit(db, request, "mfa_disabled", user=user)
    db.commit()
    notify.security_notice(user, "wyłączono logowanie dwuetapowe")
    return _me(user, ctx.session)


# --- reset hasła e-mailem ------------------------------------------------------

RESET_LIMIT_PER_HOUR = 3


class ResetRequestIn(BaseModel):
    login: str = Field(min_length=1, max_length=254)


class ResetConfirmIn(BaseModel):
    token: str = Field(min_length=10, max_length=200)
    new_password: str = Field(min_length=1, max_length=256)


class ResetCheckOut(BaseModel):
    valid: bool
    username: str | None = None
    purpose: str | None = None


class AuthConfigOut(BaseModel):
    password_reset: bool
    # piaskownica demo: zamiast formularza – „otwórz demo z aplikacji” (link do prawdziwej aplikacji)
    demo: bool = False
    demo_home_url: str | None = None


@router.get("/config", response_model=AuthConfigOut)
def auth_config() -> AuthConfigOut:
    s = get_settings()
    return AuthConfigOut(
        password_reset=mailer.enabled(),
        demo=s.demo,
        demo_home_url=(s.demo_home_url or None) if s.demo else None,
    )


@router.post("/password-reset/request", status_code=status.HTTP_202_ACCEPTED)
def password_reset_request(body: ResetRequestIn, request: Request, db: DbSession) -> dict[str, str]:
    """Zawsze ta sama odpowiedź – nie zdradzamy, czy login / e-mail istnieje."""
    ok = {"message": "Jeśli konto istnieje i ma adres e-mail, wysłaliśmy link do ustawienia nowego hasła."}
    if not mailer.enabled():
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Reset hasła e-mailem nie jest włączony.")
    value = body.login.strip().lower()
    user = db.scalar(select(User).where((User.username == value) | (User.email == value)))
    if user is None or not user.is_active or not user.email:
        audit(db, request, "password_reset_requested", username=value[:64], details={"sent": False})
        db.commit()
        return ok
    now = utcnow()
    recent = db.scalar(
        select(func.count())
        .select_from(PasswordToken)
        .where(PasswordToken.user_id == user.id, PasswordToken.created_at >= now - timedelta(hours=1))
    )
    if (recent or 0) >= RESET_LIMIT_PER_HOUR:
        audit(
            db, request, "password_reset_requested", user=user, details={"sent": False, "rate_limited": True}
        )
        db.commit()
        return ok
    token = notify.create_token(db, user, "reset", now)
    audit(db, request, "password_reset_requested", user=user, details={"sent": True})
    db.commit()
    notify.send_reset(user, token)
    return ok


@router.get("/password-reset/check", response_model=ResetCheckOut)
def password_reset_check(token: str, db: DbSession) -> ResetCheckOut:
    t = notify.find_token(db, token, utcnow())
    if t is None:
        return ResetCheckOut(valid=False)
    return ResetCheckOut(valid=True, username=t.user.username, purpose=t.purpose)


@router.post("/password-reset/confirm", status_code=status.HTTP_204_NO_CONTENT)
def password_reset_confirm(body: ResetConfirmIn, request: Request, db: DbSession) -> None:
    now = utcnow()
    t = notify.find_token(db, body.token, now)
    if t is None:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="Link wygasł albo został już użyty. Poproś o nowy.",
        )
    user = t.user
    problems = password_problems(body.new_password, user.username)
    if problems:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=" ".join(problems))
    user.password_hash = hash_password(body.new_password)
    user.must_change_password = False
    user.password_changed_at = now
    user.failed_login_count = 0
    user.locked_until = None
    t.used_at = now
    db.execute(
        update(UserSession)
        .where(UserSession.user_id == user.id, UserSession.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    audit(db, request, "password_set_by_link", user=user, details={"purpose": t.purpose})
    db.commit()
    notify.security_notice(user, "ustawiono nowe hasło przez link z e-maila")


@router.post("/simulate", response_model=MeOut)
def simulate(body: SimulateIn, ctx: Auth, request: Request, db: DbSession) -> MeOut:
    """Administrator ogląda aplikację z uprawnieniami innej roli (do czasu wyłączenia / wylogowania)."""
    sess = ctx.session
    if sess.user.role != Role.admin:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Symulacja uprawnień jest dostępna tylko dla administratora."
        )
    role = None if body.role in (None, Role.admin) else body.role
    sess.sim_role = role.value if role else None
    if role == Role.agency and not body.agency_id:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wybierz APT, której konto chcesz symulować.")
    sess.sim_agency_id = body.agency_id if role == Role.agency else None
    sess.sim_department_id = body.department_id if role == Role.manager else None
    audit(
        db,
        request,
        "role_simulation",
        user=sess.user,
        details={
            "role": sess.sim_role,
            "agency_id": sess.sim_agency_id,
            "department_id": sess.sim_department_id,
        },
    )
    db.commit()
    db.refresh(sess)
    return _me(simulated(sess.user, sess), sess)
