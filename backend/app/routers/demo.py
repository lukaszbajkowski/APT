"""Tryb demo – adresy API.

Prawdziwa aplikacja: /handoff (admin dostaje jednorazową przepustkę) i /redeem (piaskownica ją realizuje).
Piaskownica (APT_DEMO=true + znacznik bazy): /enter, /fake-employee, /status, /employees, /reset.
Każdy adres po „złej” stronie odpowiada 404 – jakby go nie było.
"""

import json
import urllib.error
import urllib.request
from datetime import timedelta
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import RedirectResponse
from pydantic import BaseModel, Field
from sqlalchemy import func, select, text

from app import demo, demo_training, mailer
from app.audit import audit, client_ip, user_agent
from app.config import get_settings
from app.deps import AdminAuth, Auth, AuthContext, DbSession, require_roles, set_session_cookies, utcnow
from app.models import Employee, Role, UserSession
from app.security import new_token, token_hash

router = APIRouter(prefix="/api/demo", tags=["demo"])

NOT_FOUND = HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono.")


def _sandbox(db: DbSession) -> None:
    if not demo.is_sandbox(db):
        raise NOT_FOUND


# ---------------------------------------------------------------- prawdziwa aplikacja


class HandoffOut(BaseModel):
    url: str


@router.post("/handoff", response_model=HandoffOut)
def handoff(ctx: Auth, request: Request, db: DbSession) -> HandoffOut:
    s = get_settings()
    if s.demo or not s.demo_url:
        raise NOT_FOUND
    # prawdziwa rola (także podczas symulacji innej roli)
    if ctx.session.user.role != Role.admin:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Tryb demo jest tylko dla administratora.")
    token = demo.mint_pass(ctx.session.user.full_name)
    audit(db, request, "demo_opened", user=ctx.session.user)
    db.commit()
    return HandoffOut(url=f"{s.demo_url}/api/demo/enter?t={token}")


class RedeemIn(BaseModel):
    token: str = Field(min_length=10, max_length=100)


@router.post("/redeem")
def redeem(body: RedeemIn) -> dict:
    if get_settings().demo:
        raise NOT_FOUND
    name = demo.redeem_pass(body.token)
    if name is None:
        raise NOT_FOUND
    return {"full_name": name}


# ---------------------------------------------------------------- piaskownica


def _redeem_remote(token: str) -> bool:
    url = get_settings().demo_redeem_url.rstrip("/") + "/api/demo/redeem"
    req = urllib.request.Request(
        url, data=json.dumps({"token": token}).encode(), headers={"Content-Type": "application/json"}
    )
    try:
        with urllib.request.urlopen(req, timeout=5) as r:  # noqa: S310 – stały adres wewnętrzny z ustawień
            return r.status == 200
    except (urllib.error.URLError, TimeoutError, OSError):
        return False


def _admin_session(db: DbSession, request: Request, response: Response, user=None) -> None:  # noqa: ANN001
    admin = user or demo.ensure_admin(db)
    now = utcnow()
    token = new_token()
    db.add(
        UserSession(
            token_hash=token_hash(token),
            csrf_token=new_token(),
            user_id=admin.id,
            last_seen_at=now,
            expires_at=now + timedelta(hours=get_settings().session_max_hours),
            ip=client_ip(request),
            user_agent=user_agent(request),
            mfa_pending=False,
        )
    )
    admin.last_login_at = now
    audit(db, request, "login", user=admin, details={"via": "demo"})
    db.commit()
    set_session_cookies(response, admin.id, token)


@router.get("/enter")
def enter(t: str, request: Request, db: DbSession) -> RedirectResponse:
    _sandbox(db)
    if not _redeem_remote(t):
        return RedirectResponse("/login?demo=wygasla", status_code=status.HTTP_303_SEE_OTHER)
    # przekierowanie od razu zdejmuje przepustkę z paska adresu
    resp = RedirectResponse("/", status_code=status.HTTP_303_SEE_OTHER)
    _admin_session(db, request, resp)
    return resp


# kadry i agencja (formularz „Zgłoś nową osobę”)
FakeAuth = Annotated[AuthContext, Depends(require_roles(Role.admin, Role.hr, Role.agency))]


@router.get("/fake-employee")
def fake_employee(ctx: FakeAuth, db: DbSession) -> dict:
    _sandbox(db)
    return demo.fake_employee(db)


class StatusOut(BaseModel):
    employees: int
    last_reset: str | None
    reset_hour: int
    snapshot_at: str | None = None


@router.get("/status", response_model=StatusOut)
def demo_status(ctx: AdminAuth, db: DbSession) -> StatusOut:
    _sandbox(db)
    last = db.scalar(text("SELECT last_reset FROM demo_marker WHERE id = 1"))
    return StatusOut(
        employees=db.scalar(select(func.count(Employee.id))) or 0,
        last_reset=last.isoformat() if last else None,
        reset_hour=get_settings().demo_reset_hour,
        snapshot_at=demo.snapshot_info(db),
    )


class AddIn(BaseModel):
    count: int = Field(default=20, ge=1, le=100)


@router.post("/employees")
def add_employees(body: AddIn, ctx: AdminAuth, db: DbSession) -> dict:
    _sandbox(db)
    return {"added": demo.add_employees(db, body.count, ctx.user)}


SIZES = {"mala": 40, "srednia": 300, "duza": 2000}


class ResetIn(BaseModel):
    size: str = Field(default="mala", pattern="^(mala|srednia|duza)$")


@router.post("/reset", status_code=status.HTTP_204_NO_CONTENT)
def reset(
    ctx: AdminAuth, request: Request, response: Response, db: DbSession, body: ResetIn | None = None
) -> None:
    _sandbox(db)
    demo.reset(db, SIZES[(body or ResetIn()).size])
    # reset czyści też konta i sesje – administrator dostaje od razu nową sesję
    _admin_session(db, request, response)


