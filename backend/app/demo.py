# ruff: noqa: E501  (pule imion i nazwisk demo w jednej linii)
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


# Pule imion i nazwisk – razem ponad 2000 różnych par „nazwisko + imię”, więc nawet duża firma (2000 osób)
# nie ma dwóch takich samych osób (unikalność pilnuje fake_employee).
PL_M = "Piotr Marek Tomasz Paweł Adam Jan Michał Krzysztof Andrzej Łukasz Grzegorz Mateusz Rafał Jakub Kamil Dawid Sebastian Bartosz Damian Robert Wojciech Patryk Szymon Karol Mariusz".split()
PL_F = "Anna Ewa Zofia Katarzyna Magdalena Joanna Agnieszka Barbara Małgorzata Monika Aleksandra Natalia Paulina Karolina Marta Justyna Dorota Beata Weronika Julia Alicja Iwona Sylwia Patrycja Emilia".split()
PL_LAST = [
    tuple(x.split("/"))
    for x in (
        "Nowak/Nowak Kowalski/Kowalska Wiśniewski/Wiśniewska Wójcik/Wójcik Kowalczyk/Kowalczyk Kamiński/Kamińska "
        "Lewandowski/Lewandowska Zieliński/Zielińska Szymański/Szymańska Woźniak/Woźniak Dąbrowski/Dąbrowska "
        "Kozłowski/Kozłowska Jankowski/Jankowska Mazur/Mazur Wojciechowski/Wojciechowska Kwiatkowski/Kwiatkowska "
        "Krawczyk/Krawczyk Kaczmarek/Kaczmarek Piotrowski/Piotrowska Grabowski/Grabowska Zając/Zając Pawłowski/Pawłowska "
        "Michalski/Michalska Król/Król Wieczorek/Wieczorek Jabłoński/Jabłońska Wróbel/Wróbel Nowakowski/Nowakowska "
        "Majewski/Majewska Olszewski/Olszewska Stępień/Stępień Malinowski/Malinowska"
    ).split()
]
UA_M = "Andrii Oleksandr Dmytro Mykola Serhii Volodymyr Yurii Bohdan Taras Vasyl Ihor Maksym Roman Vitalii Oleh Artem".split()
UA_F = "Olena Iryna Oksana Natalia Tetiana Svitlana Yuliia Kateryna Mariia Halyna Liudmyla Viktoriia Anastasiia Daryna Khrystyna Sofiia".split()
UA_LAST = [
    (x, x)
    for x in "Kovalenko Melnyk Shevchenko Bondarenko Tkachenko Kravchenko Oliinyk Shevchuk Polishchuk Lysenko Moroz Marchenko Rudenko Savchenko Petrenko Klymenko Pavlenko Boiko Kovalchuk Ivanenko".split()
]
UA_LASTS = {x for x, _ in UA_LAST}
# zgodność ze starszym kodem
FIRST_M, FIRST_F, LAST = PL_M + UA_M, PL_F + UA_F, PL_LAST + UA_LAST


def _taken_names(db: Session) -> set[tuple[str, str]]:
    from app.models import Employee, EmployeeRequest

    names = {(a, b) for a, b in db.execute(select(Employee.last_name, Employee.first_name))}
    names |= {(a, b) for a, b in db.execute(select(EmployeeRequest.last_name, EmployeeRequest.first_name))}
    return names


def _unique_name(db: Session) -> tuple[str, str, bool, bool]:
    """(nazwisko, imię, kobieta, Ukrainiec) – para, której nie ma jeszcze w kartotece ani w zgłoszeniach."""
    taken = _taken_names(db)
    for _ in range(60):
        ua = random.random() < 0.3
        female = random.random() < 0.45
        last = random.choice(UA_LAST if ua else PL_LAST)[1 if female else 0]
        first = random.choice((UA_F if female else UA_M) if ua else (PL_F if female else PL_M))
        if (last, first) not in taken:
            return last, first, female, ua
    # pula się kończy – wybór z tego, co zostało
    free = [
        (ln[1 if f else 0], fn, f, ua)
        for ua, lasts in ((False, PL_LAST), (True, UA_LAST))
        for f in (False, True)
        for ln in lasts
        for fn in ((UA_F if f else UA_M) if ua else (PL_F if f else PL_M))
        if (ln[1 if f else 0], fn) not in taken
    ]
    if not free:
        raise RuntimeError("Wyczerpano pulę imion i nazwisk demo.")
    return random.choice(free)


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
    last, first, female, ukrainian = _unique_name(db)
    born = date(random.randint(1970, 2004), random.randint(1, 12), random.randint(1, 28))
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


