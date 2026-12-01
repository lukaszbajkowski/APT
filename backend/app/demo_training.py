# ruff: noqa: E501  (długie teksty ćwiczeń po polsku i zapytania SQL)
"""Tryb demo – ćwiczenia szkoleniowe (wspólna piaskownica).

Uczestnik dostaje od administratora osobisty link (7 dni) z rolą: Kadry, Kierownik albo Agencja. Wchodzi tylko do
piaskownicy. Ćwiczenie przygotowuje „swoje” dane (np. osobne zgłoszenie), a zadania odhaczają się same: serwer
sprawdza dziennik zdarzeń i stan danych od startu ćwiczenia. Na końcu krótki sprawdzian. Zaproszenia i wyniki są
w schemacie `demo_meta` – nocny reset danych (tylko schemat public) ich nie czyści.
"""

from __future__ import annotations

import hashlib
import json
import secrets
from datetime import datetime, timedelta

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.demo import TZ, _d, fake_employee
from app.models import (
    Agency,
    AuditLog,
    Department,
    Employee,
    EmployeeRequest,
    EmployeeStatus,
    MedicalExam,
    Role,
    Training,
    User,
    UserScope,
)
from app.security import hash_password

INVITE_DAYS = 7
ROLE_LABEL = {"hr": "Kadry", "manager": "Kierownik", "agency": "Agencja", "admin": "Administrator"}

