"""Rozmowa na żywo: „pisze…” trafia tylko do drugiej strony, kadry bez nazwiska, obecność kadr, uprawnienia."""

import asyncio
import json

from app import live
from tests.test_accounts import emp, hr  # noqa: F401
from tests.test_me import me  # noqa: F401


def _drain(c: live.Conn) -> list[dict]:
    out = []
    while not c.queue.empty():
        out.append(json.loads(c.queue.get_nowait()))
    return out


def test_routing_and_presence() -> None:
    async def run() -> None:
        e1 = live.connect(False, 1)
        e2 = live.connect(False, 2)
        await asyncio.sleep(0)
        assert _drain(e1) == [{"t": "presence", "staff": False}]
        _drain(e2)
        s = live.connect(True, None)
        await asyncio.sleep(0)
        assert _drain(e1) == [{"t": "presence", "staff": True}]  # kadry weszły
        _drain(s)
        _drain(e2)

        live.typing(7, False, "Anna", {1})  # pracownik pisze – widzą tylko kadry, z imieniem
        await asyncio.sleep(0)
        assert _drain(s) == [{"t": "typing", "thread": 7, "staff": False, "name": "Anna"}]
        assert _drain(e1) == [] and _drain(e2) == []

        live.typing(7, True, "Kadry Test", {1})  # kadry piszą – tylko uczestnik rozmowy, bez nazwiska
        await asyncio.sleep(0)
        assert _drain(e1) == [{"t": "typing", "thread": 7, "staff": True, "name": None}]
        assert _drain(e2) == [] and _drain(s) == []

        live.changed()
        await asyncio.sleep(0)
        assert all(_drain(c)[0]["t"] == "msg" for c in (e1, e2, s))

        live.disconnect(s)
        await asyncio.sleep(0)
        assert _drain(e1) == [{"t": "presence", "staff": False}]
        live.disconnect(e1)
        live.disconnect(e2)

    asyncio.run(run())


def test_typing_permissions(me, hr):  # noqa: F811
    tid = me.post("/api/me/messages", json={"subject": "Szkolenia", "body": "Pytanie"}).json()["id"]
    assert me.post("/api/live/typing", json={"thread_id": tid}).status_code == 204
    assert hr.post("/api/live/typing", json={"thread_id": tid}).status_code == 204
    assert me.post("/api/live/typing", json={"thread_id": tid + 999}).status_code == 404