def _d(days: int) -> date:
    return _today() + timedelta(days=days)


def enrich(db: Session, admin: User) -> None:
    """Reszta „żywej firmy”: szkolenia i badania (część wygasa), dokumenty pobytowe, zgłoszenia, konta,
    rozmowy i komunikaty – żeby „Dziś” od razu miało sprawy do zrobienia."""
    from app.models import (
        Broadcast,
        BroadcastRecipient,
        Employee,
        EmployeeRequest,
        HrMessage,
        HrThread,
        HrThreadMember,
        MedicalExam,
        Training,
        TrainingType,
        WorkPermit,
    )

    rnd = random.Random(7)
    people = db.scalars(select(Employee).order_by(Employee.id)).all()
    for i, e in enumerate(people):
        if i % 10 < 7:  # część osób bez zdjęcia – w „Dziś” są wtedy braki do pokazania
            set_placeholder_photo(db, e, admin)
    types = db.scalars(select(TrainingType).where(TrainingType.is_active)).all()
    for i, e in enumerate(people):
        for t in rnd.sample(types, k=min(2, len(types))):
            done = _d(-rnd.randint(30, 700))
            valid = done + timedelta(days=30 * t.validity_months) if t.validity_months else None
            if valid and i % 7 == 0:
                valid = _d(rnd.randint(3, 25))  # wygasa wkrótce
            db.add(
                Training(
                    employee_id=e.id,
                    type_id=t.id,
                    completed_on=done,
                    valid_until=valid,
                    created_by_name="Demo",
                )
            )
        exam_valid = _d(-rnd.randint(1, 20)) if i % 9 == 0 else _d(rnd.randint(40, 700))
        db.add(
            MedicalExam(
                employee_id=e.id,
                kind="okresowe",
                exam_date=exam_valid - timedelta(days=365),
                valid_until=exam_valid,
            )
        )
        if e.country and e.country.iso_code == "UA":
            until = _d(-rnd.randint(1, 15)) if i % 4 == 0 else _d(rnd.randint(10, 400))
            db.add(
                WorkPermit(
                    employee_id=e.id,
                    kind="karta_pobytu",
                    valid_from=until - timedelta(days=730),
                    valid_until=until,
                )
            )
    from app import lifecycle

    # wdrożenie u kilku ostatnich osób – terminy od dawnej daty, więc część zadań jest po terminie
    for e in people[-6:]:
        lifecycle.create_checklist(db, e, "onboarding", _d(-rnd.randint(0, 10)))
    agencies = db.scalars(select(Agency)).all()
    for k in range(4):
        f = fake_employee(db)
        db.add(
            EmployeeRequest(
                agency_id=agencies[k % len(agencies)].id,
                first_name=f["first_name"],
                last_name=f["last_name"],
                country_id=f["country_id"],
                department_id=f["department_id"],
                position_id=f["position_id"],
                hire_date=_d(rnd.randint(3, 20)),
                status="pending",
                created_by_name="Agencja (demo)",
            )
        )
    db.flush()
    # konta pracowników (logowanie kluczem – w demo nikt się nie loguje, potrzebne do rozmów i komunikatów)
    accounts: list[tuple[Employee, User]] = []
    for e in people[:8]:
        u = User(
            username=f"prac{e.id}",
            full_name=f"{e.first_name} {e.last_name}",
            role=Role.employee,
            employee_id=e.id,
            password_hash=hash_password(secrets.token_urlsafe(24)),
            is_active=True,
            must_change_password=False,
        )
        db.add(u)
        accounts.append((e, u))
    db.flush()
    now = datetime.now(TZ)
    questions = [
        ("Zmiana grafiku", "Czy mogę zamienić się zmianą w czwartek z kolegą?"),
        ("Odzież robocza", "Kiedy mogę odebrać nowe buty robocze?"),
        ("Urlop", "Chciałabym wziąć wolne 23 grudnia, czy to możliwe?"),
        ("Dane osobowe", "Zmieniłem numer telefonu, gdzie to zgłosić?"),
    ]
    for n, (e, u) in enumerate(accounts[:4]):
        subj, body = questions[n]
        at = now - timedelta(hours=rnd.randint(2, 60))
        t = HrThread(
            employee_id=e.id,
            subject=subj,
            status="new" if n % 2 == 0 else "in_progress",
            created_at=at,
            updated_at=at,
        )
        db.add(t)
        db.flush()
        db.add(HrMessage(thread_id=t.id, from_staff=False, author_id=u.id, body=body, created_at=at))
        if n % 2:
            db.add(
                HrMessage(
                    thread_id=t.id,
                    from_staff=True,
                    author_id=admin.id,
                    body="Dzień dobry, sprawdzę i dam znać.",
                    created_at=at + timedelta(hours=1),
                )
            )
            t.staff_seen_at = at + timedelta(hours=1)
    g = HrThread(
        subject="Grafik na grudzień",
        is_group=True,
        group_name="Brygada A",
        status="in_progress",
        created_at=now - timedelta(days=1),
        updated_at=now - timedelta(hours=3),
    )
    db.add(g)
    db.flush()
    for e, _u in accounts[4:8]:
        db.add(
            HrThreadMember(
                thread_id=g.id, employee_id=e.id, seen_at=now - timedelta(hours=2) if e.id % 2 else None
            )
        )
    db.add(
        HrMessage(
            thread_id=g.id,
            from_staff=True,
            author_id=admin.id,
            body="Grafik na grudzień wisi w szatni.",
            created_at=now - timedelta(days=1),
        )
    )
    db.add(
        HrMessage(
            thread_id=g.id,
            from_staff=False,
            author_id=accounts[4][1].id,
            body="Dziękuję, widziałem.",
            created_at=now - timedelta(hours=3),
        )
    )
    b = Broadcast(
        subject="Szkolenie BHP w przyszłym tygodniu",
        body="We wtorek o 8:00 w sali szkoleniowej.",
        kind="info",
        list_name="Wszyscy z kontem",
        created_by_name=admin.full_name,
        created_at=now - timedelta(days=2),
    )
    db.add(b)
    db.flush()
    for k, (e, _u) in enumerate(accounts):
        db.add(
            BroadcastRecipient(
                broadcast_id=b.id, employee_id=e.id, read_at=now - timedelta(days=1) if k % 3 else None
            )
        )
    db.commit()


