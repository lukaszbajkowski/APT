"""Rozmowa na żywo: „pisze…” trafia tylko do drugiej strony, kadry bez nazwiska, obecność, uprawnienia."""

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


SDP = "v=0\r\no=- 1 2 IN IP4 127.0.0.1\r\n"


def test_voice_call_flow(me, hr, emp, monkeypatch):  # noqa: F811
    from app.routers import live as live_router

    monkeypatch.setattr(
        live_router.threading, "Timer", lambda *a, **k: type("T", (), {"start": lambda s: 0})()
    )
    live.calls.clear()
    # pracownik nie może dzwonić
    assert me.post("/api/live/call", json={"employee_id": emp, "sdp": SDP}).status_code == 403
    r = hr.post("/api/live/call", json={"employee_id": emp, "sdp": SDP})
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    assert r.json()["status"] == "ringing"
    # druga rozmowa z tą samą osobą – zajęte
    assert hr.post("/api/live/call", json={"employee_id": emp, "sdp": SDP}).status_code == 409
    # zły opis połączenia
    assert me.post(f"/api/live/call/{cid}/answer", json={"sdp": "x"}).status_code == 400
    assert me.post(f"/api/live/call/{cid}/answer", json={"sdp": SDP}).status_code == 204
    assert me.post(f"/api/live/call/{cid}/alive").status_code == 204
    assert hr.post(f"/api/live/call/{cid}/end").status_code == 204
    assert me.post(f"/api/live/call/{cid}/end").status_code == 404  # już po rozmowie
    # notatka tylko kadry, historia na karcie
    assert me.put(f"/api/live/call/{cid}/note", json={"note": "x"}).status_code == 403
    assert hr.put(f"/api/live/call/{cid}/note", json={"note": "Ustalono termin"}).status_code == 200
    rows = hr.get(f"/api/live/calls?employee_id={emp}").json()
    assert rows[0]["status"] == "completed" and rows[0]["note"] == "Ustalono termin"
    assert me.get(f"/api/live/calls?employee_id={emp}").status_code == 403
    # odrzucenie i nieodebrana
    cid2 = hr.post("/api/live/call", json={"employee_id": emp, "sdp": SDP}).json()["id"]
    assert me.post(f"/api/live/call/{cid2}/end").status_code == 204
    cid3 = hr.post("/api/live/call", json={"employee_id": emp, "sdp": SDP}).json()["id"]
    live_router._missed(cid3)
    st = {r["id"]: r["status"] for r in hr.get(f"/api/live/calls?employee_id={emp}").json()}
    assert st == {cid: "completed", cid2: "declined", cid3: "missed"}
    assert not live.calls
    # wpisy w jednej rozmowie tekstowej (nowa „Rozmowa z kadrami”), widoczne u pracownika
    threads = me.get("/api/me/messages").json()
    assert [t["subject"] for t in threads] == ["Rozmowa z kadrami"]
    assert threads[0]["preview"] == "Nieodebrana rozmowa" and threads[0]["unread"]
    msgs = me.get(f"/api/me/messages/{threads[0]['id']}").json()["messages"]
    assert [m["body"].split(":")[0] for m in msgs if m["kind"] == "call"] == [
        "completed",
        "declined",
        "missed",
    ]
    # notatka widoczna w wątku tylko u kadr
    assert all(m["note"] is None for m in msgs)
    staff_msgs = hr.get(f"/api/hr-messages/{threads[0]['id']}").json()["messages"]
    assert [m["note"] for m in staff_msgs if m["kind"] == "call"] == ["Ustalono termin", None, None]
    mine = me.get("/api/live/my-calls").json()
    assert [r["status"] for r in mine] == ["missed", "declined", "completed"]
    assert hr.get("/api/live/my-calls").status_code == 403


