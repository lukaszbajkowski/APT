from datetime import UTC, datetime, timedelta

from sqlalchemy import select, text, update

from app.db import SessionLocal, engine
from app.models import AuditLog, Role, User, UserSession
from tests.conftest import PASSWORD, login


def actions() -> list[str]:
    with SessionLocal() as db:
        return list(db.scalars(select(AuditLog.action).order_by(AuditLog.id)))


def test_health(client):
    assert client.get("/api/health").json() == {"status": "ok"}


def test_login_sets_httponly_cookie_and_returns_csrf(client, make_user):
    make_user("jan", Role.hr)
    r = client.post("/api/auth/login", json={"username": "JAN ", "password": PASSWORD})
    assert r.status_code == 200
    body = r.json()
    assert body["user"]["username"] == "jan"
    assert body["user"]["role"] == "hr"
    assert len(body["csrf_token"]) > 20
    set_cookie = r.headers["set-cookie"].lower()
    assert "httponly" in set_cookie
    assert "samesite=strict" in set_cookie
    assert "path=/api" in set_cookie
    assert actions() == ["login"]


def test_me_requires_login(client):
    assert client.get("/api/auth/me").status_code == 401


def test_wrong_password_and_unknown_user_same_message(client, make_user):
    make_user("jan")
    r1 = client.post("/api/auth/login", json={"username": "jan", "password": "zle"})
    r2 = client.post("/api/auth/login", json={"username": "nikt", "password": "zle"})
    assert r1.status_code == r2.status_code == 401
    assert r1.json() == r2.json()
    assert actions() == ["login_failed", "login_failed"]


def test_throttle_after_five_failures_is_generic(client, make_user):
    make_user("jan")
    for _ in range(5):
        r = client.post("/api/auth/login", json={"username": "jan", "password": "zle"})
        assert r.status_code == 401
    r = client.post("/api/auth/login", json={"username": "jan", "password": PASSWORD})
    assert r.status_code == 429
    # nieistniejący login zachowuje się identycznie
    for _ in range(5):
        client.post("/api/auth/login", json={"username": "nikt", "password": "zle"})
    r2 = client.post("/api/auth/login", json={"username": "nikt", "password": "zle"})
    assert r2.status_code == 429 and r2.json() == r.json()
    # konto nie zostało zablokowane – obcy nie odetnie użytkownika
    with SessionLocal() as db:
        user = db.scalar(select(User).where(User.username == "jan"))
        assert user.locked_until is None


def test_lock_expires(client, make_user):
    make_user("jan")
    with SessionLocal() as db:
        db.execute(update(User).values(locked_until=datetime.now(UTC) - timedelta(seconds=1)))
        db.commit()
    login(client, "jan")


def test_mfa_lock_hidden_without_password(client, make_user):
    make_user("jan")
    with SessionLocal() as db:
        db.execute(update(User).values(locked_until=datetime.now(UTC) + timedelta(minutes=10)))
        db.commit()
    assert client.post("/api/auth/login", json={"username": "jan", "password": "zle"}).status_code == 401
    assert client.post("/api/auth/login", json={"username": "jan", "password": PASSWORD}).status_code == 423


def test_inactive_user_cannot_login(client, make_user):
    make_user("jan", is_active=False)
    r = client.post("/api/auth/login", json={"username": "jan", "password": PASSWORD})
    assert r.status_code == 401


def test_csrf_required_for_unsafe_methods(client, make_user):
    make_user("jan")
    login(client, "jan")
    del client.headers["X-CSRF-Token"]
    assert client.post("/api/auth/logout").status_code == 403
    client.headers["X-CSRF-Token"] = "falszywy"
    assert client.post("/api/auth/logout").status_code == 403


def test_logout_revokes_session(client, make_user):
    make_user("jan")
    login(client, "jan")
    assert client.post("/api/auth/logout").status_code == 204
    assert client.get("/api/auth/me").status_code == 401


def test_idle_timeout(client, make_user):
    make_user("jan")
    login(client, "jan")
    with SessionLocal() as db:
        db.execute(update(UserSession).values(last_seen_at=datetime.now(UTC) - timedelta(minutes=31)))
        db.commit()
    r = client.get("/api/auth/me")
    assert r.status_code == 401
    assert "bezczynności" in r.json()["detail"]
    with SessionLocal() as db:
        log = db.scalars(select(AuditLog).where(AuditLog.action == "session_expired")).one()
        assert log.username == "jan" and log.details == {"reason": "idle"}
    # kolejne żądania z tą sesją nie dopisują już wpisów
    client.get("/api/auth/me")
    with SessionLocal() as db:
        assert len(list(db.scalars(select(AuditLog).where(AuditLog.action == "session_expired")))) == 1


def test_logout_reason_idle(client, make_user):
    make_user("jan")
    login(client, "jan")
    assert client.post("/api/auth/logout?reason=idle").status_code == 204
    with SessionLocal() as db:
        log = db.scalars(select(AuditLog).where(AuditLog.action == "logout")).one()
        assert log.details == {"reason": "idle"}