EXERCISES: dict[str, dict] = {
    "przyjecie": {
        "title": "Przyjęcie nowej osoby",
        "role": "hr",
        "minutes": 5,
        "summary": "Zgłoszenie od agencji → kartoteka → zdjęcie → karta",
        "tasks": [
            {
                "key": "approve",
                "text": "Przyjmij zgłoszenie: {name} (Zgłoszenia nowych osób).",
                "hint": "Dziś → „Zdecyduj” albo menu Zgłoszenia nowych osób → Sprawdź → Przyjmij.",
            },
            {
                "key": "photo",
                "text": "Dodaj tej osobie zdjęcie do karty.",
                "hint": "Karta pracownika → kliknij miejsce na zdjęcie → wybierz plik lub zrób zdjęcie.",
            },
            {
                "key": "card",
                "text": "Wydrukuj jej kartę identyfikacyjną.",
                "hint": "Karta pracownika → „⋯” → Drukuj kartę.",
            },
        ],
        "quiz": [
            {
                "q": "Skąd bierze się checklista wdrożenia nowej osoby?",
                "options": [
                    "Kadry dodają ją ręcznie",
                    "Tworzy się sama przy przyjęciu, z szablonu",
                    "Wysyła ją agencja",
                ],
                "correct": 1,
            },
            {
                "q": "Kiedy nadawany jest numer ewidencyjny?",
                "options": ["Przy zapisaniu osoby w kartotece", "Przy wydruku karty", "Wpisuje go agencja"],
                "correct": 0,
            },
        ],
    },
    "odnowienie": {
        "title": "Odnawianie badań i szkoleń",
        "role": "hr",
        "minutes": 5,
        "summary": "„Dziś → Odnów”: nowe badanie i szkolenie",
        "tasks": [
            {
                "key": "exam",
                "text": "Wpisz nowe badanie okresowe osobie: {name} (poprzednie wygasło).",
                "hint": "Dziś → „Odnów” → osoba → Badania lekarskie → Dodaj badanie.",
            },
            {
                "key": "training",
                "text": "Wpisz tej osobie nowe szkolenie w miejsce kończącego się.",
                "hint": "Karta pracownika → Szkolenia i uprawnienia → Dodaj szkolenie.",
            },
        ],
        "quiz": [
            {
                "q": "Gdzie najszybciej zobaczysz, czyje badania niedługo wygasają?",
                "options": ["Raporty → Zatrudnienia", "Dziś → „Odnów”", "Dziennik zdarzeń"],
                "correct": 1,
            },
            {
                "q": "Co dzieje się ze sprawą w „Dziś” po wpisaniu nowego badania?",
                "options": [
                    "Znika z listy",
                    "Trzeba ją zamknąć ręcznie",
                    "Przechodzi do archiwum po tygodniu",
                ],
                "correct": 0,
            },
        ],
    },
    "komunikat": {
        "title": "Komunikat z potwierdzeniem",
        "role": "hr",
        "minutes": 4,
        "summary": "Do wydziału, potem przypomnienie",
        "tasks": [
            {
                "key": "sent",
                "text": "Wyślij komunikat do wydziału Produkcja.",
                "hint": "Komunikaty → Nowy komunikat → Do: wydział Produkcja.",
            },
            {
                "key": "remind",
                "text": "Przypomnij tym, którzy jeszcze nie przeczytali.",
                "hint": "Otwórz wysłany komunikat → „Przypomnij tym, którzy nie przeczytali”.",
            },
        ],
        "quiz": [
            {
                "q": "Skąd wiesz, kto przeczytał komunikat?",
                "options": [
                    "Pracownik oddzwania",
                    "Licznik „Przeczytało X z Y” przy komunikacie",
                    "Z e-maila zwrotnego",
                ],
                "correct": 1,
            },
            {
                "q": "Kto dostanie przypomnienie?",
                "options": ["Wszyscy odbiorcy", "Tylko ci, którzy nie przeczytali", "Tylko kierownicy"],
                "correct": 1,
            },
        ],
    },
    "agencja": {
        "title": "Agencja: zgłoszenie i badania",
        "role": "agency",
        "minutes": 4,
        "summary": "W roli agencji: nowa osoba i badanie",
        "tasks": [
            {
                "key": "request",
                "text": "Zgłoś nową osobę do kadr (możesz wylosować dane).",
                "hint": "Zgłoszenia nowych osób → Zgłoś nową osobę → „Wypełnij”.",
            },
            {
                "key": "exam",
                "text": "Wgraj badanie lekarskie jednej ze swoich osób.",
                "hint": "Pracownicy → osoba → Badania lekarskie → Dodaj.",
            },
        ],
        "quiz": [
            {
                "q": "Kogo widzi agencja na liście pracowników?",
                "options": ["Wszystkich w firmie", "Tylko swoich ludzi", "Nikogo – tylko zgłoszenia"],
                "correct": 1,
            },
            {
                "q": "Co dzieje się ze zgłoszeniem agencji?",
                "options": [
                    "Od razu trafia do kartoteki",
                    "Czeka na decyzję kadr w „Dziś”",
                    "Wraca do agencji do podpisu",
                ],
                "correct": 1,
            },
        ],
    },
    "kierownik": {
        "title": "Kierownik: mój wydział",
        "role": "manager",
        "minutes": 3,
        "summary": "Co widzi i może zmienić kierownik",
        "tasks": [
            {
                "key": "position",
                "text": "Zmień stanowisko jednej osoby ze swojego wydziału.",
                "hint": "Pracownicy → osoba → Edytuj → Stanowisko.",
            },
            {
                "key": "checklist",
                "text": "Odhacz zadanie z checklisty, za które odpowiada kierownik.",
                "hint": "Zadania albo karta osoby → Wdrożenie → zadanie „kierownik”.",
            },
        ],
        "quiz": [
            {
                "q": "Co kierownik może zmienić w danych osoby?",
                "options": ["Wszystko, także PESEL", "Stanowisko i uwagi", "Nic – tylko podgląd"],
                "correct": 1,
            },
            {
                "q": "Kogo widzi kierownik?",
                "options": ["Osoby ze swojego wydziału", "Wszystkich", "Tylko siebie"],
                "correct": 0,
            },
        ],
    },
    "dokumenty": {
        "title": "Dokument do podpisu",
        "role": "hr",
        "minutes": 5,
        "summary": "Z szablonu → PDF → podpis pracownika",
        "tasks": [
            {
                "key": "generated",
                "text": "Wygeneruj dokument z szablonu dla osoby: {name}.",
                "hint": "Karta pracownika → Dokumenty → Generuj dokument → wybierz szablon → Generuj.",
            },
            {
                "key": "signature",
                "text": "Poproś tę osobę o podpis dokumentu.",
                "hint": "Dokumenty → wygenerowany dokument → „⋯” → poproś o podpis.",
            },
        ],
        "quiz": [
            {
                "q": "Skąd dokument bierze imię, nazwisko i stanowisko?",
                "options": [
                    "Wpisuje się je ręcznie",
                    "Z kartoteki – pola szablonu wypełniają się same",
                    "Z poprzedniego dokumentu",
                ],
                "correct": 1,
            },
            {
                "q": "Jak sprawdzisz, czy pracownik podpisał dokument?",
                "options": [
                    "Stan „Podpisany” przy dokumencie na karcie",
                    "Trzeba zadzwonić",
                    "Tylko w Dzienniku zdarzeń",
                ],
                "correct": 0,
            },
        ],
    },
    "wiadomosci": {
        "title": "Wiadomość od pracownika",
        "role": "hr",
        "minutes": 4,
        "summary": "Odpowiedź i zamknięcie sprawy w Wiadomościach",
        "tasks": [
            {
                "key": "reply",
                "text": "Odpowiedz na wiadomość od dowolnego pracownika.",
                "hint": "Wiadomości → wybierz rozmowę → wpisz odpowiedź → Wyślij.",
            },
            {
                "key": "status",
                "text": "Zmień stan tej rozmowy (np. na załatwioną).",
                "hint": "W otwartej rozmowie → stan sprawy u góry.",
            },
        ],
        "quiz": [
            {
                "q": "W jakim języku pracownik zobaczy Twoją odpowiedź?",
                "options": ["Zawsze po polsku", "W swoim języku – aplikacja tłumaczy", "Po angielsku"],
                "correct": 1,
            },
            {
                "q": "Po co zmieniać stan rozmowy?",
                "options": [
                    "Żeby było widać, co jeszcze czeka na kadry",
                    "Żeby usunąć rozmowę",
                    "Żeby zablokować pracownika",
                ],
                "correct": 0,
            },
        ],
    },
    "konto": {
        "title": "Konto pracownika i aktualizacja danych",
        "role": "hr",
        "minutes": 4,
        "summary": "Zaproszenie do aplikacji i link do uzupełnienia danych",
        "tasks": [
            {
                "key": "invite",
                "text": "Zaproś do aplikacji osobę: {name}.",
                "hint": "Karta pracownika → Konto w aplikacji → Zaproszenie do aplikacji.",
            },
            {
                "key": "datalink",
                "text": "Wyślij tej osobie link do aktualizacji danych.",
                "hint": "Karta pracownika → Link do aktualizacji danych → Wyślij link.",
            },
        ],
        "quiz": [
            {
                "q": "Jak pracownik loguje się do aplikacji?",
                "options": [
                    "Loginem i hasłem od kadr",
                    "Kluczem dostępu na swoim telefonie",
                    "Numerem PESEL",
                ],
                "correct": 1,
            },
            {
                "q": "Co się dzieje z danymi wpisanymi przez link?",
                "options": ["Od razu nadpisują kartotekę", "Trafiają do kadr do sprawdzenia", "Giną po 24 h"],
                "correct": 1,
            },
        ],
    },
    "odejscie": {
        "title": "Odejście z pracy",
        "role": "hr",
        "minutes": 3,
        "summary": "Archiwum i checklista odejścia",
        "tasks": [
            {
                "key": "terminated",
                "text": "Przenieś do archiwum osobę: {name} (zwolnienie).",
                "hint": "Karta pracownika → „⋯” → Przenieś do archiwum → data końca.",
            },
            {
                "key": "checklist",
                "text": "Odhacz jedno zadanie z jej checklisty odejścia.",
                "hint": "Karta tej osoby → Checklisty → Odejście → zaznacz zadanie.",
            },
        ],
        "quiz": [
            {
                "q": "Co tworzy się samo przy przeniesieniu do archiwum?",
                "options": ["Świadectwo pracy", "Checklista odejścia", "Nic"],
                "correct": 1,
            },
            {
                "q": "Czy osobę z archiwum można zatrudnić ponownie?",
                "options": [
                    "Nie, trzeba ją dodać od nowa",
                    "Tak – „Zatrudnij ponownie” na jej karcie",
                    "Tylko administrator w bazie",
                ],
                "correct": 1,
            },
        ],
    },
    "legalnosc": {
        "title": "Legalność pobytu i pracy",
        "role": "hr",
        "minutes": 3,
        "summary": "Dokument pobytowy z datą ważności",
        "tasks": [
            {
                "key": "permit",
                "text": "Dodaj dokument pobytowy (np. kartę pobytu) osobie: {name}.",
                "hint": "Karta pracownika → Legalność pobytu i pracy → Dodaj dokument.",
            },
        ],
        "quiz": [
            {
                "q": "Skąd dowiesz się, że karta pobytu się kończy?",
                "options": [
                    "Sprawa pojawi się w „Dziś” przed końcem ważności",
                    "Pracownik sam przyjdzie",
                    "Z raportu rocznego",
                ],
                "correct": 0,
            },
        ],
    },
    "brama": {
        "title": "Kontrola karty na bramie",
        "role": "manager",
        "minutes": 2,
        "summary": "Telefon jako czytnik kart",
        "tasks": [
            {
                "key": "scan",
                "text": "Zeskanuj kartę dowolnej osoby (albo wpisz jej numer w skanerze).",
                "hint": "Menu → Skaner kart → zeskanuj kod albo wpisz numer ręcznie.",
            },
        ],
        "quiz": [
            {
                "q": "Co pokazuje skaner po odczytaniu karty?",
                "options": [
                    "Tylko numer",
                    "Zdjęcie, nazwisko i czy osoba jest aktywna",
                    "Pełną kartotekę z PESEL",
                ],
                "correct": 1,
            },
        ],
    },
}


