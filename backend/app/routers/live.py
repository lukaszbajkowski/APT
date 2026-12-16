"""Rozmowa na żywo: strumień zdarzeń (SSE) i sygnał „pisze…”. Opis zdarzeń – app/live.py."""

from __future__ import annotations

import asyncio
import base64
import hashlib
import hmac
import threading
import time
from datetime import UTC, datetime

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app import live, push
from app.audit import audit
from app.config import get_settings
from app.db import SessionLocal
from app.deps import Auth, DbSession
from app.models import Employee, HrMessage, HrThread, Role, User, VoiceCall
from app.routers.employees import get_visible

router = APIRouter(prefix="/api/live", tags=["live"])

STAFF = (Role.admin, Role.hr)
# dzwonić mogą też kierownik i agencja – tylko do osób ze swojej listy (jak w Pracownikach)
CALLERS = (Role.admin, Role.hr, Role.manager, Role.agency)
ROLE_WORD = {Role.manager: "kierownik", Role.agency: "agencja"}


def _who(u: User | None) -> str | None:
    """Kto dzwonił – dla pracownika: kadry bez nazwiska, kierownik i agencja z nazwiskiem."""
    if u is None or u.role in STAFF:
        return None
    return f"{u.full_name} · {ROLE_WORD.get(u.role, '')}".rstrip(" ·")


def _visible(db: Session, ctx_user: User, employee_id: int) -> Employee:
    if ctx_user.role not in CALLERS:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    return get_visible(db, ctx_user, employee_id)


MAX_SECONDS = 300  # po 5 min przeglądarka łączy się ponownie – sesja jest wtedy sprawdzana od nowa
PING = 20  # komentarz co 20 s – połączenie nie wygasa w pośrednikach


@router.get("")
async def stream(ctx: Auth, request: Request) -> StreamingResponse:
    staff = ctx.user.role in STAFF
    if ctx.user.role not in CALLERS and ctx.user.role != Role.employee:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    eid = ctx.user.employee_id if not staff else None

    async def events():  # type: ignore[no-untyped-def]
        c = live.connect(staff, eid, ctx.user.id, ctx.user.prefs)
        loop = asyncio.get_running_loop()
        end = loop.time() + MAX_SECONDS
        try:
            yield "retry: 3000\n\n"
            while loop.time() < end:
                if await request.is_disconnected():
                    break
                try:
                    data = await asyncio.wait_for(c.queue.get(), timeout=PING)
                    yield f"data: {data}\n\n"
                except TimeoutError:
                    yield ": ping\n\n"
        finally:
            live.disconnect(c)

    return StreamingResponse(
        events(),
        media_type="text/event-stream",
        headers={"Cache-Control": "no-cache, no-transform", "X-Accel-Buffering": "no"},
    )


class TypingIn(BaseModel):
    thread_id: int


