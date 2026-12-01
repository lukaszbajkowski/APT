"""Tryb demo: przepustka admina, adresy piaskownicy niewidoczne poza nią, bezpieczniki resetu."""

import pytest
from sqlalchemy import text

from app import demo
from app.config import get_settings
from app.db import SessionLocal, engine
from app.models import Role
from app.pesel import parse
from tests.conftest import login


@pytest.fixture
def prod_with_demo(monkeypatch):
    monkeypatch.setattr(get_settings(), "demo_domain", "demo.example.test")


@pytest.fixture
def sandbox(monkeypatch):
    """Ta sama baza testowa udaje piaskownicę: APT_DEMO=true i znacznik (sprzątany po teście)."""
    monkeypatch.setattr(get_settings(), "demo", True)
    with SessionLocal() as db:
        demo.ensure_marker(db)
    yield
    with engine.begin() as conn:
        conn.execute(text("DROP TABLE IF EXISTS demo_marker"))


def test_handoff_hidden_without_demo_domain(admin_client):
    assert admin_client.post("/api/demo/handoff").status_code == 404
    assert admin_client.get("/api/auth/me").json()["demo_url"] is None


def test_handoff_admin_only_one_time(prod_with_demo, admin_client, make_user, client):
    assert admin_client.get("/api/auth/me").json()["demo_url"] == "https://demo.example.test"
    # symulacja innej roli nie odbiera adminowi trybu demo (liczy się prawdziwa rola)
    admin_client.post("/api/auth/simulate", json={"role": "hr"})
    r = admin_client.post("/api/demo/handoff")
    assert r.status_code == 200, r.text
    url = r.json()["url"]
    assert url.startswith("https://demo.example.test/api/demo/enter?t=")
    token = url.split("t=", 1)[1]
    assert client.post("/api/demo/redeem", json={"token": token}).status_code == 200
    # jednorazowa
    assert client.post("/api/demo/redeem", json={"token": token}).status_code == 404


def test_handoff_refused_for_staff(prod_with_demo, client, make_user):
    make_user("kadry", Role.hr)
    login(client, "kadry")
    assert client.get("/api/auth/me").json()["demo_url"] is None
    assert client.post("/api/demo/handoff").status_code == 403


def test_pass_expires(monkeypatch):
    token = demo.mint_pass("Admin")
    monkeypatch.setattr(demo, "PASS_TTL", -1)
    expired = demo.mint_pass("Admin")
    assert demo.redeem_pass(expired) is None
    assert demo.redeem_pass(token) == "Admin"


def test_sandbox_endpoints_hidden_outside_demo(admin_client, monkeypatch):
    assert admin_client.get("/api/demo/fake-employee").status_code == 404
    assert admin_client.post("/api/demo/reset").status_code == 404
    # APT_DEMO=true bez znacznika bazy (np. pomyłka na produkcji) – dalej nic
    monkeypatch.setattr(get_settings(), "demo", True)
    assert admin_client.get("/api/demo/fake-employee").status_code == 404
    assert admin_client.post("/api/demo/reset").status_code == 404
    with SessionLocal() as db, pytest.raises(RuntimeError):
        demo.reset(db)


def test_sandbox_generator_and_password_login_off(admin_client, sandbox, client):
    with SessionLocal() as db:
        demo._ensure_dictionaries(db)
        db.commit()
    p = admin_client.get("/api/demo/fake-employee").json()
    assert p["first_name"] and p["last_name"] and p["department_id"]
    if p["pesel"]:
        info = parse(p["pesel"])
        assert info.birth_date.isoformat() == p["birth_date"]
        assert info.sex == p["sex"]
    # formularz przyjmuje wylosowane dane
    assert admin_client.post("/api/employees", json=p).status_code == 201, p
    assert admin_client.post("/api/demo/employees", json={"count": 3}).json()["added"] == 3
    # w piaskownicy hasłem nikt się nie zaloguje
    r = client.post("/api/auth/login", json={"username": "admin", "password": "x" * 12})
    assert r.status_code == 403


def _counts() -> dict:
    with engine.connect() as conn:
        return {
            t: conn.execute(text(f"SELECT count(*) FROM {t}")).scalar()
            for t in ("countries", "training_types", "checklist_template_items")
        }


def test_sandbox_reset_keeps_admin_logged_in(admin_client, sandbox):
    before = _counts()
    assert all(before.values())
    admin_client.post("/api/demo/employees", json={"count": 2})
    r = admin_client.post("/api/demo/reset")
    assert r.status_code == 204, r.text
    # nowa sesja w odpowiedzi – dalej zalogowany (nowy token CSRF z /me)
    me = admin_client.get("/api/auth/me")
    assert me.status_code == 200 and me.json()["demo"] is True
    assert admin_client.get("/api/employees").status_code == 200
    # dane z migracji zostają (TRUNCATE … CASCADE nie zabiera rodzajów szkoleń ani krajów)
    assert _counts() == before
    with engine.connect() as conn:
        assert conn.execute(text("SELECT count(*) FROM employees WHERE country_id IS NOT NULL")).scalar()