def ensure_schema(db: Session) -> None:
    db.execute(text("CREATE SCHEMA IF NOT EXISTS demo_meta"))
    db.execute(
        text(
            "CREATE TABLE IF NOT EXISTS demo_meta.invites (id serial PRIMARY KEY, token_hash text UNIQUE NOT NULL, "
            "name text NOT NULL, role text NOT NULL, created_at timestamptz NOT NULL, expires_at timestamptz NOT NULL)"
        )
    )
    db.execute(text("ALTER TABLE demo_meta.invites ADD COLUMN IF NOT EXISTS email text"))
    db.execute(text("ALTER TABLE demo_meta.invites ADD COLUMN IF NOT EXISTS sent_at timestamptz"))
    db.execute(text("ALTER TABLE demo_meta.invites ADD COLUMN IF NOT EXISTS joined_at timestamptz"))
    db.execute(text("ALTER TABLE demo_meta.invites ADD COLUMN IF NOT EXISTS last_seen_at timestamptz"))
    db.execute(
        text(
            "CREATE TABLE IF NOT EXISTS demo_meta.progress (who text NOT NULL, name text NOT NULL, role text NOT NULL, "
            "exercise text NOT NULL, started_at timestamptz NOT NULL, ctx jsonb NOT NULL DEFAULT '{}', "
            "done jsonb NOT NULL DEFAULT '[]', answers jsonb, score int, finished_at timestamptz, "
            "PRIMARY KEY (who, exercise))"
        )
    )
    db.commit()