def test_must_change_password_blocks_other_endpoints(client, make_user):
    make_user("jan", Role.admin, must_change_password=True)
    body = login(client, "jan")
    assert body["user"]["must_change_password"] is True
    r = client.get("/api/users")
    assert r.status_code == 403
    assert r.json()["detail"]["code"] == "password_change_required"
    # /me nadal działa
    assert client.get("/api/auth/me").status_code == 200


def test_change_password_flow(client, make_user):
    make_user("jan", Role.admin, must_change_password=True)
    login(client, "jan")

    r = client.post(
        "/api/auth/change-password",
        json={"current_password": "zle", "new_password": "Nowe-Haslo-456789"},
    )
    assert r.status_code == 400

    r = client.post(
        "/api/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "krotkie"},
    )
    assert r.status_code == 400

    r = client.post(
        "/api/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "Nowe-Haslo-456789"},
    )
    assert r.status_code == 200, r.text
    assert r.json()["user"]["must_change_password"] is False
    assert client.get("/api/users").status_code == 200

    client.post("/api/auth/logout")
    login(client, "jan", "Nowe-Haslo-456789")


def test_change_password_revokes_other_sessions(make_user):
    from fastapi.testclient import TestClient

    from app.main import app

    make_user("jan")
    a, b = TestClient(app), TestClient(app)
    login(a, "jan")
    login(b, "jan")
    r = a.post(
        "/api/auth/change-password",
        json={"current_password": PASSWORD, "new_password": "Nowe-Haslo-456789"},
    )
    assert r.status_code == 200
    assert a.get("/api/auth/me").status_code == 200
    assert b.get("/api/auth/me").status_code == 401


def test_audit_log_is_append_only(client, make_user):
    make_user("jan")
    login(client, "jan")
    import pytest
    from sqlalchemy.exc import DBAPIError

    with pytest.raises(DBAPIError):
        with engine.begin() as conn:
            conn.execute(text("UPDATE audit_log SET action = 'x'"))
    with pytest.raises(DBAPIError):
        with engine.begin() as conn:
            conn.execute(text("DELETE FROM audit_log"))


def test_hint_seen_kept_on_account_per_device_type(client, make_user):
    make_user("ola", Role.hr)
    login(client, "ola")
    assert client.get("/api/auth/me").json()["seen_hints"] == []
    for key in ["phone:/zadania", "phone:/zadania", "desktop:/zadania"]:
        assert client.post("/api/auth/hint-seen", json={"key": key}).status_code == 204
    assert client.post("/api/auth/hint-seen", json={"key": "tablet:/x"}).status_code == 422
    # nowa przeglądarka = nowe logowanie, a podpowiedzi zostają zamknięte
    client.cookies.clear()
    login(client, "ola")
    assert client.get("/api/auth/me").json()["seen_hints"] == ["phone:/zadania", "desktop:/zadania"]


def test_nav_side_kept_on_account(client, make_user):
    make_user("ola", Role.hr)
    login(client, "ola")
    assert client.get("/api/auth/me").json()["nav_side"] == "left"
    assert client.post("/api/auth/nav-side", json={"side": "right"}).status_code == 204
    assert client.post("/api/auth/nav-side", json={"side": "top"}).status_code == 422
    client.cookies.clear()
    login(client, "ola")
    assert client.get("/api/auth/me").json()["nav_side"] == "right"
    assert client.post("/api/auth/nav-side", json={"side": "dock"}).status_code == 204
    assert client.get("/api/auth/me").json()["nav_side"] == "dock"


def test_prefs_start_screen(client, make_user):
    make_user("ola", Role.hr)
    login(client, "ola")
    assert client.get("/api/auth/me").json()["prefs"] == {}
    assert client.patch("/api/auth/prefs", json={"start": "/zadania"}).json() == {"start": "/zadania"}
    assert client.patch("/api/auth/prefs", json={"start": "/admin"}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"color": "red"}).status_code == 422
    client.cookies.clear()
    login(client, "ola")
    assert client.get("/api/auth/me").json()["prefs"] == {"start": "/zadania"}
    assert client.patch("/api/auth/prefs", json={"start": None}).json() == {}


def test_prefs_employee_columns(client, make_user):
    make_user("ola", Role.hr)
    login(client, "ola")
    cols = ["position", "agency", "hire"]
    assert client.patch("/api/auth/prefs", json={"emp_cols": cols}).json()["emp_cols"] == cols
    assert client.patch("/api/auth/prefs", json={"emp_cols": ["agency", "agency"]}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"emp_cols": ["pesel"]}).status_code == 422
    assert client.get("/api/auth/me").json()["prefs"]["emp_cols"] == cols


def test_prefs_employee_phones(client, make_user):
    make_user("ewa", Role.hr)
    login(client, "ewa")
    admin_client = client
    r = admin_client.patch("/api/auth/prefs", json={"emp_phones": ["abroad"]})
    assert r.status_code == 200 and r.json()["emp_phones"] == ["abroad"]
    assert admin_client.patch("/api/auth/prefs", json={"emp_phones": ["pl", "pl"]}).status_code == 422
    assert admin_client.patch("/api/auth/prefs", json={"emp_phones": ["x"]}).status_code == 422
    r = admin_client.patch("/api/auth/prefs", json={"start": "/szkolenia"})
    assert r.status_code == 200 and r.json()["start"] == "/szkolenia"