@router.post("/typing", status_code=status.HTTP_204_NO_CONTENT)
def typing(body: TypingIn, ctx: Auth, db: DbSession) -> None:
    t = db.get(HrThread, body.thread_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono wiadomości.")
    members = {m.employee_id for m in t.members} | ({t.employee_id} if t.employee_id else set())
    if ctx.user.role in STAFF:
        live.typing(t.id, True, None, members)
        return
    eid = ctx.user.employee_id
    if ctx.user.role != Role.employee or eid is None or eid not in members:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono wiadomości.")
    e = db.get(Employee, eid)
    live.typing(t.id, False, e.first_name if e else None, members)


# --- Rozmowy głosowe ------------------------------------------------------------------------------
# Kadry dzwonią do pracownika. Opis połączenia (SDP, bez „trickle”: wszystkie adresy od razu) idzie przez
# te zapytania i strumień zdarzeń tylko do dwóch stron rozmowy. Dźwięk płynie bezpośrednio albo przez TURN.

RING_SECONDS = 30
MAX_SDP = 20_000


def _now() -> datetime:
    return datetime.now(UTC)


def _employee_user(db: Session, employee_id: int) -> User | None:
    return db.scalar(
        select(User).where(
            User.employee_id == employee_id, User.role == Role.employee, User.is_active.is_(True)
        )
    )


def _thread_for(db: Session, employee_id: int, thread_id: int | None) -> int:
    """Rozmowa tekstowa na wpis: ta, z której dzwoniono; inaczej ostatnia otwarta z tą osobą; inaczej nowa."""
    if thread_id is not None:
        t = db.get(HrThread, thread_id)
        if t is None or t.employee_id != employee_id or t.is_group:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono wiadomości.")
        return t.id
    t = db.scalar(
        select(HrThread)
        .where(HrThread.employee_id == employee_id, HrThread.is_group.is_(False), HrThread.status != "done")
        .order_by(HrThread.updated_at.desc())
        .limit(1)
    )
    if t is None:
        now = _now()
        t = HrThread(
            employee_id=employee_id,
            subject="Rozmowa z kadrami",
            status="in_progress",
            created_at=now,
            updated_at=now,
            staff_seen_at=now,
        )
        db.add(t)
        db.flush()
    return t.id


def _log_in_thread(db: Session, vc: VoiceCall, secs: int) -> None:
    """Wpis „Rozmowa głosowa · …” / „Nieodebrana rozmowa” w rozmowie tekstowej – widzą go obie strony."""
    t = db.get(HrThread, vc.thread_id) if vc.thread_id else None
    if t is None:
        return
    now = _now()
    t.messages.append(
        HrMessage(
            kind="call",
            from_staff=True,
            author_id=vc.staff_user_id,
            body=f"{vc.status}:{secs}:{vc.id}",
            created_at=now,
        )
    )
    t.updated_at = now
    t.staff_seen_at = now
    t.employee_archived_at = None  # wpis wraca rozmowę do skrzynki pracownika


def _finish(
    db: Session, call_id: int, status_: str, request: Request | None = None, by: User | None = None
) -> None:
    """Kończy rozmowę: zapis w bazie, sygnał do obu stron, wpis w dzienniku (bez treści)."""
    c = live.calls.pop(call_id, None)
    vc = db.get(VoiceCall, call_id)
    if vc is None:
        return
    if vc.status in ("ringing", "active"):
        vc.status = "completed" if vc.answered_at else status_
        vc.ended_at = _now()
        secs = int((vc.ended_at - vc.answered_at).total_seconds()) if vc.answered_at else 0
        audit(
            db,
            request,
            "voice_call",
            user=by,
            entity_type="employee",
            entity_id=vc.employee_id,
            details={"status": vc.status, "seconds": secs, "staff_user_id": vc.staff_user_id},
        )
        _log_in_thread(db, vc, secs)
        db.commit()
        live.changed()
        if vc.status == "missed":
            u = _employee_user(db, vc.employee_id)
            if u:
                push.notify_users(
                    db,
                    [u.id],
                    "Nieodebrana rozmowa",
                    f"{vc.staff_user.full_name} próbował(a) się dodzwonić."
                    if _who(vc.staff_user)
                    else "Kadry próbowały się dodzwonić.",
                    "/moje-konto/wiadomosci",
                )
    if c:
        ev = {"t": "call", "kind": "end", "id": call_id, "status": vc.status, "thread_id": vc.thread_id}
        live.to_user(c.caller, ev)
        live.to_user(c.callee, ev)


def _missed(call_id: int) -> None:
    c = live.calls.get(call_id)
    if c is None or c.state != "ringing":
        return
    with SessionLocal() as db:
        _finish(db, call_id, "missed")


@router.get("/ice")
def ice(ctx: Auth) -> dict:
    """Serwery do zestawienia połączenia. TURN: hasło ważne 12 h (coturn use-auth-secret)."""
    s = get_settings()
    servers: list[dict] = []
    if s.turn_urls and s.turn_secret:
        user = f"{int(time.time()) + 12 * 3600}:{ctx.user.id}"
        cred = base64.b64encode(
            hmac.new(s.turn_secret.encode(), user.encode(), hashlib.sha1).digest()
        ).decode()
        servers.append(
            {
                "urls": [u.strip() for u in s.turn_urls.split(",") if u.strip()],
                "username": user,
                "credential": cred,
            }
        )
    return {"iceServers": servers, "relay": bool(servers)}


class CallStart(BaseModel):
    employee_id: int
    sdp: str
    thread_id: int | None = None  # dzwonienie z rozmowy – wpis trafia do niej


class CallSdp(BaseModel):
    sdp: str


class CallNote(BaseModel):
    note: str


class CallOut(BaseModel):
    id: int
    status: str
    started_at: datetime
    answered_at: datetime | None
    ended_at: datetime | None
    staff_name: str | None
    note: str | None
    mine: bool = False  # notatkę może zmienić (kadry – zawsze; kierownik, agencja – swoje rozmowy)


def _out(vc: VoiceCall, user: User | None = None) -> CallOut:
    return CallOut(
        mine=user is not None and (user.role in STAFF or vc.staff_user_id == user.id),
        id=vc.id,
        status=vc.status,
        started_at=vc.started_at,
        answered_at=vc.answered_at,
        ended_at=vc.ended_at,
        staff_name=vc.staff_user.full_name if vc.staff_user else None,
        note=vc.note,
    )


def _sdp(v: str) -> str:
    if len(v) > MAX_SDP or not v.startswith("v=0"):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowe dane połączenia.")
    return v


@router.get("/can-call")
def can_call(employee_id: int, ctx: Auth, db: DbSession) -> dict:
    """Czy można zadzwonić: osoba z listy dzwoniącego, zatrudniona, z aktywnym kontem w aplikacji."""
    e = _visible(db, ctx.user, employee_id)
    return {"ok": e.status == "active" and _employee_user(db, employee_id) is not None}


@router.post("/call", response_model=CallOut)
def call_start(body: CallStart, ctx: Auth, request: Request, db: DbSession) -> CallOut:
    _visible(db, ctx.user, body.employee_id)
    hr = ctx.user.role in STAFF
    u = _employee_user(db, body.employee_id)
    if u is None:
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Ta osoba nie ma jeszcze konta w aplikacji.")
    if live.busy(u.id) or live.busy(ctx.user.id):
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Ta osoba jest teraz w innej rozmowie.")
    vc = VoiceCall(
        employee_id=body.employee_id,
        staff_user_id=ctx.user.id,
        status="ringing",
        started_at=_now(),
        # wpis w Wiadomościach tylko przy rozmowie kadr (kierownik i agencja nie mają skrzynki kadr)
        thread_id=_thread_for(db, body.employee_id, body.thread_id) if hr else None,
    )
    db.add(vc)
    db.commit()
    who = _who(ctx.user)
    c = live.Call(vc.id, ctx.user.id, u.id, body.employee_id, _sdp(body.sdp), who)
    live.calls[vc.id] = c
    live.to_user(u.id, c.ring_event())
    title = f"{ctx.user.full_name} dzwoni" if who else "Kadry dzwonią"
    push.notify_users(db, [u.id], title, "Dotknij, żeby odebrać.", "/moje-konto/wiadomosci")
    t = threading.Timer(RING_SECONDS, _missed, args=(vc.id,))
    t.daemon = True
    t.start()
    return _out(vc)


def _mine(ctx: Auth, call_id: int) -> live.Call:
    c = live.calls.get(call_id)
    if c is None or ctx.user.id not in (c.caller, c.callee):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Rozmowa już się skończyła.")
    return c


@router.post("/call/{call_id}/answer", status_code=status.HTTP_204_NO_CONTENT)
def call_answer(call_id: int, body: CallSdp, ctx: Auth, db: DbSession) -> None:
    c = _mine(ctx, call_id)
    if ctx.user.id != c.callee or c.state != "ringing":
        raise HTTPException(status.HTTP_409_CONFLICT, detail="Rozmowa już się skończyła.")
    answer = _sdp(body.sdp)
    c.state = "active"
    vc = db.get(VoiceCall, call_id)
    if vc:
        vc.status = "active"
        vc.answered_at = _now()
        db.commit()
    live.to_user(c.caller, {"t": "call", "kind": "answer", "id": call_id, "answer": answer})
    live.to_user(
        c.callee, {"t": "call", "kind": "answered", "id": call_id}
    )  # inne urządzenia przestają dzwonić


@router.post("/call/{call_id}/end", status_code=status.HTTP_204_NO_CONTENT)
def call_end(call_id: int, ctx: Auth, request: Request, db: DbSession) -> None:
    """Rozłącz (obie strony) albo „Odrzuć” (pracownik, gdy jeszcze dzwoni)."""
    c = _mine(ctx, call_id)
    declined = c.state == "ringing" and ctx.user.id == c.callee
    _finish(db, call_id, "declined" if declined else "missed", request, ctx.user)


@router.post("/call/{call_id}/alive", status_code=status.HTTP_204_NO_CONTENT)
def call_alive(call_id: int, ctx: Auth) -> None:
    """Co minutę w trakcie rozmowy – rozmowa to aktywność, więc sesja nie wygasa w jej trakcie."""
    _mine(ctx, call_id)


@router.put("/call/{call_id}/note", response_model=CallOut)
def call_note(call_id: int, body: CallNote, ctx: Auth, db: DbSession) -> CallOut:
    vc = db.get(VoiceCall, call_id)
    if vc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono rozmowy.")
    _visible(db, ctx.user, vc.employee_id)
    # kierownik i agencja: notatka tylko do swoich rozmów (cudze widzą, nie zmieniają)
    if ctx.user.role not in STAFF and vc.staff_user_id != ctx.user.id:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Notatkę zmienia osoba, która dzwoniła, albo kadry."
        )
    vc.note = body.note.strip()[:2000] or None
    db.commit()
    return _out(vc, ctx.user)