def _hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


# ---------------------------------------------------------------- zaproszenia


def create_invite(db: Session, name: str, role: str, email: str | None = None) -> tuple[str, int, datetime]:
    token = secrets.token_urlsafe(24)
    now = datetime.now(TZ)
    expires = now + timedelta(days=INVITE_DAYS)
    invite_id = db.execute(
        text(
            "INSERT INTO demo_meta.invites (token_hash, name, role, created_at, expires_at, email) "
            "VALUES (:h, :n, :r, :c, :e, :m) RETURNING id"
        ),
        {"h": _hash(token), "n": name, "r": role, "c": now, "e": expires, "m": email},
    ).scalar()
    db.commit()
    return token, invite_id, expires


def send_invite(
    db: Session, invite_id: int, name: str, role: str, email: str, url: str, expires: datetime
) -> bool:
    """Prawdziwy e-mail z zaproszeniem – jedyna wiadomość, która w demo wychodzi naprawdę (reszta: „Co by wyszło”).

    Wysyłka od razu (nie w tle), żeby administrator wiedział, czy się udało. Bez skonfigurowanej poczty – False."""
    from app import mailer
    from app.emails import Email

    if not mailer.enabled():
        return False
    mail = Email(
        subject="Zaproszenie na szkolenie z aplikacji APT iD",
        title="Zaproszenie na szkolenie",
        greeting=f"Dzień dobry, {name}!",
        paragraphs=[
            "Zapraszamy na szkolenie z obsługi aplikacji APT iD. Ćwiczysz w trybie demo – na danych testowych, "
            "więc nic nie zepsujesz i nie dotkniesz prawdziwych danych.",
            "Aplikacja poprowadzi Cię przez zadania i sama sprawdzi, czy zostały wykonane. Na końcu każdego ćwiczenia "
            "jest krótki sprawdzian.",
        ],
        button=("Rozpocznij szkolenie", url),
        details=[
            ("Rola w ćwiczeniach", ROLE_LABEL.get(role, role)),
            ("Link ważny do", expires.strftime("%d.%m.%Y, %H:%M")),
        ],
        notice="Link jest osobisty – nie przekazuj go innym osobom.",
        preheader="Ćwiczenia w trybie demo – na danych testowych.",
    )
    try:
        getattr(mailer, "real_send_now", mailer.send_now)(email, mail)
    except Exception:  # noqa: BLE001
        return False
    db.execute(text("UPDATE demo_meta.invites SET sent_at = now() WHERE id = :i"), {"i": invite_id})
    db.commit()
    return True