def test_prefs_dock(client, make_user):
    make_user("ewa", Role.hr)
    login(client, "ewa")
    r = client.patch(
        "/api/auth/prefs",
        json={
            "dock_size": 60,
            "dock_mag": 0,
            "dock_alpha": 50,
            "dock_labels": False,
            "dock_items": ["/", "/zadania"],
        },
    )
    assert (
        r.status_code == 200
        and r.json()["dock_items"] == ["/", "/zadania"]
        and r.json()["dock_labels"] is False
    )
    assert client.patch("/api/auth/prefs", json={"dock_size": 101}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"dock_items": ["/", "/"]}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"dock_items": ["javascript:x"]}).status_code == 422


def test_prefs_density(client, make_user):
    make_user("ewa", Role.hr)
    login(client, "ewa")
    r = client.patch("/api/auth/prefs", json={"density": "compact"})
    assert r.status_code == 200 and r.json()["density"] == "compact"
    assert client.patch("/api/auth/prefs", json={"density": "tiny"}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"msg_tab": "in_progress"}).json()["msg_tab"] == "in_progress"
    assert client.patch("/api/auth/prefs", json={"msg_tab": "archive"}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"motion": "reduce"}).json()["motion"] == "reduce"
    r = client.patch("/api/auth/prefs", json={"sound_ring": 0, "sound_msg": False})
    assert r.json()["sound_ring"] == 0 and r.json()["sound_msg"] is False
    assert client.patch("/api/auth/prefs", json={"sound_ring": 150}).status_code == 422


def test_prefs_quiet(client, make_user):
    make_user("ewa", Role.hr)
    login(client, "ewa")
    from datetime import datetime

    from app.quiet import TZ, in_quiet

    r = client.patch("/api/auth/prefs", json={"quiet": {"start": "17:00", "end": "08:00", "weekend": True}})
    assert r.status_code == 200 and r.json()["quiet"]["start"] == "17:00"
    assert (
        client.patch("/api/auth/prefs", json={"quiet": {"start": "25:00", "end": "08:00"}}).status_code == 422
    )
    q = {"quiet": {"start": "17:00", "end": "08:00", "weekend": True}}
    assert in_quiet(q, datetime(2026, 12, 16, 22, 0, tzinfo=TZ))  # środa wieczorem
    assert in_quiet(q, datetime(2026, 12, 16, 7, 59, tzinfo=TZ))
    assert not in_quiet(q, datetime(2026, 12, 16, 12, 0, tzinfo=TZ))
    assert in_quiet(q, datetime(2026, 12, 19, 12, 0, tzinfo=TZ))  # sobota
    assert not in_quiet(
        {"quiet": {"start": "09:00", "end": "17:00"}}, datetime(2026, 12, 19, 18, 0, tzinfo=TZ)
    )
    assert client.patch("/api/auth/prefs", json={"quiet": None}).status_code == 200


def test_prefs_pins(client, make_user):
    make_user("ewa", Role.hr)
    login(client, "ewa")
    r = client.patch("/api/auth/prefs", json={"pins": ["/dokumenty-pobytowe", "/zestawienia"]})
    assert r.status_code == 200 and r.json()["pins"] == ["/dokumenty-pobytowe", "/zestawienia"]
    assert client.patch("/api/auth/prefs", json={"pins": ["/a", "/a"]}).status_code == 422
    assert client.patch("/api/auth/prefs", json={"pins": ["javascript:x"]}).status_code == 422


def test_pilot_metrics(client, make_user):
    from app.db import SessionLocal
    from app.models import Agency, Employee

    with SessionLocal() as db:
        a = Agency(name="Pilotowa test")
        db.add(a)
        db.flush()
        db.add_all(
            [
                Employee(first_name="A", last_name="B", agency_id=a.id),
                Employee(first_name="C", last_name="D", agency_id=a.id),
            ]
        )
        db.commit()
        aid = a.id
    make_user("szef", Role.admin)
    login(client, "szef")
    assert client.get("/api/pilot").json()["configured"] is False
    r = client.patch("/api/auth/prefs", json={"pilot": {"agency_id": aid, "start": "2026-12-01"}})
    assert r.status_code == 200 and r.json()["pilot"]["start"] == "2026-12-01"
    d = client.get("/api/pilot").json()
    assert d["configured"] and d["people"] == 2
    keys = {m["key"] for m in d["metrics"]}
    assert {"cards", "accounts", "broadcast", "replies", "calls", "attention", "errors"} <= keys
    assert len(d["weeks"]) == 3
    assert client.get("/api/auth/me").json()["prefs"]["pilot"]["baseline"] >= 0
    make_user("ewa", Role.hr)
    login(client, "ewa")
    assert client.get("/api/pilot").status_code == 403