def seed(db: Session, size: int = 40) -> None:
    _ensure_dictionaries(db)
    admin = ensure_admin(db)
    db.commit()
    from app.models import Employee

    if not db.scalar(select(Employee.id).limit(1)):
        add_employees(db, size, admin)
        db.commit()
        enrich(db, admin)


def reset(db: Session, size: int = 40) -> None:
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
    seed(db, size)


def start(session_factory) -> None:  # noqa: ANN001
    """Start kontenera demo: znacznik, dane startowe i nocny reset (w procesie – bez crona na serwerze)."""
    install_outbox()
    with session_factory() as db:
        ensure_marker(db)
        from app import demo_training

        demo_training.ensure_schema(db)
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


# ---------------------------------------------------------- „Co by wyszło” (e-maile, SMS, powiadomienia)

OUTBOX: list[dict] = []
OUTBOX_MAX = 200


def _record(kind: str, to: str, subject: str, body: str) -> None:
    OUTBOX.insert(
        0, {"kind": kind, "to": to, "subject": subject, "body": body, "at": datetime.now(TZ).isoformat()}
    )
    del OUTBOX[OUTBOX_MAX:]


class _Sink(list):
    """Podstawiana w mailer/sms/push zamiast wysyłki – zapisuje, co by wyszło."""

    def __init__(self, kind: str) -> None:
        super().__init__()
        self.kind = kind

    def append(self, item) -> None:  # noqa: ANN001
        if self.kind == "email":
            to, subject, text_ = item
            _record("email", to, subject, text_)
        elif self.kind == "sms":
            to, text_ = item
            _record("sms", to, "", text_)