def test_sandbox_rich_data_echo_outbox_snapshot(admin_client, sandbox):
    from app import mailer, push, sms

    saved = (mailer.outbox, sms.outbox, push.notify_users, mailer.send_now)
    try:
        demo.install_outbox()
        assert admin_client.post("/api/demo/reset").status_code == 204
        admin_client.headers["X-CSRF-Token"] = admin_client.get("/api/auth/me").json()["csrf_token"]
        with engine.connect() as conn:
            q = lambda t: conn.execute(text(f"SELECT count(*) FROM {t}")).scalar()  # noqa: E731
            assert q("trainings") and q("medical_exams") and q("employee_requests") and q("checklist_items")
            assert q("hr_threads") >= 5 and q("broadcast_recipients") and q("users WHERE role = 'employee'")
        # odpowiedź kadr → „pracownik” odpisuje
        tid = admin_client.get("/api/hr-messages").json()[0]["id"]
        assert (
            admin_client.post(f"/api/hr-messages/{tid}/messages", json={"body": "Sprawdzę"}).status_code
            == 200
        )
        with SessionLocal() as db:
            demo._echo(db)
        last = admin_client.get(f"/api/hr-messages/{tid}").json()["messages"][-1]
        assert not last["from_staff"]
        # wysyłki trafiają do „Co by wyszło”
        mailer.outbox.append(("a@example.invalid", "Temat", "Treść"))
        # wysyłka bezpośrednia (np. dokument e-mailem) w demo też nie wychodzi naprawdę
        from app.emails import Email

        mailer.send_now("b@example.invalid", Email(subject="Dokument", title="Dokument"))
        assert admin_client.get("/api/demo/outbox").json()[0]["subject"] == "Dokument"
        assert admin_client.get("/api/demo/outbox").json()[1]["subject"] == "Temat"
        # migawka: zapis → zmiana → przywrócenie
        before = admin_client.get("/api/demo/status").json()["employees"]
        assert admin_client.post("/api/demo/snapshot").status_code == 204
        admin_client.post("/api/demo/employees", json={"count": 2})
        assert admin_client.post("/api/demo/snapshot/restore").status_code == 204
        admin_client.headers["X-CSRF-Token"] = admin_client.get("/api/auth/me").json()["csrf_token"]
        st = admin_client.get("/api/demo/status").json()
        assert st["employees"] == before and st["snapshot_at"]
        # po przywróceniu nowe wpisy dostają wolne identyfikatory
        assert admin_client.post("/api/demo/employees", json={"count": 1}).json()["added"] == 1
        # scenariusz
        keys = [s["key"] for s in admin_client.get("/api/demo/scenarios").json()]
        r = admin_client.post(f"/api/demo/scenarios/{keys[0]}").json()
        assert r["steps"] and r["link"]
    finally:
        mailer.outbox, sms.outbox, push.notify_users, mailer.send_now = saved
        with engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS demo_snapshot CASCADE"))


def test_training_invite_exercise_quiz(admin_client, sandbox, client):
    from fastapi.testclient import TestClient

    from app import demo_training
    from app.main import app

    with SessionLocal() as db:
        demo_training.ensure_schema(db)
        demo._ensure_dictionaries(db)
        db.commit()
    try:
        r = admin_client.post("/api/demo/invites", json={"name": "Jan Kursant", "role": "hr"})
        assert r.status_code == 200, r.text
        token = r.json()["url"].split("t=", 1)[1]
        assert admin_client.get("/api/demo/invites").json()[0]["name"] == "Jan Kursant"
        # uczestnik wchodzi linkiem – prosto do ćwiczeń, w roli Kadry
        t = TestClient(app)
        j = t.get(f"/api/demo/join?t={token}", follow_redirects=False)
        assert j.status_code == 303 and j.headers["location"] == "/cwiczenia"
        me = t.get("/api/auth/me").json()
        assert me["user"]["role"] == "hr" and me["demo"] is True
        t.headers["X-CSRF-Token"] = me["csrf_token"]
        keys = [e["key"] for e in t.get("/api/demo/exercises").json()]
        assert "przyjecie" in keys and "agencja" not in keys
        st = t.post("/api/demo/exercises/przyjecie/start").json()
        assert st["started"] and not any(x["done"] for x in st["tasks"])
        # zadanie wykonane w aplikacji → odhacza się samo, a „co się zmieniło” pokazuje zdarzenie
        req_id = t.get("/api/employee-requests").json()[0]["id"]
        assert t.post(f"/api/employee-requests/{req_id}/approve", json={}).status_code == 200
        st = t.get("/api/demo/exercises/przyjecie").json()
        assert st["tasks"][0]["done"] and any(
            c["action"] == "employee_request_approved" for c in st["changes"]
        )
        done = t.post("/api/demo/exercises/przyjecie/finish", json={"answers": [1, 0]}).json()
        assert done["finished"] and done["score"] == 2
        res = admin_client.get("/api/demo/results").json()
        assert res[0]["name"] == "Jan Kursant" and res[0]["quiz"] == "2/2"
        # lista uczestników: wszedł, był aktywny, ukończył 1 z 3 ćwiczeń dla Kadr
        inv = admin_client.get("/api/demo/invites").json()[0]
        assert inv["joined_at"] and inv["last_seen_at"] and not inv["expired"]
        assert inv["finished"] == 1 and inv["total"] == 8
        # zły albo przeterminowany link – bez wejścia
        bad = TestClient(app).get("/api/demo/join?t=zly-token-1234567890", follow_redirects=False)
        assert bad.headers["location"].startswith("/login")
    finally:
        with engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS demo_meta CASCADE"))