def list_invites(db: Session) -> list[dict]:
    """Uczestnicy: zaproszenie, czy już wszedł, kiedy ostatnio, ile ćwiczeń ukończył."""
    rows = db.execute(
        text(
            "SELECT i.id, i.name, i.role, i.email, i.sent_at, i.created_at, i.expires_at, i.joined_at, i.last_seen_at, "
            "i.expires_at < now() AS expired, "
            "(SELECT count(*) FROM demo_meta.progress p WHERE p.who = 'kurs' || i.id AND p.finished_at IS NOT NULL) AS finished, "
            "(SELECT count(*) FROM demo_meta.progress p WHERE p.who = 'kurs' || i.id) AS started "
            "FROM demo_meta.invites i ORDER BY i.created_at DESC"
        )
    ).mappings()
    iso = lambda v: v.isoformat() if v else None  # noqa: E731
    return [
        {
            "id": r["id"],
            "name": r["name"],
            "role": r["role"],
            "email": r["email"],
            "sent_at": iso(r["sent_at"]),
            "created_at": iso(r["created_at"]),
            "expires_at": iso(r["expires_at"]),
            "joined_at": iso(r["joined_at"]),
            "last_seen_at": iso(r["last_seen_at"]),
            "expired": bool(r["expired"]),
            "started": r["started"],
            "finished": r["finished"],
            "total": sum(1 for v in EXERCISES.values() if v["role"] == r["role"]),
        }
        for r in rows
    ]


def delete_invite(db: Session, invite_id: int) -> None:
    db.execute(text("DELETE FROM demo_meta.invites WHERE id = :i"), {"i": invite_id})
    db.commit()