def install_outbox() -> None:
    from app import mailer, push, sms

    mailer.outbox = _Sink("email")
    # wysyłka bezpośrednia (np. dokument e-mailem) też do „Co by wyszło”; prawdziwą drogą – tylko zaproszenia
    if not hasattr(mailer, "real_send_now"):
        mailer.real_send_now = mailer.send_now  # type: ignore[attr-defined]

    def send_now(to: str, mail) -> None:  # noqa: ANN001
        _record("email", to, mail.subject, mail.text())

    mailer.send_now = send_now
    sms.outbox = _Sink("sms")
    real_notify = push.notify_users

    def notify_users(db: Session, user_ids: list[int], title: str, body: str, url: str = "/") -> int:
        for u in db.scalars(select(User).where(User.id.in_(user_ids))):
            _record("push", u.full_name, title, body)
        return len(user_ids)

    push.notify_users = notify_users
    push._demo_real_notify = real_notify  # type: ignore[attr-defined]


# ---------------------------------------------------------------- symulowane odpowiedzi pracowników

REPLIES = [
    "Dziękuję, przyjąłem.",
    "Dobrze, będę.",
    "Czy można to przesunąć na przyszły tydzień?",
    "Rozumiem, dziękuję za informację.",
    "Ok 👍",
    "Mam jeszcze pytanie – czy trzeba coś przynieść?",
]


def echo_later(session_factory, delay: float = 5.0) -> None:  # noqa: ANN001
    """Po wysłaniu przez kadry: „pracownik” odpisuje w rozmowie i część osób czyta komunikat."""

    def run() -> None:
        time.sleep(delay)
        try:
            with session_factory() as db:
                if is_sandbox(db):
                    _echo(db)
        except Exception:  # noqa: BLE001
            log.exception("Tryb demo: symulowana odpowiedź nie powiodła się")

    threading.Thread(target=run, daemon=True, name="demo-echo").start()


def _echo(db: Session) -> None:
    from app.models import BroadcastRecipient, HrMessage, HrThread, HrThreadMember

    now = datetime.now(TZ)
    since = now - timedelta(minutes=2)
    for t in db.scalars(select(HrThread).where(HrThread.updated_at >= since)):
        last = max(t.messages, key=lambda m: m.created_at, default=None)
        if last is None or not last.from_staff or last.kind != "message":
            continue
        if t.is_group:
            ids = [
                m.employee_id
                for m in db.scalars(select(HrThreadMember).where(HrThreadMember.thread_id == t.id))
            ]
        else:
            ids = [t.employee_id] if t.employee_id else []
        users = db.scalars(select(User).where(User.employee_id.in_(ids), User.is_active)).all()
        if not users:
            continue
        u = random.choice(users)
        db.add(
            HrMessage(
                thread_id=t.id, from_staff=False, author_id=u.id, body=random.choice(REPLIES), created_at=now
            )
        )
        t.updated_at = now
        if t.is_group:
            for m in db.scalars(select(HrThreadMember).where(HrThreadMember.thread_id == t.id)):
                if random.random() < 0.7:
                    m.seen_at = now
        else:
            t.employee_seen_at = now
    for r in db.scalars(select(BroadcastRecipient).where(BroadcastRecipient.read_at.is_(None))):
        if r.broadcast and r.broadcast.created_at >= since and random.random() < 0.7:
            r.read_at = now
    db.commit()


# ---------------------------------------------------------------- zapisany stan („migawka”)

SNAP = "demo_snapshot"


def snapshot_info(db: Session) -> str | None:
    if not db.scalar(text("SELECT to_regclass('demo_snapshot._meta') IS NOT NULL")):
        return None
    return db.scalar(text("SELECT at FROM demo_snapshot._meta"))