def test_sandbox_unique_names_and_placeholder_photos(admin_client, sandbox):
    with SessionLocal() as db:
        demo._ensure_dictionaries(db)
        db.commit()
    # pula wystarcza na dużą firmę (2000 osób) – bez dwóch takich samych „nazwisko + imię”
    combos = len(demo.PL_LAST) * (len(demo.PL_M) + len(demo.PL_F)) + len(demo.UA_LAST) * (
        len(demo.UA_M) + len(demo.UA_F)
    )
    assert combos >= 2200
    assert admin_client.post("/api/demo/employees", json={"count": 30}).json()["added"] == 30
    with engine.connect() as conn:
        dup = conn.execute(
            text(
                "SELECT count(*) FROM (SELECT last_name, first_name FROM employees "
                "GROUP BY 1, 2 HAVING count(*) > 1) d"
            )
        ).scalar()
    assert dup == 0
    # przykładowe zdjęcie z serwera – jak zwykłe dodanie zdjęcia (plik, wpis w dzienniku)
    eid = admin_client.get("/api/employees").json()["items"][0]["id"]
    assert admin_client.post(f"/api/demo/employees/{eid}/placeholder-photo").status_code == 200
    e = admin_client.get(f"/api/employees/{eid}").json()
    assert e["has_photo"]
    assert admin_client.get(f"/api/employees/{eid}/photo").headers["content-type"] == "image/jpeg"


def test_placeholder_photo_hidden_outside_sandbox(admin_client):
    assert admin_client.post("/api/demo/employees/1/placeholder-photo").status_code == 404


def test_training_invite_sent_by_email(admin_client, sandbox, monkeypatch):
    from app import demo_training, mailer

    sent: list[tuple[str, str]] = []
    monkeypatch.setattr(mailer, "enabled", lambda: True)
    monkeypatch.setattr(mailer, "send_now", lambda to, mail: sent.append((to, mail.subject)))
    monkeypatch.setattr(
        mailer, "real_send_now", lambda to, mail: sent.append((to, mail.subject)), raising=False
    )
    with SessionLocal() as db:
        demo_training.ensure_schema(db)
    try:
        r = admin_client.post(
            "/api/demo/invites", json={"name": "Ola Kursantka", "role": "agency", "email": "ola@example.com"}
        ).json()
        assert r["sent"] is True and sent == [
            ("ola@example.com", "Zaproszenie na szkolenie z aplikacji APT iD")
        ]
        inv = admin_client.get("/api/demo/invites").json()[0]
        assert inv["email"] == "ola@example.com" and inv["sent_at"]
        # bez adresu – tylko link do skopiowania
        assert (
            admin_client.post("/api/demo/invites", json={"name": "Bez Maila", "role": "hr"}).json()["sent"]
            is False
        )
        assert (
            admin_client.post(
                "/api/demo/invites", json={"name": "Zly", "role": "hr", "email": "nie-email"}
            ).status_code
            == 422
        )
    finally:
        with engine.begin() as conn:
            conn.execute(text("DROP SCHEMA IF EXISTS demo_meta CASCADE"))


def test_exercises_have_checks_for_every_task():
    """Każde zadanie każdego ćwiczenia ma sprawdzenie w _done (inaczej nie dałoby się go ukończyć)."""
    import inspect

    from app import demo_training

    src = inspect.getsource(demo_training._done)
    for key, ex in demo_training.EXERCISES.items():
        assert f'"{key}"' in src, key
        assert len(ex["quiz"]) >= 1 and all(0 <= q["correct"] < len(q["options"]) for q in ex["quiz"])
        for t in ex["tasks"]:
            assert f'done.append("{t["key"]}")' in src, (key, t["key"])
