"""„Moje konto” pracownika: własne dane (odczyt), historia zatrudnienia, zdjęcie i kontakt z potwierdzeniem.

Imię, nazwisko, płeć, obywatelstwo, PESEL i daty zmieniają wyłącznie kadry (poza aplikacją, po dokumencie).
Pracownik sam zmienia zdjęcie oraz telefon i e-mail – kontakt zapisuje się dopiero po wpisaniu kodu
wysłanego SMS-em / e-mailem na nowy adres.
"""

import re
import secrets
from datetime import timedelta
from typing import Annotated, Literal

from fastapi import APIRouter, File, HTTPException, Request, Response, UploadFile, status
from pydantic import BaseModel, Field
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app import contacts, crypto, mailer, photos, sms, storage
from app.audit import audit
from app.deps import Auth, DbSession, utcnow
from app.emails import Email
from app.models import ContactVerification, Employee, Role, User
from app.routers.employees import EnhanceOut, enhance_uploaded, format_number, store_uploaded_photo
from app.routers.lifecycle import AssignmentOut, PeriodOut, build_timeline
from app.security import token_hash

router = APIRouter(prefix="/api/me", tags=["me"])

CODE_MINUTES = 15
MAX_ATTEMPTS = 5
MAX_SENDS_PER_HOUR = 5
_EMAIL = re.compile(r"^[^@\s]+@[^@\s]+\.[^@\s]{2,}$")
# phone – telefon polski (+48), abroad – telefon zagraniczny (najwyżej po jednym), email
Kind = Literal["phone", "abroad", "email"]


def _hash_kind(kind: str) -> str:
    """Oba telefony liczą skrót tak samo – ten sam numer nie może być u dwóch osób w żadnym polu."""
    return "email" if kind == "email" else "phone"


def _me_employee(ctx: Auth, db: DbSession) -> Employee:
    if ctx.user.role != Role.employee or ctx.user.employee_id is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    e = db.get(Employee, ctx.user.employee_id)
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono pracownika.")
    return e


class MyEmployeeOut(BaseModel):
    number: str
    first_name: str
    last_name: str
    sex: str | None
    birth_date: str | None
    pesel_masked: str | None
    country: str | None
    agency: str | None
    department: str | None
    position: str | None
    hire_date: str | None
    termination_date: str | None
    status: str
    has_photo: bool
    photo_version: str | None
    phone: str | None
    phone_verified: bool
    phone_abroad: str | None
    phone_abroad_verified: bool
    email: str | None
    email_verified: bool
    has_passkey: bool
    # karta w aplikacji: valid / blocked (czasowo, przez kadry) / invalid (koniec zatrudnienia)
    card_status: str


def card_status(e: Employee) -> str:
    if e.status.value == "terminated":
        return "invalid"
    return "blocked" if e.card_blocked else "valid"


class CardKeyOut(BaseModel):
    prefix: str
    number: int
    key: str
    window: int
    now: float


@router.get("/card-key", response_model=CardKeyOut)
def my_card_key(ctx: Auth, db: DbSession) -> CardKeyOut:
    """Klucz do kodu karty w aplikacji (telefon liczy kod sam, także bez zasięgu)."""
    import base64
    import time

    from app import vcard

    e = _me_employee(ctx, db)
    if e.status.value == "terminated":
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Karta jest nieaktywna.")
    return CardKeyOut(
        prefix=vcard.PREFIX,
        number=e.number,
        key=base64.b64encode(vcard.employee_key(e.number)).decode(),
        window=vcard.WINDOW,
        now=time.time(),
    )


