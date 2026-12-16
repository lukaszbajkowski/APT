"""Rozmowa na żywo: zdarzenia z serwera (SSE) – nowa wiadomość, „pisze…”, „Kadry są teraz dostępne”.

Wszystko w pamięci jednego procesu (serwer działa jako jeden proces uvicorn). Zdarzenia nie niosą treści
ani nazwisk osób z kadr: „msg” mówi tylko, że coś się zmieniło (przeglądarka pobiera dane zwykłym, sprawdzanym
zapytaniem), „typing” – kto pisze w której rozmowie (pracownik widzi tylko „Kadry”), „presence” – czy ktoś
z kadr ma teraz aplikację otwartą. Gdy połączenie się zerwie, aplikacja wraca do zwykłego odświeżania.
"""

from __future__ import annotations

import asyncio
import json
import time
from dataclasses import dataclass, field

TYPING_TTL = 5.0  # „pisze…” znika po tylu sekundach bez kolejnego sygnału


@dataclass(eq=False)
class Conn:
    queue: asyncio.Queue
    staff: bool
    employee_id: int | None
    loop: asyncio.AbstractEventLoop = field(repr=False)
    user_id: int | None = None
    prefs: dict | None = None


_conns: set[Conn] = set()


def _put(c: Conn, event: dict) -> None:
    data = json.dumps(event, ensure_ascii=False)
    try:
        c.loop.call_soon_threadsafe(c.queue.put_nowait, data)
    except RuntimeError:  # pętla zamknięta – połączenie i tak znika
        pass


def staff_online() -> bool:
    from app.quiet import in_quiet

    return any(c.staff and not in_quiet(c.prefs) for c in _conns)


def connect(
    staff: bool, employee_id: int | None, user_id: int | None = None, prefs: dict | None = None
) -> Conn:
    was = staff_online()
    c = Conn(asyncio.Queue(maxsize=100), staff, employee_id, asyncio.get_running_loop(), user_id, prefs)
    _conns.add(c)
    _put(c, {"t": "presence", "staff": staff_online()})
    for call in list(calls.values()):  # dzwonienie w przerwie połączenia (co 5 min) nie ginie
        if call.state == "ringing" and call.callee == user_id:
            _put(c, call.ring_event())
    if staff and not was and staff_online():
        _presence()
    return c


def disconnect(c: Conn) -> None:
    _conns.discard(c)
    if c.staff and not staff_online():
        _presence()


def update_prefs(user_id: int, prefs: dict | None) -> None:
    """Zmiana godzin ciszy działa od razu w otwartych aplikacjach tej osoby."""
    was = staff_online()
    for c in _conns:
        if c.user_id == user_id:
            c.prefs = prefs
    if staff_online() != was:
        _presence()


def _presence() -> None:
    ev = {"t": "presence", "staff": staff_online()}
    for c in list(_conns):
        if not c.staff:
            _put(c, ev)


def changed() -> None:
    """Coś się zmieniło w wiadomościach – wszystkie otwarte aplikacje odświeżają listę i rozmowę."""
    ev = {"t": "msg", "at": time.time()}
    for c in list(_conns):
        _put(c, ev)


def typing(thread_id: int, from_staff: bool, name: str | None, employee_ids: set[int]) -> None:
    """„pisze…”: od pracownika – do kadr (z imieniem), od kadr – do uczestników rozmowy (bez nazwiska)."""
    ev = {"t": "typing", "thread": thread_id, "staff": from_staff, "name": None if from_staff else name}
    for c in list(_conns):
        if (not from_staff and c.staff) or (from_staff and not c.staff and c.employee_id in employee_ids):
            _put(c, ev)


# --- Rozmowy głosowe (sygnały WebRTC) ---------------------------------------------------------------
# Opis połączenia (SDP) zawiera adresy IP, więc idzie tylko do dwóch stron rozmowy, nigdy do wszystkich.


@dataclass(eq=False)
class Call:
    id: int
    caller: int  # konto z kadr
    callee: int  # konto pracownika
    employee_id: int
    offer: str
    who: str | None = None  # kto dzwoni, gdy nie kadry: „Jan Nowak · kierownik” (kadry – bez nazwiska)
    state: str = "ringing"  # ringing → active → (koniec: usunięta z listy)
    created: float = field(default_factory=time.time)

    def ring_event(self) -> dict:
        return {
            "t": "call",
            "kind": "ring",
            "id": self.id,
            "offer": self.offer,
            "at": self.created,
            "who": self.who,
        }


calls: dict[int, Call] = {}


def to_user(user_id: int, event: dict) -> None:
    for c in list(_conns):
        if c.user_id == user_id:
            _put(c, event)


def busy(user_id: int) -> bool:
    return any(user_id in (c.caller, c.callee) for c in calls.values())