def _public_tables(db: Session) -> list[str]:
    return [
        r[0]
        for r in db.execute(text("SELECT tablename FROM pg_tables WHERE schemaname = 'public'"))
        if r[0] not in UNTOUCHED
    ]


def save_snapshot(db: Session) -> None:
    if not is_sandbox(db):
        raise RuntimeError("Tylko w bazie trybu demo.")
    db.execute(text(f"DROP SCHEMA IF EXISTS {SNAP} CASCADE"))
    db.execute(text(f"CREATE SCHEMA {SNAP}"))
    for t in _public_tables(db):
        db.execute(text(f"CREATE TABLE {SNAP}.{t} AS SELECT * FROM public.{t}"))
    db.execute(text(f"CREATE TABLE {SNAP}._meta (at text)"))
    db.execute(text(f"INSERT INTO {SNAP}._meta VALUES (:at)"), {"at": datetime.now(TZ).isoformat()})
    db.commit()
    data = Path(get_settings().data_dir)
    snap = data.parent / (data.name + "-snapshot")
    shutil.rmtree(snap, ignore_errors=True)
    if data.exists():
        shutil.copytree(data, snap, ignore=shutil.ignore_patterns("demo-keys.json"))


def restore_snapshot(db: Session) -> None:
    if not is_sandbox(db) or snapshot_info(db) is None:
        raise RuntimeError("Brak zapisanego stanu demo.")
    tables = _public_tables(db)
    # bez sprawdzania kluczy obcych na czas wgrywania (kolejność tabel bez znaczenia); użytkownik bazy demo
    # jest jej właścicielem (superużytkownik w kontenerze postgres)
    db.execute(text("SET LOCAL session_replication_role = replica"))
    db.execute(text(f"TRUNCATE {', '.join(tables)}"))
    for t in tables:
        if db.scalar(text("SELECT to_regclass(:n) IS NOT NULL"), {"n": f"{SNAP}.{t}"}):
            db.execute(text(f"INSERT INTO public.{t} SELECT * FROM {SNAP}.{t}"))
    # liczniki identyfikatorów za największym przywróconym id
    for t, col in db.execute(
        text(
            "SELECT table_name, column_name FROM information_schema.columns WHERE table_schema = 'public' "
            "AND (column_default LIKE 'nextval%' OR is_identity = 'YES')"
        )
    ).all():
        if t in tables:
            db.execute(
                text(
                    f"SELECT setval(pg_get_serial_sequence('public.{t}', '{col}'), "
                    f"COALESCE((SELECT max({col}) FROM public.{t}), 0) + 1, false)"
                )
            )
    db.commit()
    data = Path(get_settings().data_dir)
    snap = data.parent / (data.name + "-snapshot")
    if snap.exists():
        for p in data.iterdir():
            if p.name != "demo-keys.json":
                shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
        shutil.copytree(snap, data, dirs_exist_ok=True)


# ---------------------------------------------------------------- scenariusze pokazów

