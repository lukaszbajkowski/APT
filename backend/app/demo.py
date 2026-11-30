"""Tryb demo: piaskownica z własną bazą (kontener api-demo, APT_DEMO=true).

Bezpieczniki: generator i reset działają tylko przy APT_DEMO=true ORAZ gdy baza ma znacznik `demo_marker`,
który zakłada wyłącznie kontener demo przy starcie. Prawdziwa baza go nie ma, więc przypadkowe
APT_DEMO=true na produkcji nie wyczyści danych. Kontener demo nie ma też sieci do prawdziwej bazy.
"""

from __future__ import annotations

import logging
import random
import secrets
import shutil
import threading
import time
from datetime import date, datetime, timedelta
from pathlib import Path
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Agency, Country, Department, Position, Role, User
from app.security import hash_password

log = logging.getLogger("uvicorn.error")

# dane z migracji – reset przywraca je po czyszczeniu (najpierw tabele, do których inne się odwołują)
KEEP = ["countries", "training_types", "checklist_template_items"]
UNTOUCHED = {"alembic_version", "demo_marker"}

DEMO_ADMIN = "admin"
TZ = ZoneInfo("Europe/Warsaw")  # godzina resetu po polsku (kontener działa w UTC)


def _today() -> date:
    return datetime.now(TZ).date()


FIRST_M = [
    "Piotr",
    "Marek",
    "Tomasz",
    "Paweł",
    "Adam",
    "Jan",
    "Michał",
    "Andrii",
    "Oleksandr",
    "Dmytro",
    "Mykola",
]
FIRST_F = ["Anna", "Ewa", "Zofia", "Katarzyna", "Magdalena", "Olena", "Iryna", "Natalia", "Oksana", "Joanna"]
LAST = [
    ("Nowak", "Nowak"),
    ("Kowalski", "Kowalska"),
    ("Wiśniewski", "Wiśniewska"),
    ("Wójcik", "Wójcik"),
    ("Kamiński", "Kamińska"),
    ("Lewandowski", "Lewandowska"),
    ("Zieliński", "Zielińska"),
    ("Szymański", "Szymańska"),
    ("Kovalenko", "Kovalenko"),
    ("Melnyk", "Melnyk"),
    ("Shevchenko", "Shevchenko"),
    ("Bondarenko", "Bondarenko"),
]
AGENCIES = ["Work Service", "Grafton", "Adecco"]
DEPARTMENTS = {
    "Produkcja": ["Operator maszyn", "Brygadzista", "Pracownik produkcji"],
    "Magazyn": ["Magazynier", "Operator wózka widłowego"],
    "Logistyka": ["Kierowca", "Planista"],
}


# ---------------------------------------------------------------- bezpieczniki


def is_sandbox(db: Session) -> bool:
    """Prawda tylko w bazie piaskownicy: APT_DEMO=true i znacznik założony przez kontener demo."""
    if not get_settings().demo:
        return False
    return bool(db.scalar(text("SELECT to_regclass('demo_marker') IS NOT NULL")))


def ensure_marker(db: Session) -> None:
    """Przy starcie kontenera demo: znacznik bazy piaskownicy (jedyne miejsce, gdzie powstaje)."""
    db.execute(text("CREATE TABLE IF NOT EXISTS demo_marker (id int PRIMARY KEY, last_reset date)"))
    # data startu jako „ostatni reset” – pierwszy start po godzinie resetu nie czyści świeżych danych
    db.execute(
        text("INSERT INTO demo_marker (id, last_reset) VALUES (1, :d) ON CONFLICT DO NOTHING"),
        {"d": _today()},
    )
    db.commit()


# ---------------------------------------------------------------- generator


def pesel_for(born: date, female: bool) -> str:
    y = born.year
    month = born.month + (20 if 2000 <= y < 2100 else 0)
    serial = random.randint(0, 999)
    sex_digit = random.choice([0, 2, 4, 6, 8] if female else [1, 3, 5, 7, 9])
    s = f"{y % 100:02d}{month:02d}{born.day:02d}{serial:03d}{sex_digit}"
    w = [1, 3, 7, 9, 1, 3, 7, 9, 1, 3]
    check = (10 - sum(int(c) * k for c, k in zip(s, w, strict=True)) % 10) % 10
    return s + str(check)


def fake_employee(db: Session) -> dict:
    """Losowa, poprawna osoba do formularza „Nowy pracownik” (słowniki z bazy, PESEL z sumą kontrolną)."""
    female = random.random() < 0.45
    last = random.choice(LAST)[1 if female else 0]
    first = random.choice(FIRST_F if female else FIRST_M)
    born = date(random.randint(1970, 2004), random.randint(1, 12), random.randint(1, 28))
    ukrainian = last in {"Kovalenko", "Melnyk", "Shevchenko", "Bondarenko"}
    country = db.scalar(select(Country).where(Country.iso_code == ("UA" if ukrainian else "PL")))
    agency = random.choice(db.scalars(select(Agency).where(Agency.is_active)).all() or [None])
    dep = random.choice(db.scalars(select(Department).where(Department.is_active)).all() or [None])
    positions = (
        db.scalars(
            select(Position).where(Position.is_active, Position.department_id == (dep.id if dep else None))
        ).all()
        or db.scalars(select(Position).where(Position.is_active)).all()
    )
    pos = random.choice(positions) if positions else None
    hired = date.today() - timedelta(days=random.randint(10, 900))
    return {
        "first_name": first,
        "last_name": last,
        "sex": "K" if female else "M",
        "birth_date": born.isoformat(),
        # PESEL tylko dla Polaków – cudzoziemcy często go nie mają
        "pesel": None if ukrainian else pesel_for(born, female),
        "country_id": country.id if country else None,
        "agency_id": agency.id if agency else None,
        "department_id": dep.id if dep else None,
        "position_id": pos.id if pos else None,
        "hire_date": hired.isoformat(),
    }