@router.get("/employee", response_model=MyEmployeeOut)
def my_employee(ctx: Auth, db: DbSession) -> MyEmployeeOut:
    from app.models import WebauthnCredential

    e = _me_employee(ctx, db)

    def dec(blob: bytes | None) -> str | None:
        try:
            return crypto.decrypt_contact(blob) if blob else None
        except ValueError:
            return None

    return MyEmployeeOut(
        number=format_number(e.number),
        first_name=e.first_name,
        last_name=e.last_name,
        sex=e.sex.value if e.sex else None,
        birth_date=e.birth_date.isoformat() if e.birth_date else None,
        pesel_masked=("•" * 9 + (e.pesel_last2 or "")) if e.pesel_hash else None,
        country=e.country.name if e.country else None,
        agency=e.agency.name if e.agency else None,
        department=e.department.name if e.department else None,
        position=e.position.name if e.position else None,
        hire_date=e.hire_date.isoformat() if e.hire_date else None,
        termination_date=e.termination_date.isoformat() if e.termination_date else None,
        status=e.status.value,
        card_status=card_status(e),
        has_photo=e.photo is not None,
        photo_version=str(e.photo.id) if e.photo else None,
        phone=contacts.get_phone(e, False)[0],
        phone_verified=contacts.get_phone(e, False)[1],
        phone_abroad=contacts.get_phone(e, True)[0],
        phone_abroad_verified=contacts.get_phone(e, True)[1],
        email=dec(e.email_enc),
        email_verified=e.email_verified_at is not None,
        has_passkey=db.scalar(
            select(WebauthnCredential.id).where(WebauthnCredential.user_id == ctx.user.id).limit(1)
        )
        is not None,
    )


class MyHistoryOut(BaseModel):
    periods: list[PeriodOut]
    assignments: list[AssignmentOut]


@router.get("/history", response_model=MyHistoryOut)
def my_history(ctx: Auth, db: DbSession) -> MyHistoryOut:
    """Zatrudnienie, stanowiska i wydziały – bez powodów zmian i nazwisk osób, które je wpisały."""
    t = build_timeline(db, _me_employee(ctx, db))
    return MyHistoryOut(
        periods=t.periods,
        assignments=[a.model_copy(update={"reason": None, "changed_by": None}) for a in t.assignments],
    )


# --- zdjęcie ------------------------------------------------------------------------------


@router.get("/photo")
def my_photo(ctx: Auth, db: DbSession) -> Response:
    e = _me_employee(ctx, db)
    if e.photo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak zdjęcia.")
    path = photos.path_for(e.photo.file_name)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak pliku zdjęcia.")
    return Response(
        storage.read(path),
        media_type=e.photo.content_type,
        headers={"Cache-Control": "private, max-age=86400", "ETag": str(e.photo.id)},
    )


@router.put("/photo", response_model=MyEmployeeOut)
async def upload_my_photo(
    ctx: Auth, request: Request, db: DbSession, file: Annotated[UploadFile, File()]
) -> MyEmployeeOut:
    e = _me_employee(ctx, db)
    await store_uploaded_photo(db, request, ctx.user, e, file)
    return my_employee(ctx, db)


@router.post("/photo/enhance", response_model=EnhanceOut)
async def enhance_my_photo(ctx: Auth, db: DbSession, file: Annotated[UploadFile, File()]) -> EnhanceOut:
    _me_employee(ctx, db)
    return await enhance_uploaded(file, f"u{ctx.user.id}")


# --- kontakt: telefon i e-mail z potwierdzeniem kodem ------------------------------------------


def _normalize(kind: Kind, raw: str) -> str:
    value = raw.strip()
    if kind == "email":
        if not _EMAIL.match(value) or len(value) > 254:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowy adres e-mail.")
        return value.lower()
    try:
        phone = sms.normalize_phone(value)
    except sms.SmsError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    if kind == "phone" and not contacts.is_polish(phone):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST,
            detail="To numer zagraniczny – wpisz go jako telefon zagraniczny.",
        )
    if kind == "abroad" and contacts.is_polish(phone):
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="To numer polski – wpisz go jako telefon polski."
        )
    return phone


def _masked(kind: Kind, value: str) -> str:
    if kind == "email":
        name, _, domain = value.partition("@")
        return f"{name[:1]}***@{domain}"
    return "••• ••• " + value[-3:]


def _code_hash(employee_id: int, kind: str, code: str) -> str:
    return token_hash(f"{employee_id}:{kind}:{code}")


class ContactStartIn(BaseModel):
    value: str = Field(min_length=3, max_length=254)


class ContactStartOut(BaseModel):
    sent_to: str
    expires_minutes: int