# Pokazy: najmocniejsze strony aplikacji. Krok = „co kliknąć – co powiedzieć”; kolejność = pełny pokaz.
SCENARIOS: dict[str, dict] = {
    "poranek": {
        "title": "Poranek kadr: wszystko w jednym miejscu",
        "summary": "Jedna lista spraw zamiast arkuszy, maili i karteczek",
        "steps": [
            "Dziś – wszystko, co wymaga działania: odpowiedzi, decyzje, terminy i braki, z licznikami.",
            "Przełącz „Po osobach” – wszystkie sprawy jednej osoby razem, nic nie umyka.",
            "Odpowiedz na wiadomość prosto z listy, potem odhacz zadanie wdrożenia – licznik spada od razu.",
        ],
        "link": "/",
    },
    "nowa-osoba": {
        "title": "Nowa osoba w 3 minuty – od zgłoszenia do karty",
        "summary": "Agencja zgłasza, kadry przyjmują – numer, checklista i karta same",
        "steps": [
            "Zgłoszenia → Sprawdź → Przyjmij – numer ewidencyjny nadaje się sam, dane nie są przepisywane.",
            "Na karcie osoby dodaj zdjęcie – sama prostuje głowę, kadruje i wyrównuje tło jak do dowodu.",
            "Wydrukuj kartę z kodem QR – checklista wdrożenia odhacza zdjęcie i kartę sama.",
        ],
        "link": "/zgloszenia",
    },
    "skaner": {
        "title": "Kontrola na bramie: skan karty",
        "summary": "Telefon jako czytnik – w sekundę: kto to i czy jest aktywnym pracownikiem",
        "steps": [
            "Skaner kart → wpisz numer {number} (albo zeskanuj wydrukowaną kartę telefonem).",
            "Od razu: zielone „Aktywny pracownik”, zdjęcie, agencja, wydział i stanowisko.",
            "„Ostatnio sprawdzone” z godziną – zwolniony świeci na czerwono; z listy prosto do kartoteki.",
        ],
        "link": "/skaner",
    },
    "komunikat": {
        "title": "Komunikat do zmiany – z potwierdzeniem przeczytania",
        "summary": "Bez zebrań i podpisów na kartce – widać, kto przeczytał",
        "steps": [
            "Komunikaty → Nowy komunikat do wydziału Produkcja, z prośbą o potwierdzenie.",
            "Po kilku sekundach rośnie „Przeczytało X z Y” – pracownicy czytają w aplikacji, w swoim języku.",
            "„Przypomnij” tym, którzy jeszcze nie przeczytali – jednym kliknięciem.",
        ],
        "link": "/komunikaty",
    },
    "rozmowa": {
        "title": "Pracownik pisze z telefonu – kadry odpowiadają w minutę",
        "summary": "Rozmowy z historią, zdjęciami i dyktowaniem zamiast telefonów",
        "steps": [
            "Wiadomości → odpowiedz na pytanie o grafik (mikrofon – podyktuj zamiast pisać).",
            "Po chwili pracownik odpisuje – a obok widać jego braki i dokumenty, bez szukania w kartotece.",
            "Rozmowa grupowa „Brygada A”: jedna wiadomość do kilku osób, kto przeczytał.",
        ],
        "link": "/wiadomosci",
    },
    "kontrola": {
        "title": "Gotowi na kontrolę i audyt klienta",
        "summary": "Terminy badań, szkoleń i kart pobytu pod kontrolą, raport w 10 sekund",
        "steps": [
            "Dziś → „Odnów”: badania, szkolenia i karty pobytu, które wygasają – zanim staną się problemem.",
            "Raporty → szkolenia: stan i terminy → eksport do Excela – gotowe dla klienta albo inspektora.",
            "Dziennik zdarzeń – kto, co i kiedy zmienił; PESEL szyfrowany, dostęp według ról.",
        ],
        "link": "/raporty",
    },
    "agencja": {
        "title": "Agencja pracy we własnym portalu",
        "summary": "Agencja widzi tylko swoich ludzi i sama zgłasza nowe osoby",
        "steps": [
            "Menu konta → Symuluj uprawnienia → Agencja → Work Service.",
            "Pracownicy – tylko ludzie tej agencji; zgłoś nową osobę (z przykładowymi danymi).",
            "Zakończ symulację – zgłoszenie już czeka w „Dziś” u kadr.",
        ],
        "link": "/",
    },
}