# ---------------------------------------------------------------- dane startowe i reset


def _ensure_dictionaries(db: Session) -> None:
    if not db.scalar(select(Agency.id).limit(1)):
        db.add_all(Agency(name=n) for n in AGENCIES)
    if not db.scalar(select(Department.id).limit(1)):
        for dname, positions in DEPARTMENTS.items():
            d = Department(name=dname)
            db.add(d)
            db.flush()
            db.add_all(Position(name=p, department_id=d.id) for p in positions)
    db.flush()


def ensure_admin(db: Session) -> User:
    """Administrator piaskownicy: hasło losowe, nikomu nieznane – wejście tylko przepustką z aplikacji."""
    u = db.scalar(select(User).where(User.username == DEMO_ADMIN))
    if u is None:
        u = User(
            username=DEMO_ADMIN,
            full_name="Administrator demo",
            role=Role.admin,
            password_hash=hash_password(secrets.token_urlsafe(32)),
            is_active=True,
            must_change_password=False,
        )
        db.add(u)
        db.flush()
    return u


def add_employees(db: Session, n: int, actor: User) -> int:
    """Hurtowo: n losowych osób przez ten sam zapis co formularz (numery, szyfrowanie PESEL, dziennik)."""
    from fastapi import HTTPException

    from app.deps import AuthContext
    from app.routers.employees import EmployeeIn, create_employee

    added = 0
    for _ in range(n * 3):  # zapas na przypadkowe duplikaty PESEL
        if added >= n:
            break
        try:
            ctx = AuthContext(user=actor, session=None)  # type: ignore[arg-type]
            create_employee(EmployeeIn(**fake_employee(db)), ctx, None, db)  # type: ignore[arg-type]
            added += 1
        except HTTPException:
            db.rollback()
    return added


def seed(db: Session) -> None:
    _ensure_dictionaries(db)
    admin = ensure_admin(db)
    db.commit()
    from app.models import Employee

    if not db.scalar(select(Employee.id).limit(1)):
        add_employees(db, 40, admin)
        db.commit()


def reset(db: Session) -> None:
    """Czyści dane piaskownicy (także pliki) i wypełnia od nowa. Tylko w bazie ze znacznikiem demo."""
    if not is_sandbox(db):
        raise RuntimeError("Reset dozwolony tylko w bazie trybu demo.")
    # TRUNCATE … CASCADE czyści też tabele z kluczem obcym do czyszczonych (np. training_types → templates),
    # więc dane z migracji: kopia → czyszczenie → przywrócenie (odwołania do usuniętych danych – NULL)
    for t in KEEP:
        db.execute(text(f"CREATE TEMP TABLE _keep_{t} ON COMMIT DROP AS SELECT * FROM {t}"))
        fks = db.execute(
            text(
                "SELECT a.attname, c.confrelid::regclass::text FROM pg_constraint c "
                "JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = ANY(c.conkey) "
                "WHERE c.contype = 'f' AND c.conrelid = CAST(:t AS regclass)"
            ),
            {"t": t},
        ).all()
        for col, parent in fks:
            if parent not in KEEP:
                db.execute(text(f"UPDATE _keep_{t} SET {col} = NULL"))
    tables = [
        r[0]
        for r in db.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))
        if r[0] not in UNTOUCHED
    ]
    db.execute(text(f"TRUNCATE {', '.join(tables)} CASCADE"))
    for t in KEEP:
        db.execute(text(f"INSERT INTO {t} SELECT * FROM _keep_{t}"))
    db.execute(text("UPDATE demo_marker SET last_reset = :d"), {"d": _today()})
    db.commit()
    db.expunge_all()  # obiekty sprzed czyszczenia (np. admin z tej sesji) już nie istnieją
    data = Path(get_settings().data_dir)
    for p in data.iterdir() if data.exists() else []:
        if p.name == "demo-keys.json":
            continue
        shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
    seed(db)


def start(session_factory) -> None:  # noqa: ANN001
    """Start kontenera demo: znacznik, dane startowe i nocny reset (w procesie – bez crona na serwerze)."""
    with session_factory() as db:
        ensure_marker(db)
        seed(db)

    def loop() -> None:
        hour = get_settings().demo_reset_hour
        while True:
            time.sleep(300)
            try:
                now = datetime.now(TZ)
                with session_factory() as db:
                    last = db.scalar(text("SELECT last_reset FROM demo_marker WHERE id = 1"))
                    if now.hour >= hour and last != now.date():
                        reset(db)
                        log.info("Tryb demo: nocny reset danych.")
            except Exception:  # noqa: BLE001
                log.exception("Tryb demo: reset nie powiódł się")

    threading.Thread(target=loop, daemon=True, name="demo-reset").start()


# ---------------------------------------------------------------- przepustka admina (prawdziwa aplikacja)

_PASSES: dict[str, tuple[float, str]] = {}
PASS_TTL = 60


def mint_pass(full_name: str) -> str:
    now = time.monotonic()
    for k in [k for k, (exp, _) in _PASSES.items() if exp < now]:
        _PASSES.pop(k, None)
    token = secrets.token_urlsafe(32)
    _PASSES[token] = (now + PASS_TTL, full_name)
    return token


def redeem_pass(token: str) -> str | None:
    """Jednorazowa: druga próba i przeterminowana – None."""
    item = _PASSES.pop(token, None)
    if item is None or item[0] < time.monotonic():
        return None
    return item[1]
