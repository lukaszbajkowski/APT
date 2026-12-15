"""Rozmowa na żywo: strumień zdarzeń (SSE) i sygnał „pisze…”. Opis zdarzeń – app/live.py."""

from __future__ import annotations

import asyncio

from fastapi import APIRouter, HTTPException, Request, status
from fastapi.responses import StreamingResponse
from pydantic import BaseModel

from app import live
from app.deps import Auth, DbSession
from app.models import Employee, HrThread, Role

router = APIRouter(prefix="/api/live", tags=["live"])

STAFF = (Role.admin, Role.hr)
MAX_SECONDS = 300  # po 5 min przeglądarka łączy się ponownie – sesja jest wtedy sprawdzana od nowa
PING = 20  # komentarz co 20 s – połączenie nie wygasa w pośrednikach


@router.get("")
async def stream(ctx: Auth, request: Request) -> StreamingResponse:
    staff = ctx.user.role in STAFF
    if not staff and ctx.user.role != Role.employee:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    eid = ctx.user.employee_id if not staff else None

    async def events():  # type: ignore[no-untyped-def]
        c = live.connect(staff, eid)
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
