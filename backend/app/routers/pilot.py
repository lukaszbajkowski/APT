"""Ekran „Pilot” (administrator): mierniki z planu pilotu (docs/08-pilot.md) dla jednej agencji i wydziału.

Wybór agencji, wydziału i daty startu jest w ustawieniach konta administratora (prefs.pilot);
przy pierwszym wyliczeniu zapamiętuje się też liczbę osób z brakami na starcie (do porównania)."""

from __future__ import annotations

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

from fastapi import APIRouter
from pydantic import BaseModel
from sqlalchemy import select

from app.deps import AdminAuth, DbSession, utcnow
from app.models import (
    AppError,
    AuditLog,
    Broadcast,
    BroadcastRecipient,
    Employee,
    EmployeeStatus,
    HrMessage,
    HrThread,
    User,
    VoiceCall,
)

router = APIRouter(prefix="/api/pilot", tags=["pilot"])
TZ = ZoneInfo("Europe/Warsaw")
DAYS = 21


class Metric(BaseModel):
    key: str
    name: str
    source: str
    url: str
    state: str
    value: str
    goal: str
    grade: str  # ok | warn | bad | none


class Week(BaseModel):
    label: str
    text: str


class PilotOut(BaseModel):
    configured: bool
    day: int | None = None
    days: int = DAYS
    people: int = 0
    metrics: list[Metric] = []
    weeks: list[Week] = []


def _pct(a: int, b: int) -> int | None:
    return round(100 * a / b) if b else None


def _grade(p: int | None, goal: int) -> str:
    if p is None:
        return "none"
    return "ok" if p >= goal else "warn"