def _ensure_free(db: Session, e: Employee, kind: Kind, value: str) -> None:
    """Jeden telefon / e-mail może należeć tylko do jednego pracownika."""
    h = crypto.contact_hash(_hash_kind(kind), value)
    if kind == "email":
        taken = contacts.email_taken(db, e.id, h)
    else:
        taken = contacts.phone_taken(db, e.id, h)
    if taken:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=(
                "Ten adres e-mail jest już przypisany do innego pracownika."
                if kind == "email"
                else "Ten numer telefonu jest już przypisany do innego pracownika."
            )
            + " Skontaktuj się z kadrami.",
        )


def start_contact(
    db: Session, request: Request, e: Employee, kind: Kind, raw_value: str, user: User | None, who: str
) -> ContactStartOut:
    value = _normalize(kind, raw_value)
    _ensure_free(db, e, kind, value)
    now = utcnow()
    sent_last_hour = db.scalar(
        select(func.count())
        .select_from(ContactVerification)
        .where(
            ContactVerification.employee_id == e.id,
            ContactVerification.kind == kind,
            ContactVerification.created_at > now - timedelta(hours=1),
        )
    )
    if (sent_last_hour or 0) >= MAX_SENDS_PER_HOUR:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, detail="Za dużo kodów. Spróbuj ponownie za godzinę."
        )
    if kind != "email" and not sms.enabled():
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Wysyłka SMS nie jest skonfigurowana."
        )
    if kind == "email" and not (mailer.enabled() or mailer.outbox is not None):
        raise HTTPException(
            status.HTTP_503_SERVICE_UNAVAILABLE, detail="Wysyłka e-mail nie jest skonfigurowana."
        )
    # poprzednie niewykorzystane kody tego rodzaju przestają działać
    for old in db.scalars(
        select(ContactVerification).where(
            ContactVerification.employee_id == e.id,
            ContactVerification.kind == kind,
            ContactVerification.used_at.is_(None),
        )
    ):
        old.used_at = now
    code = f"{secrets.randbelow(10**6):06d}"
    db.add(
        ContactVerification(
            employee_id=e.id,
            kind=kind,
            value_enc=crypto.encrypt_contact(value),
            code_hash=_code_hash(e.id, kind, code),
            expires_at=now + timedelta(minutes=CODE_MINUTES),
        )
    )
    try:
        if kind != "email":
            sms.send(
                value, f"APT: kod potwierdzający {code}. Ważny {CODE_MINUTES} min. Nie podawaj go nikomu."
            )
        else:
            from app import i18n

            raw = Email(
                subject="Kod potwierdzający adres e-mail – Identyfikacja pracowników APT",
                title="Potwierdź adres e-mail",
                greeting="Dzień dobry {first_name},",
                paragraphs=["wpisz w aplikacji poniższy kod, aby potwierdzić ten adres."],
                details=[("Kod", code)],
                notice="Kod jest ważny {minutes} minut. Nie podawaj go nikomu.",
                footer_note="Jeśli to nie Ty – zignoruj tę wiadomość.",
            )
            lang = user.language if user is not None else None
            mailer.send(value, i18n.tr_email(db, raw, lang, first_name=e.first_name, minutes=CODE_MINUTES))
    except sms.SmsError as exc:
        db.rollback()
        raise HTTPException(status.HTTP_502_BAD_GATEWAY, detail=str(exc)) from exc
    audit(
        db,
        request,
        "contact_code_sent",
        user=user,
        username=who,
        entity_type="employee",
        entity_id=e.id,
        details={"kind": kind},
    )
    db.commit()
    return ContactStartOut(sent_to=_masked(kind, value), expires_minutes=CODE_MINUTES)


@router.post("/contact/{kind}/start", response_model=ContactStartOut)
def contact_start(
    kind: Kind, body: ContactStartIn, ctx: Auth, request: Request, db: DbSession
) -> ContactStartOut:
    return start_contact(db, request, _me_employee(ctx, db), kind, body.value, ctx.user, ctx.user.username)


class ContactConfirmIn(BaseModel):
    code: str = Field(min_length=4, max_length=10)