@router.get("/calls", response_model=list[CallOut])
def call_list(employee_id: int, ctx: Auth, db: DbSession) -> list[CallOut]:
    """Rozmowy z osobą na karcie (najnowsze najpierw); kierownik i agencja – osoby ze swojej listy."""
    _visible(db, ctx.user, employee_id)
    rows = db.scalars(
        select(VoiceCall)
        .where(VoiceCall.employee_id == employee_id)
        .order_by(VoiceCall.started_at.desc())
        .limit(50)
    )
    return [_out(v, ctx.user) for v in rows]


class MyCallOut(BaseModel):
    id: int
    status: str
    started_at: datetime
    seconds: int
    thread_id: int | None = None
    who: str | None = None  # kierownik / agencja z nazwiskiem; kadry – puste


@router.get("/my-calls", response_model=list[MyCallOut])
def my_calls(ctx: Auth, db: DbSession) -> list[MyCallOut]:
    """Pracownik: ostatnie rozmowy z kadrami (bez nazwisk osób z kadr i bez notatek)."""
    eid = ctx.user.employee_id
    if ctx.user.role != Role.employee or eid is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    rows = db.scalars(
        select(VoiceCall)
        .where(VoiceCall.employee_id == eid, VoiceCall.status.in_(("completed", "missed", "declined")))
        .order_by(VoiceCall.started_at.desc())
        .limit(5)
    )
    return [
        MyCallOut(
            id=v.id,
            status=v.status,
            started_at=v.started_at,
            seconds=int((v.ended_at - v.answered_at).total_seconds()) if v.answered_at and v.ended_at else 0,
            thread_id=v.thread_id,
            who=_who(v.staff_user),
        )
        for v in rows
    ]