def test_call_needs_account_and_turn_credentials(hr, emp, monkeypatch):  # noqa: F811
    import base64
    import hashlib
    import hmac

    from app.config import get_settings

    r = hr.post("/api/live/call", json={"employee_id": emp, "sdp": SDP})
    assert r.status_code == 409 and "konta" in r.json()["detail"]
    assert hr.get("/api/live/ice").json() == {"iceServers": [], "relay": False}
    s = get_settings()
    monkeypatch.setattr(s, "turn_urls", "turn:a.pl:3478?transport=udp, turn:a.pl:3478?transport=tcp")
    monkeypatch.setattr(s, "turn_secret", "sekret")
    srv = hr.get("/api/live/ice").json()["iceServers"][0]
    assert srv["urls"] == ["turn:a.pl:3478?transport=udp", "turn:a.pl:3478?transport=tcp"]
    exp = base64.b64encode(hmac.new(b"sekret", srv["username"].encode(), hashlib.sha1).digest()).decode()
    assert srv["credential"] == exp


def test_ring_resent_after_reconnect() -> None:
    async def run() -> None:
        live.calls.clear()
        live.calls[5] = live.Call(5, caller=10, callee=20, employee_id=1, offer=SDP)
        c = live.connect(False, 1, 20)
        other = live.connect(False, 2, 21)
        await asyncio.sleep(0)
        assert any(e.get("kind") == "ring" and e["id"] == 5 for e in _drain(c))
        assert not any(e.get("t") == "call" for e in _drain(other))  # SDP tylko do stron rozmowy
        live.disconnect(c)
        live.disconnect(other)
        live.calls.clear()

    asyncio.run(run())


def test_manager_calls_own_people(me, hr, emp, client, make_user, monkeypatch):  # noqa: F811
    from fastapi.testclient import TestClient

    from app.db import SessionLocal
    from app.models import Department, Employee, Role, UserScope
    from app.routers import live as live_router
    from tests.conftest import login

    monkeypatch.setattr(
        live_router.threading, "Timer", lambda *a, **k: type("T", (), {"start": lambda s: 0})()
    )
    live.calls.clear()
    mgr = make_user("kier", Role.manager)
    with SessionLocal() as db:
        d = Department(name="Hala")
        db.add(d)
        db.flush()
        db.add(UserScope(user_id=mgr.id, department_id=d.id))
        db.commit()
        dep = d.id
    k = TestClient(client.app)
    login(k, "kier")
    # osoba spoza listy kierownika – jak nieistniejąca
    assert k.post("/api/live/call", json={"employee_id": emp, "sdp": SDP}).status_code == 404
    assert k.get(f"/api/live/calls?employee_id={emp}").status_code == 404
    assert k.get(f"/api/live/can-call?employee_id={emp}").status_code == 404
    with SessionLocal() as db:
        db.get(Employee, emp).department_id = dep
        db.commit()
    assert k.get(f"/api/live/can-call?employee_id={emp}").json() == {"ok": True}
    r = k.post("/api/live/call", json={"employee_id": emp, "sdp": SDP})
    assert r.status_code == 200, r.text
    cid = r.json()["id"]
    assert live.calls[cid].ring_event()["who"] == "Kier Testowy · kierownik"
    assert me.post(f"/api/live/call/{cid}/answer", json={"sdp": SDP}).status_code == 204
    assert k.post(f"/api/live/call/{cid}/end").status_code == 204
    # notatka: kierownik do swojej rozmowy, kadry też; lista na karcie dla obu
    assert k.put(f"/api/live/call/{cid}/note", json={"note": "Zmiana grafiku"}).status_code == 200
    rows = hr.get(f"/api/live/calls?employee_id={emp}").json()
    assert rows[0]["note"] == "Zmiana grafiku" and rows[0]["staff_name"] == "Kier Testowy"
    assert k.get(f"/api/live/calls?employee_id={emp}").json()[0]["mine"] is True
    # rozmowa kadr: kierownik widzi, notatki nie zmienia
    cid2 = hr.post("/api/live/call", json={"employee_id": emp, "sdp": SDP}).json()["id"]
    assert me.post(f"/api/live/call/{cid2}/end").status_code == 204
    assert k.put(f"/api/live/call/{cid2}/note", json={"note": "x"}).status_code == 403
    # bez wpisu w Wiadomościach przy rozmowie kierownika; pracownik widzi, kto dzwonił
    mine = me.get("/api/live/my-calls").json()
    assert [(r["status"], r["who"]) for r in mine] == [
        ("declined", None),
        ("completed", "Kier Testowy · kierownik"),
    ]
    assert mine[1]["thread_id"] is None