@router.post("/snapshot", status_code=status.HTTP_204_NO_CONTENT)
def save_snapshot(ctx: AdminAuth, db: DbSession) -> None:
    _sandbox(db)
    demo.save_snapshot(db)


@router.post("/snapshot/restore", status_code=status.HTTP_204_NO_CONTENT)
def restore_snapshot(ctx: AdminAuth, request: Request, response: Response, db: DbSession) -> None:
    _sandbox(db)
    if demo.snapshot_info(db) is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Nie ma zapisanego stanu.")
    demo.restore_snapshot(db)
    db.expunge_all()
    _admin_session(db, request, response)


@router.get("/outbox")
def outbox(ctx: AdminAuth, db: DbSession) -> list[dict]:
    _sandbox(db)
    return demo.OUTBOX


@router.get("/scenarios")
def scenarios(ctx: AdminAuth, db: DbSession) -> list[dict]:
    _sandbox(db)
    return [{"key": k, **v} for k, v in demo.SCENARIOS.items()]


@router.post("/scenarios/{key}")
def scenario(key: str, ctx: AdminAuth, db: DbSession) -> dict:
    _sandbox(db)
    if key not in demo.SCENARIOS:
        raise NOT_FOUND
    return demo.prepare_scenario(db, key)


# ---------------------------------------------------------------- ćwiczenia szkoleniowe

ROLES = "^(hr|manager|agency)$"


class InviteIn(BaseModel):
    name: str = Field(min_length=2, max_length=120)
    role: str = Field(pattern=ROLES)
    # prawdziwy adres uczestnika – zaproszenie wychodzi e-mailem (opcjonalnie)
    email: str | None = Field(default=None, max_length=254, pattern=r"^[^@\s]+@[^@\s]+\.[^@\s]+$")


@router.post("/invites")
def create_invite(body: InviteIn, ctx: AdminAuth, request: Request, db: DbSession) -> dict:
    _sandbox(db)
    email = (body.email or "").strip() or None
    token, invite_id, expires = demo_training.create_invite(db, body.name.strip(), body.role, email)
    # adres strony, z której admin tworzy zaproszenie (za serwerem pośredniczącym Host bywa wewnętrzny)
    base = (request.headers.get("origin") or get_settings().public_url or str(request.base_url)).rstrip("/")
    url = f"{base}/api/demo/join?t={token}"
    sent = bool(email) and demo_training.send_invite(
        db, invite_id, body.name.strip(), body.role, email, url, expires
    )
    return {"url": url, "days": demo_training.INVITE_DAYS, "sent": sent, "mail_enabled": mailer.enabled()}


@router.get("/invites")
def invites(ctx: AdminAuth, db: DbSession) -> list[dict]:
    _sandbox(db)
    return demo_training.list_invites(db)


@router.delete("/invites/{invite_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_invite(invite_id: int, ctx: AdminAuth, db: DbSession) -> None:
    _sandbox(db)
    demo_training.delete_invite(db, invite_id)


@router.get("/join")
def join(t: str, request: Request, db: DbSession) -> RedirectResponse:
    """Link z zaproszenia (7 dni): uczestnik wchodzi do piaskownicy w swojej roli, prosto do ćwiczeń."""
    _sandbox(db)
    user = demo_training.trainee_user(db, t)
    if user is None:
        return RedirectResponse("/login?demo=wygasla", status_code=status.HTTP_303_SEE_OTHER)
    resp = RedirectResponse("/cwiczenia", status_code=status.HTTP_303_SEE_OTHER)
    _admin_session(db, request, resp, user)
    return resp


def _key(key: str, ctx_user) -> None:  # noqa: ANN001
    if key not in demo_training.available(ctx_user):
        raise NOT_FOUND


@router.get("/exercises")
def exercises(ctx: Auth, db: DbSession) -> list[dict]:
    _sandbox(db)
    return demo_training.list_for(db, ctx.session.user)


@router.post("/exercises/{key}/start")
def exercise_start(key: str, ctx: Auth, db: DbSession) -> dict:
    _sandbox(db)
    _key(key, ctx.session.user)
    return demo_training.start(db, ctx.session.user, key)


@router.get("/exercises/{key}")
def exercise_state(key: str, ctx: Auth, db: DbSession) -> dict:
    _sandbox(db)
    _key(key, ctx.session.user)
    return demo_training.state(db, ctx.session.user, key)


class AnswersIn(BaseModel):
    answers: list[int] = Field(max_length=20)


@router.post("/exercises/{key}/finish")
def exercise_finish(key: str, body: AnswersIn, ctx: Auth, db: DbSession) -> dict:
    _sandbox(db)
    _key(key, ctx.session.user)
    try:
        return demo_training.finish(db, ctx.session.user, key, body.answers)
    except ValueError as exc:
        raise HTTPException(status.HTTP_409_CONFLICT, detail=str(exc)) from exc


@router.get("/results")
def results(ctx: AdminAuth, db: DbSession) -> list[dict]:
    _sandbox(db)
    return demo_training.results(db)


@router.post("/employees/{employee_id}/placeholder-photo")
def placeholder_photo(employee_id: int, ctx: FakeAuth, request: Request, db: DbSession) -> dict:
    """Przykładowe zdjęcie (sylwetka z serwera) – tylko w piaskownicy; liczy się jak dodanie zdjęcia."""
    _sandbox(db)
    from app.routers.employees import get_visible

    e = get_visible(db, ctx.user, employee_id)
    demo.set_placeholder_photo(db, e, ctx.user, request)
    return {"ok": True}