def confirm_contact(
    db: Session, request: Request, e: Employee, kind: Kind, raw_code: str, user: User | None, who: str
) -> None:
    now = utcnow()
    v = db.scalar(
        select(ContactVerification)
        .where(
            ContactVerification.employee_id == e.id,
            ContactVerification.kind == kind,
            ContactVerification.used_at.is_(None),
        )
        .order_by(ContactVerification.id.desc())
    )
    if v is None or v.expires_at <= now or v.attempts >= MAX_ATTEMPTS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Kod wygasł. Poproś o nowy.")
    code = re.sub(r"\D", "", raw_code)
    if not secrets.compare_digest(v.code_hash, _code_hash(e.id, kind, code)):
        v.attempts += 1
        db.commit()
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowy kod.")
    value = crypto.decrypt_contact(v.value_enc)
    _ensure_free(db, e, kind, value)
    v.used_at = now
    h = crypto.contact_hash(_hash_kind(kind), value)
    if kind == "email":
        e.email_enc, e.email_verified_at, e.email_hash = v.value_enc, now, h
    else:
        contacts.put_phone(e, kind == "abroad", v.value_enc, now, h)
    audit(
        db,
        request,
        "contact_changed",
        user=user,
        username=who,
        entity_type="employee",
        entity_id=e.id,
        details={"kind": kind},
    )
    try:
        db.commit()
    except IntegrityError as exc:  # wyścig: ktoś zapisał ten sam kontakt chwilę wcześniej
        db.rollback()
        raise HTTPException(
            status.HTTP_409_CONFLICT, detail="Ten kontakt jest już przypisany do innego pracownika."
        ) from exc


@router.post("/contact/{kind}/confirm", response_model=MyEmployeeOut)
def contact_confirm(
    kind: Kind, body: ContactConfirmIn, ctx: Auth, request: Request, db: DbSession
) -> MyEmployeeOut:
    confirm_contact(db, request, _me_employee(ctx, db), kind, body.code, ctx.user, ctx.user.username)
    return my_employee(ctx, db)


def prepare_unverified(db: Session, e_id: int | None, kind: Kind, raw_value: str) -> tuple[bytes, str]:
    """Sprawdza kontakt wpisany przez kadry (format, kraj, czy nie ma go inny pracownik).

    Zwraca (zaszyfrowana wartość, skrót) do :func:`apply_unverified`; błąd – ``HTTPException`` 400 / 409."""
    value = _normalize(kind, raw_value)
    h = crypto.contact_hash(_hash_kind(kind), value)
    taken = contacts.email_taken(db, e_id, h) if kind == "email" else contacts.phone_taken(db, e_id, h)
    if taken:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail="Ten adres e-mail ma już inny pracownik."
            if kind == "email"
            else "Ten numer telefonu ma już inny pracownik.",
        )
    return crypto.encrypt_contact(value), h


def apply_unverified(e: Employee, kind: Kind, enc: bytes, h: str) -> None:
    if kind == "email":
        e.email_enc, e.email_verified_at, e.email_hash = enc, None, h
    else:
        contacts.put_phone(e, kind == "abroad", enc, None, h)


def set_contact_unverified(
    db: Session, request: Request, e: Employee, kind: Kind, raw_value: str, user: User, who: str
) -> None:
    """Kadry wpisują kontakt same (bez kodu): zapisany jako niepotwierdzony."""
    enc, h = prepare_unverified(db, e.id, kind, raw_value)
    apply_unverified(e, kind, enc, h)
    audit(
        db,
        request,
        "contact_set",
        user=user,
        username=who,
        entity_type="employee",
        entity_id=e.id,
        details={"kind": kind},
    )
    db.commit()


def remove_contact(
    db: Session, request: Request, e: Employee, kind: Kind, user: User | None, who: str
) -> None:
    if kind == "email":
        e.email_enc = e.email_verified_at = e.email_hash = None
    else:
        contacts.clear_phone(e, kind == "abroad")
    audit(
        db,
        request,
        "contact_removed",
        user=user,
        username=who,
        entity_type="employee",
        entity_id=e.id,
        details={"kind": kind},
    )
    db.commit()


@router.delete("/contact/{kind}", response_model=MyEmployeeOut)
def contact_remove(kind: Kind, ctx: Auth, request: Request, db: DbSession) -> MyEmployeeOut:
    remove_contact(db, request, _me_employee(ctx, db), kind, ctx.user, ctx.user.username)
    return my_employee(ctx, db)