def trainee_user(db: Session, token: str) -> User | None:
    """Konto uczestnika z ważnego zaproszenia (po nocnym resecie zakładane od nowa – wyniki zostają)."""
    row = (
        db.execute(
            text("SELECT id, name, role FROM demo_meta.invites WHERE token_hash = :h AND expires_at > now()"),
            {"h": _hash(token)},
        )
        .mappings()
        .first()
    )
    if row is None:
        return None
    # pierwsze wejście i ostatnia wizyta – administrator widzi, kto już zaczął
    db.execute(
        text(
            "UPDATE demo_meta.invites SET joined_at = COALESCE(joined_at, now()), last_seen_at = now() WHERE id = :i"
        ),
        {"i": row["id"]},
    )
    db.commit()
    username = f"kurs{row['id']}"
    u = db.scalar(select(User).where(User.username == username))
    role = Role(row["role"])
    if u is None:
        agency = db.scalar(select(Agency).order_by(Agency.id).limit(1))
        u = User(
            username=username,
            full_name=row["name"],
            role=role,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            is_active=True,
            must_change_password=False,
            agency_id=agency.id if role == Role.agency and agency else None,
        )
        db.add(u)
        db.flush()
        if role == Role.manager:
            dep = db.scalar(select(Department).where(Department.name == "Produkcja")) or db.scalar(
                select(Department).limit(1)
            )
            if dep:
                db.add(UserScope(user_id=u.id, department_id=dep.id))
        db.commit()
    return u


# ---------------------------------------------------------------- ćwiczenia


def _who(u: User) -> str:
    return u.username


def _role_of(u: User) -> str:
    return u.role.value if hasattr(u.role, "value") else str(u.role)


def _progress(db: Session, u: User, key: str) -> dict | None:
    r = (
        db.execute(
            text("SELECT * FROM demo_meta.progress WHERE who = :w AND exercise = :e"),
            {"w": _who(u), "e": key},
        )
        .mappings()
        .first()
    )
    return dict(r) if r else None


def _pick_employee(db: Session, u: User, shift: int = 0) -> Employee | None:
    # różne ćwiczenia i różni uczestnicy – różne osoby (tylko aktywne)
    people = db.scalars(
        select(Employee).where(Employee.status == EmployeeStatus.active).order_by(Employee.id)
    ).all()
    return people[(u.id * 7 + shift * 13) % len(people)] if people else None


def _prepare(db: Session, u: User, key: str) -> dict:
    """Osobne dane uczestnika (wspólna piaskownica – każdy ćwiczy na „swojej” osobie)."""
    if key == "przyjecie":
        f = fake_employee(db)
        agency = db.scalar(select(Agency).order_by(Agency.id).limit(1))
        r = EmployeeRequest(
            agency_id=agency.id,
            first_name=f["first_name"],
            last_name=f["last_name"],
            country_id=f["country_id"],
            department_id=f["department_id"],
            position_id=f["position_id"],
            hire_date=_d(3),
            status="pending",
            created_by_name="Agencja (demo)",
        )
        db.add(r)
        db.flush()
        return {"request_id": r.id, "name": f"{r.last_name} {r.first_name}"}
    if key in ("dokumenty", "konto", "odejscie", "legalnosc"):
        e = _pick_employee(db, u, {"dokumenty": 1, "konto": 2, "odejscie": 3, "legalnosc": 4}[key])
        return {"employee_id": e.id, "name": f"{e.last_name} {e.first_name}"} if e else {}
    if key == "odnowienie":
        e = _pick_employee(db, u)
        exam = db.scalar(select(MedicalExam).where(MedicalExam.employee_id == e.id))
        if exam:
            exam.valid_until = _d(-2)
        t = db.scalar(select(Training).where(Training.employee_id == e.id, Training.valid_until.is_not(None)))
        if t:
            t.valid_until = _d(5)
        return {"employee_id": e.id, "name": f"{e.last_name} {e.first_name}"}
    return {}