@router.get("", response_model=PilotOut)
def pilot(ctx: AdminAuth, db: DbSession) -> PilotOut:
    from app.routers.employees import attention_reasons

    cfg = (ctx.user.prefs or {}).get("pilot") or {}
    if not cfg.get("agency_id") or not cfg.get("start"):
        return PilotOut(configured=False)
    start = date.fromisoformat(cfg["start"])
    start_dt = datetime.combine(start, time.min, TZ)
    now = utcnow()
    today = now.astimezone(TZ).date()
    q = select(Employee).where(
        Employee.agency_id == cfg["agency_id"], Employee.status == EmployeeStatus.active
    )
    if cfg.get("department_id"):
        q = q.where(Employee.department_id == cfg["department_id"])
    people = list(db.scalars(q))
    ids = [e.id for e in people]
    n = len(ids)
    sid = [str(i) for i in ids]
    filt = f"?agencja={cfg['agency_id']}" + (
        f"&wydzial={cfg['department_id']}" if cfg.get("department_id") else ""
    )
    out: list[Metric] = []

    # karta w aplikacji: osoby, których kod z telefonu zeskanowano choć raz od startu pilotu
    scan_rows = db.execute(
        select(AuditLog.entity_id, AuditLog.ts, AuditLog.details).where(
            AuditLog.action == "card_scanned",
            AuditLog.entity_type == "employee",
            AuditLog.entity_id.in_(sid or ["-"]),
            AuditLog.ts >= datetime.combine(start, time.min, TZ),
        )
    ).all()
    first_print: dict[str, datetime] = {}
    for eid, ts, details in scan_rows:
        if (details or {}).get("source") != "app":
            continue
        if eid not in first_print or ts < first_print[eid]:
            first_print[eid] = ts
    p = _pct(len(first_print), n)
    out.append(
        Metric(
            key="cards",
            name="Karta w aplikacji użyta",
            source="Skaner kart → kod z telefonu",
            url="/skaner",
            state=f"{len(first_print)} z {n} osób",
            value=f"{p}%" if p is not None else "–",
            goal="≥ 60%",
            grade=_grade(p, 60),
        )
    )

    # konta pracowników (zalogowane choć raz)
    accs = list(db.scalars(select(User).where(User.employee_id.in_(ids or [-1]))))
    active = [u for u in accs if u.last_login_at]
    p = _pct(len(active), n)
    out.append(
        Metric(
            key="accounts",
            name="Konta pracowników założone",
            source=f"Konta pracowników → Czekają: {len(accs) - len(active)}",
            url="/konta-pracownikow",
            state=f"{len(active)} z {n}",
            value=f"{p}%" if p is not None else "–",
            goal="≥ 60%",
            grade=_grade(p, 60),
        )
    )

    # ostatni komunikat do osób z pilotu od startu
    b = db.scalars(
        select(Broadcast)
        .where(
            Broadcast.created_at >= start_dt,
            select(BroadcastRecipient.employee_id)
            .where(
                BroadcastRecipient.broadcast_id == Broadcast.id,
                BroadcastRecipient.employee_id.in_(ids or [-1]),
            )
            .exists(),
        )
        .order_by(Broadcast.created_at.desc())
        .limit(1)
    ).first()
    if b:
        rec = [r for r in b.recipients if r.employee_id in set(ids)]
        read = sum(1 for r in rec if r.read_at)
        p = _pct(read, len(rec))
        out.append(
            Metric(
                key="broadcast",
                name="Komunikat przeczytany",
                source="Komunikaty",
                url=f"/komunikaty?id={b.id}",
                state=f"„{b.subject[:40]}” · {read} z {len(rec)}",
                value=f"{p}%" if p is not None else "–",
                goal="≥ 80%",
                grade=_grade(p, 80),
            )
        )
    else:
        out.append(
            Metric(
                key="broadcast",
                name="Komunikat przeczytany",
                source="Komunikaty",
                url="/komunikaty",
                state="Jeszcze nie wysłano komunikatu do osób z pilotu",
                value="–",
                goal="≥ 80%",
                grade="none",
            )
        )

    # wiadomości od pracowników z odpowiedzią tego samego dnia
    msgs = db.execute(
        select(HrMessage.thread_id, HrMessage.from_staff, HrMessage.created_at)
        .join(HrThread, HrThread.id == HrMessage.thread_id)
        .where(
            HrThread.employee_id.in_(ids or [-1]),
            HrMessage.created_at >= start_dt,
            HrMessage.kind == "message",
        )
        .order_by(HrMessage.created_at)
    ).all()
    asked = answered = 0
    pending: dict[int, date] = {}
    for tid, staff, ts in msgs:
        d = ts.astimezone(TZ).date()
        if not staff:
            if tid not in pending:
                pending[tid] = d
                asked += 1
        elif tid in pending:
            if d == pending.pop(tid):
                answered += 1
    p = _pct(answered, asked)
    out.append(
        Metric(
            key="replies",
            name="Wiadomości z odpowiedzią tego samego dnia",
            source="Wiadomości",
            url="/wiadomosci",
            state=f"{answered} z {asked}" if asked else "Brak wiadomości od pracowników",
            value=f"{p}%" if p is not None else "–",
            goal="≥ 80%",
            grade=_grade(p, 80),
        )
    )

    # rozmowy głosowe
    calls = list(
        db.scalars(
            select(VoiceCall).where(VoiceCall.employee_id.in_(ids or [-1]), VoiceCall.started_at >= start_dt)
        )
    )
    done = [c for c in calls if c.status in ("completed", "missed", "declined", "failed")]
    ok = sum(1 for c in done if c.status == "completed")
    failed = sum(1 for c in done if c.status == "failed")
    p = _pct(ok, len(done))
    out.append(
        Metric(
            key="calls",
            name="Rozmowy głosowe odebrane",
            source="Karty pracowników → Rozmowy",
            url="/pracownicy" + filt,
            state=f"{ok} z {len(done)} · nieudane technicznie {failed}" if done else "Brak rozmów",
            value=f"{p}%" if p is not None else "–",
            goal="≥ 60%",
            grade="bad" if failed else _grade(p, 60),
        )
    )

    # braki danych
    reasons = attention_reasons(db, people, today)
    lacking = sum(1 for v in reasons.values() if v)
    base = cfg.get("baseline")
    if base is None:
        # linia bazowa przy pierwszym wyliczeniu (po zmianie agencji, wydziału albo startu – od nowa)
        ctx.user.prefs = {**(ctx.user.prefs or {}), "pilot": {**cfg, "baseline": lacking}}
        db.commit()
        base = lacking
    diff = lacking - base
    out.append(
        Metric(
            key="attention",
            name="Braki danych („Wymaga uwagi”)",
            source="Pracownicy → Z brakami",
            url="/pracownicy" + filt + "&uwaga=1",
            state=f"{lacking} osób · na starcie {base}",
            value=f"{diff:+d}" if diff else "0",
            goal="Mniej niż na starcie",
            grade="ok" if diff < 0 or lacking == 0 else ("none" if diff == 0 else "warn"),
        )
    )

    # błędy aplikacji
    old = list(
        db.scalars(
            select(AppError).where(
                AppError.resolved_at.is_(None), AppError.first_at < now - timedelta(days=2)
            )
        )
    )
    out.append(
        Metric(
            key="errors",
            name="Błędy aplikacji dłużej niż 2 dni",
            source="Stan systemu → Błędy aplikacji",
            url="/stan-systemu",
            state=f"{len(old)}" + (f" · „{old[0].kind[:40]}”" if old else ""),
            value=str(len(old)),
            goal="0",
            grade="ok" if not old else "bad",
        )
    )

    # tydzień po tygodniu
    weeks: list[Week] = []
    for w in range(3):
        a = start + timedelta(days=7 * w)
        z = a + timedelta(days=6)
        label = f"Tydzień {w + 1} ({a:%d.%m}–{z:%d.%m})"
        if a > today:
            weeks.append(Week(label=label, text="–"))
            continue
        end = datetime.combine(min(z, today), time.max, TZ)
        cards = sum(1 for ts in first_print.values() if ts <= end)
        acc = sum(1 for u in active if u.created_at <= end)
        weeks.append(
            Week(
                label=label,
                text=f"Karta w aplikacji {cards} · Konta {acc}" + (" · Trwa" if z >= today else ""),
            )
        )

    day = (today - start).days + 1
    return PilotOut(configured=True, day=day, people=n, metrics=out, weeks=weeks)