def prepare_scenario(db: Session, key: str) -> dict:
    from app.models import Employee, EmployeeRequest, MedicalExam, Training
    from app.routers.employees import format_number

    sc = dict(SCENARIOS[key])
    if key == "nowa-osoba":
        f = fake_employee(db)
        agency = db.scalar(select(Agency).limit(1))
        db.add(
            EmployeeRequest(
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
        )
    elif key == "skaner":
        e = db.scalar(select(Employee).order_by(Employee.id).limit(1))
        sc["steps"] = [st.replace("{number}", format_number(e.number)) for st in sc["steps"]]
    elif key == "kontrola":
        for m in db.scalars(select(MedicalExam).order_by(MedicalExam.id.desc()).limit(3)):
            m.valid_until = _d(random.randint(2, 7))
        for t in db.scalars(select(Training).where(Training.valid_until.is_not(None)).limit(3)):
            t.valid_until = _d(random.randint(2, 7))
    db.commit()
    return {"key": key, **sc}


# ---------------------------------------------------------------- przykładowe zdjęcia (generowane na serwerze)

BACKGROUNDS = [(232, 236, 241), (238, 234, 228), (229, 238, 233), (240, 233, 236), (234, 234, 240)]
CLOTHES = [(62, 84, 120), (92, 70, 54), (70, 96, 82), (110, 60, 66), (64, 64, 72), (130, 110, 80)]
SKIN = [(224, 188, 160), (205, 160, 128), (238, 206, 180), (180, 136, 104)]
HAIR = [(46, 34, 28), (90, 64, 44), (150, 116, 74), (30, 30, 34), (190, 160, 110)]


def placeholder_photo(seed: int, female: bool) -> bytes:
    """Sylwetka na jasnym tle, jak zdjęcie do dowodu – bez prawdziwej twarzy, niczyje.

    Losowe (z ziarna) tło, ubranie, kolor skóry i włosów, żeby karty i listy w demo nie wyglądały jednakowo."""
    import io

    from PIL import Image, ImageDraw, ImageFilter

    r = random.Random(seed)
    w, h = 600, 800
    img = Image.new("RGB", (w, h), r.choice(BACKGROUNDS))
    d = ImageDraw.Draw(img)
    skin, hair, cloth = r.choice(SKIN), r.choice(HAIR), r.choice(CLOTHES)
    cx = w // 2 + r.randint(-12, 12)
    # ramiona i tułów
    d.rounded_rectangle((cx - 250, 600, cx + 250, 900), radius=140, fill=cloth)
    d.polygon([(cx - 55, 600), (cx + 55, 600), (cx, 680)], fill=skin)  # dekolt
    d.rectangle((cx - 48, 470, cx + 48, 610), fill=skin)  # szyja
    # włosy z tyłu (dłuższe u kobiet)
    if female:
        d.rounded_rectangle((cx - 150, 190, cx + 150, 560 + r.randint(0, 60)), radius=120, fill=hair)
    # głowa
    d.ellipse((cx - 120, 200, cx + 120, 500), fill=skin)
    # włosy z przodu
    d.chord((cx - 128, 176, cx + 128, 380), 180, 360, fill=hair)
    if not female and r.random() < 0.4:
        d.chord((cx - 120, 186, cx + 120, 330), 180, 360, fill=hair)
    # oczy i usta – tylko zarys, bez rysów prawdziwej osoby
    eye = (60, 48, 40)
    d.ellipse((cx - 62, 330, cx - 40, 346), fill=eye)
    d.ellipse((cx + 40, 330, cx + 62, 346), fill=eye)
    d.arc((cx - 40, 400, cx + 40, 440), 20, 160, fill=(150, 90, 80), width=5)
    img = img.filter(ImageFilter.GaussianBlur(1.2))
    buf = io.BytesIO()
    img.save(buf, "JPEG", quality=90)
    return buf.getvalue()


def set_placeholder_photo(db: Session, e, actor: User | None, request=None) -> None:  # noqa: ANN001
    """Zapis jak zwykłe zdjęcie (przetworzenie, plik, wpis w dzienniku „Dodanie zdjęcia”)."""
    from app import photos
    from app.audit import audit
    from app.models import Photo

    female = getattr(e.sex, "value", e.sex) == "K"
    processed = photos.process(placeholder_photo(e.id * 7919 + random.randint(0, 999), female))
    name = photos.save(e.id, processed)
    old = e.photo.file_name if e.photo else None
    if e.photo is not None:
        db.delete(e.photo)
        db.flush()
    e.photo = Photo(
        employee_id=e.id,
        file_name=name,
        content_type="image/jpeg",
        size=len(processed.data),
        width=processed.width,
        height=processed.height,
    )
    audit(
        db,
        request,
        "photo_uploaded",
        user=actor,
        entity_type="employee",
        entity_id=e.id,
        details={"demo": True},
    )
    db.commit()
    if old:
        photos.delete(old)