def _since(
    db: Session, u: User, started: datetime, actions: tuple[str, ...], entity: int | None = None
) -> bool:
    q = select(AuditLog.id).where(
        AuditLog.user_id == u.id, AuditLog.ts >= started, AuditLog.action.in_(actions)
    )
    if entity is not None:
        q = q.where(AuditLog.entity_id == str(entity))
    return db.scalar(q.limit(1)) is not None


def _done(db: Session, u: User, key: str, p: dict) -> list[str]:
    st, ctx, done = p["started_at"], p["ctx"] or {}, []
    if key == "przyjecie":
        r = db.get(EmployeeRequest, ctx.get("request_id"))
        eid = r.employee_id if r and r.status == "approved" else None
        if eid:
            done.append("approve")
            if _since(db, u, st, ("photo_uploaded",), eid):
                done.append("photo")
            if _since(db, u, st, ("card_printed",), eid) or _since(db, u, st, ("cards_printed",)):
                done.append("card")
    elif key == "odnowienie":
        eid = ctx.get("employee_id")
        if _since(db, u, st, ("medical_exam_added",), eid):
            done.append("exam")
        if _since(db, u, st, ("training_created",), eid):
            done.append("training")
    elif key == "komunikat":
        if _since(db, u, st, ("broadcast_sent",)):
            done.append("sent")
        if _since(db, u, st, ("broadcast_reminded",)):
            done.append("remind")
    elif key == "agencja":
        if _since(db, u, st, ("employee_request_created",)):
            done.append("request")
        if _since(db, u, st, ("medical_exam_added",)):
            done.append("exam")
    elif key == "kierownik":
        if _since(db, u, st, ("employee_updated",)):
            done.append("position")
        if _since(db, u, st, ("checklist_item_updated",)):
            done.append("checklist")
    elif key == "dokumenty":
        if _since(db, u, st, ("document_generated",)):
            done.append("generated")
        if _since(db, u, st, ("signature_requested",)):
            done.append("signature")
    elif key == "wiadomosci":
        if _since(db, u, st, ("hr_message_replied", "hr_message_sent")):
            done.append("reply")
        if _since(db, u, st, ("hr_thread_status",)):
            done.append("status")
    elif key == "konto":
        if _since(db, u, st, ("employee_account_invited",)):
            done.append("invite")
        if _since(db, u, st, ("data_link_created",)):
            done.append("datalink")
    elif key == "odejscie":
        if _since(db, u, st, ("employee_terminated",), ctx.get("employee_id")):
            done.append("terminated")
            if _since(db, u, st, ("checklist_item_updated",)):
                done.append("checklist")
    elif key == "legalnosc":
        if _since(db, u, st, ("permit_added",)):
            done.append("permit")
    elif key == "brama":
        if _since(db, u, st, ("card_scanned",)):
            done.append("scan")
    return done


def _view(db: Session, u: User, key: str, p: dict | None, with_changes: bool = False) -> dict:
    ex = EXERCISES[key]
    ctx = (p or {}).get("ctx") or {}
    done = _done(db, u, key, p) if p and not p.get("finished_at") else list((p or {}).get("done") or [])
    out = {
        "key": key,
        "title": ex["title"],
        "role": ex["role"],
        "role_label": ROLE_LABEL[ex["role"]],
        "minutes": ex["minutes"],
        "summary": ex["summary"],
        "started": p is not None,
        "finished": bool(p and p.get("finished_at")),
        "score": (p or {}).get("score"),
        "quiz_total": len(ex["quiz"]),
        "tasks": [
            {
                "key": t["key"],
                "text": t["text"].replace("{name}", ctx.get("name", "")),
                "hint": t["hint"],
                "done": t["key"] in done,
            }
            for t in ex["tasks"]
        ],
        "quiz": [{"q": q["q"], "options": q["options"]} for q in ex["quiz"]],
        "answers": (p or {}).get("answers"),
        "correct": [q["correct"] for q in ex["quiz"]] if p and p.get("finished_at") else None,
    }
    if with_changes and p:
        rows = db.execute(
            select(AuditLog.action, AuditLog.ts, AuditLog.details)
            .where(AuditLog.user_id == u.id, AuditLog.ts >= p["started_at"])
            .order_by(AuditLog.ts.desc())
            .limit(20)
        ).all()
        out["changes"] = [
            {"action": a, "at": ts.isoformat(), "details": d}
            for a, ts, d in rows
            if a not in ("login", "logout", "demo_opened")
        ]
    return out


def available(u: User) -> list[str]:
    role = _role_of(u)
    return [k for k, v in EXERCISES.items() if role == "admin" or v["role"] == role]


def list_for(db: Session, u: User) -> list[dict]:
    return [_view(db, u, k, _progress(db, u, k)) for k in available(u)]


def start(db: Session, u: User, key: str) -> dict:
    ctx = _prepare(db, u, key)
    db.execute(
        text(
            "INSERT INTO demo_meta.progress (who, name, role, exercise, started_at, ctx) "
            "VALUES (:w, :n, :r, :e, :s, CAST(:c AS jsonb)) ON CONFLICT (who, exercise) DO UPDATE SET "
            "started_at = EXCLUDED.started_at, ctx = EXCLUDED.ctx, done = '[]', answers = NULL, score = NULL, "
            "finished_at = NULL"
        ),
        {
            "w": _who(u),
            "n": u.full_name,
            "r": _role_of(u),
            "e": key,
            "s": datetime.now(TZ),
            "c": json.dumps(ctx),
        },
    )
    db.commit()
    return state(db, u, key)


def touch(db: Session, u: User) -> None:
    """Ostatnia aktywność uczestnika (konta z zaproszeń: kurs<id>)."""
    if u.username.startswith("kurs") and u.username[4:].isdigit():
        db.execute(
            text("UPDATE demo_meta.invites SET last_seen_at = now() WHERE id = :i"),
            {"i": int(u.username[4:])},
        )
        db.commit()


def state(db: Session, u: User, key: str) -> dict:
    touch(db, u)
    return _view(db, u, key, _progress(db, u, key), with_changes=True)


def finish(db: Session, u: User, key: str, answers: list[int]) -> dict:
    p = _progress(db, u, key)
    if p is None:
        raise ValueError("Najpierw rozpocznij ćwiczenie.")
    quiz = EXERCISES[key]["quiz"]
    score = sum(1 for i, q in enumerate(quiz) if i < len(answers) and answers[i] == q["correct"])
    db.execute(
        text(
            "UPDATE demo_meta.progress SET done = CAST(:d AS jsonb), answers = CAST(:a AS jsonb), score = :s, "
            "finished_at = :f WHERE who = :w AND exercise = :e"
        ),
        {
            "d": json.dumps(_done(db, u, key, p)),
            "a": json.dumps(answers),
            "s": score,
            "f": datetime.now(TZ),
            "w": _who(u),
            "e": key,
        },
    )
    db.commit()
    return state(db, u, key)


def results(db: Session) -> list[dict]:
    rows = db.execute(
        text(
            "SELECT name, role, exercise, done, score, started_at, finished_at FROM demo_meta.progress ORDER BY started_at DESC"
        )
    ).mappings()
    out = []
    for r in rows:
        ex = EXERCISES.get(r["exercise"])
        if not ex:
            continue
        out.append(
            {
                "name": r["name"],
                "role_label": ROLE_LABEL.get(r["role"], r["role"]),
                "exercise": ex["title"],
                "tasks": f"{len(r['done'] or [])}/{len(ex['tasks'])}" if r["finished_at"] else None,
                "quiz": f"{r['score']}/{len(ex['quiz'])}" if r["score"] is not None else None,
                "started_at": r["started_at"].isoformat(),
                "finished_at": r["finished_at"].isoformat() if r["finished_at"] else None,
            }
        )
    return out
