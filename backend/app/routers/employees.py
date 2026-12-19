"""Kartoteka pracowników.

Uprawnienia (patrz specyfikacja, sekcja „Role i uprawnienia”):
- Administrator, Kadry: wszyscy pracownicy, pełna edycja, odczyt PESEL (logowany).
- Kierownik: tylko pracownicy z przypisanych wydziałów; edycja tylko stanowiska i uwag;
  zamiast daty urodzenia widzi wiek; widzi obywatelstwo; PESEL niedostępny.
- Podgląd: wszyscy, tylko odczyt, jak kierownik bez edycji.
"""

import time
from datetime import date
from typing import Annotated, Any, Literal

from fastapi import APIRouter, Depends, File, HTTPException, Query, Request, Response, UploadFile, status
from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator
from sqlalchemy import Select, String, and_, cast, delete, false, func, or_, select
from sqlalchemy.orm import Session

from app import contacts, crypto, lifecycle, photos, retention, storage
from app.audit import audit
from app.config import get_settings
from app.deps import Auth, AuthContext, DbSession, StaffAuth, require_roles
from app.models import (
    Agency,
    AuditLog,
    ChecklistItem,
    Country,
    Department,
    Employee,
    EmployeeStatus,
    Photo,
    Position,
    Role,
    Sex,
    User,
)
from app.pesel import PeselError, normalize, parse
from app.schemas import AuditOut, Page

router = APIRouter(prefix="/api/employees", tags=["employees"])

FULL_ACCESS = (Role.admin, Role.hr)
# Pola, których zmiany zapisujemy w historii bez wartości (dane osobowe).
PERSONAL_FIELDS = {"first_name", "last_name", "sex", "birth_date", "pesel", "country_id", "notes"}


# ---------- schematy ----------


class Ref(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str


class EmployeeOut(BaseModel):
    id: int
    number: int
    number_display: str
    first_name: str
    last_name: str
    sex: Sex | None
    birth_date: date | None
    age: int | None
    has_pesel: bool
    pesel_masked: str | None
    country: Ref | None
    agency: Ref | None
    department: Ref | None
    position: Ref | None
    hire_date: date | None
    termination_date: date | None
    status: EmployeeStatus
    card_blocked: bool = False
    notes: str | None
    has_photo: bool
    photo_version: str | None
    personal_data_visible: bool
    retention_until: date | None = None
    retention_hold_until: date | None = None
    # kontakt zebrany przez konto pracownika – tylko Administrator i Kadry
    contact_phone: str | None = None
    contact_email: str | None = None
    contact_phone_verified: bool = False
    contact_phone_abroad: str | None = None
    contact_phone_abroad_verified: bool = False
    contact_email_verified: bool = False


def _clean_str(v: Any) -> Any:
    if isinstance(v, str):
        v = " ".join(v.split())
        return v or None
    return v


class EmployeeIn(BaseModel):
    first_name: str = Field(min_length=1, max_length=100)
    last_name: str = Field(min_length=1, max_length=100)
    sex: Sex | None = None
    birth_date: date | None = None
    pesel: str | None = None
    country_id: int | None = None
    agency_id: int | None = None
    department_id: int | None = None
    position_id: int | None = None
    hire_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    # kontakt wpisany przy dodawaniu – zapisany jako „Wpisany przez kadry · Niepotwierdzony”
    phone: str | None = Field(default=None, max_length=40)
    phone_abroad: str | None = Field(default=None, max_length=40)
    email: str | None = Field(default=None, max_length=254)
    confirm_duplicate: bool = False

    @field_validator("first_name", "last_name", "pesel", "phone", "phone_abroad", "email", mode="before")
    @classmethod
    def _clean(cls, v: Any) -> Any:
        return _clean_str(v)

    @field_validator("notes", mode="before")
    @classmethod
    def _clean_notes(cls, v: Any) -> Any:
        if isinstance(v, str):
            return v.strip() or None
        return v


class EmployeePatch(BaseModel):
    first_name: str | None = Field(default=None, min_length=1, max_length=100)
    last_name: str | None = Field(default=None, min_length=1, max_length=100)
    sex: Sex | None = None
    birth_date: date | None = None
    pesel: str | None = None
    country_id: int | None = None
    agency_id: int | None = None
    department_id: int | None = None
    position_id: int | None = None
    hire_date: date | None = None
    notes: str | None = Field(default=None, max_length=2000)
    confirm_duplicate: bool = False
    # od kiedy obowiązuje zmiana APT / wydziału / stanowiska (domyślnie dziś)
    effective_date: date | None = None

    @field_validator("first_name", "last_name", "pesel", mode="before")
    @classmethod
    def _clean(cls, v: Any) -> Any:
        return _clean_str(v)

    @field_validator("notes", mode="before")
    @classmethod
    def _clean_notes(cls, v: Any) -> Any:
        if isinstance(v, str):
            return v.strip() or None
        return v

    @model_validator(mode="after")
    def _names_not_null(self) -> "EmployeePatch":
        for f in ("first_name", "last_name"):
            if f in self.model_fields_set and getattr(self, f) is None:
                raise ValueError(f"Pole {f} nie może być puste.")
        return self


class TerminateIn(BaseModel):
    termination_date: date


class PeselOut(BaseModel):
    pesel: str


class PeselCheckIn(BaseModel):
    pesel: str


class PeselCheckOut(BaseModel):
    valid: bool
    message: str | None = None
    birth_date: date | None = None
    sex: Sex | None = None
    duplicate_of: dict[str, Any] | None = None


# ---------- pomocnicze ----------


def full_access(user: User) -> bool:
    return user.role in FULL_ACCESS


def format_number(n: int) -> str:
    return f"{n:06d}"


def age_on(born: date | None, today: date) -> int | None:
    if born is None:
        return None
    return today.year - born.year - ((today.month, today.day) < (born.month, born.day))


def _contact_for(e: Employee, user: User) -> dict[str, Any]:
    if user.role not in (Role.admin, Role.hr):
        return {}
    pl, pl_ok = contacts.get_phone(e, False)
    abroad, abroad_ok = contacts.get_phone(e, True)
    out: dict[str, Any] = {
        "contact_phone": pl,
        "contact_phone_verified": pl_ok,
        "contact_phone_abroad": abroad,
        "contact_phone_abroad_verified": abroad_ok,
        "contact_email_verified": e.email_verified_at is not None,
    }
    try:
        if e.email_enc:
            out["contact_email"] = crypto.decrypt_contact(e.email_enc)
    except ValueError:
        pass
    return out


def to_out(e: Employee, user: User, today: date | None = None) -> EmployeeOut:
    today = today or date.today()
    personal = full_access(user)
    return EmployeeOut(
        id=e.id,
        number=e.number,
        number_display=format_number(e.number),
        first_name=e.first_name,
        last_name=e.last_name,
        sex=e.sex,
        birth_date=e.birth_date if personal else None,
        age=age_on(e.birth_date, today),
        has_pesel=e.pesel_hash is not None,
        pesel_masked=("•" * 9 + (e.pesel_last2 or "")) if personal and e.pesel_hash else None,
        country=Ref.model_validate(e.country) if e.country else None,
        agency=Ref.model_validate(e.agency) if e.agency else None,
        department=Ref.model_validate(e.department) if e.department else None,
        position=Ref.model_validate(e.position) if e.position else None,
        hire_date=e.hire_date,
        termination_date=e.termination_date,
        status=e.status,
        card_blocked=e.card_blocked,
        notes=e.notes if user.role != Role.agency else None,  # uwagi wewnętrzne – nie dla agencji
        has_photo=e.photo is not None,
        photo_version=str(e.photo.id) if e.photo else None,
        personal_data_visible=personal,
        retention_until=retention.delete_after(e),
        retention_hold_until=e.retention_hold_until if e.status == EmployeeStatus.terminated else None,
        **_contact_for(e, user),
    )


def scope_condition(user: User) -> Any:
    """Warunek SQL ograniczający kierownika do jego wydziałów, a agencję – do jej APT."""
    if user.role == Role.agency:
        return Employee.agency_id == user.agency_id if user.agency_id else false()
    if user.role != Role.manager:
        return None
    department_ids = [s.department_id for s in user.scopes if s.department_id is not None]
    return Employee.department_id.in_(department_ids) if department_ids else false()


def apply_scope(q: Select, user: User) -> Select:
    cond = scope_condition(user)
    return q.where(cond) if cond is not None else q


def get_visible(db: Session, user: User, employee_id: int) -> Employee:
    q = apply_scope(select(Employee).where(Employee.id == employee_id), user)
    e = db.scalar(q)
    if e is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono pracownika.")
    return e


def _conflict(code: str, message: str, existing: Employee | None = None) -> HTTPException:
    detail: dict[str, Any] = {"code": code, "message": message}
    if existing is not None:
        detail["employee"] = {
            "id": existing.id,
            "number": format_number(existing.number),
            "name": f"{existing.last_name} {existing.first_name}",
        }
    return HTTPException(status.HTTP_409_CONFLICT, detail=detail)


def _bad(message: str) -> HTTPException:
    return HTTPException(status.HTTP_400_BAD_REQUEST, detail=message)


def _check_ref(db: Session, model: type, ref_id: int | None, current: int | None, label: str) -> None:
    """Słownik musi istnieć; nowo przypisywana pozycja musi być aktywna."""
    if ref_id is None:
        return
    obj = db.get(model, ref_id)
    if obj is None:
        raise _bad(f"Nieznana pozycja słownika: {label}.")
    if not obj.is_active and ref_id != current:
        raise _bad(f"Pozycja słownika „{obj.name}” ({label}) jest wyłączona.")


def _validate(db: Session, e: Employee, values: dict[str, Any], *, creating: bool) -> dict[str, Any]:
    """Waliduje i uzupełnia dane. Zwraca słownik pól do ustawienia na encji."""
    out = dict(values)

    if "pesel" in values:
        raw = values["pesel"]
        if raw:
            pesel = normalize(raw)
            try:
                info = parse(pesel)
            except PeselError as exc:
                raise _bad(str(exc)) from exc
            birth = values.get("birth_date") if "birth_date" in values else e.birth_date
            sex = values.get("sex") if "sex" in values else e.sex
            if birth is not None and birth != info.birth_date:
                raise _bad("Data urodzenia nie zgadza się z numerem PESEL.")
            if sex is not None and Sex(sex).value != info.sex:
                raise _bad("Płeć nie zgadza się z numerem PESEL.")
            out["birth_date"] = info.birth_date
            out["sex"] = Sex(info.sex)
            out["pesel"] = pesel
        else:
            out["pesel"] = None
    elif e.pesel_enc is not None and ("birth_date" in values or "sex" in values):
        # Zmiana daty/płci przy istniejącym PESEL – sprawdzamy zgodność.
        info = parse(crypto.decrypt(e.pesel_enc))
        if "birth_date" in values and values["birth_date"] != info.birth_date:
            raise _bad("Data urodzenia nie zgadza się z numerem PESEL.")
        if "sex" in values and (values["sex"] is None or Sex(values["sex"]).value != info.sex):
            raise _bad("Płeć wynika z numeru PESEL – nie można jej zmienić ani usunąć.")

    born = out.get("birth_date", e.birth_date)
    if born is not None and (born > date.today() or born.year < 1900):
        raise _bad("Nieprawidłowa data urodzenia.")

    _check_ref(db, Country, values.get("country_id"), None if creating else e.country_id, "kraj")
    _check_ref(db, Agency, values.get("agency_id"), None if creating else e.agency_id, "APT")
    _check_ref(db, Department, values.get("department_id"), None if creating else e.department_id, "wydział")
    _check_ref(db, Position, values.get("position_id"), None if creating else e.position_id, "stanowisko")

    position_id = out.get("position_id", e.position_id)
    department_id = out.get("department_id", e.department_id)
    if position_id is not None and ("position_id" in values or "department_id" in values):
        pos = db.get(Position, position_id)
        if (
            pos
            and pos.department_id is not None
            and department_id is not None
            and (pos.department_id != department_id)
        ):
            raise _bad("Wybrane stanowisko należy do innego wydziału.")

    hire = out.get("hire_date", e.hire_date)
    if hire is not None and e.termination_date is not None and hire > e.termination_date:
        raise _bad("Data zatrudnienia jest późniejsza niż data zwolnienia.")
    return out


def _check_duplicates(db: Session, e: Employee, data: dict[str, Any], confirm: bool) -> str | None:
    """Zwraca skrót PESEL (gdy zmieniany). Rzuca 409 przy duplikatach."""
    pesel_hash = None
    if data.get("pesel"):
        pesel_hash = crypto.blind_index(data["pesel"])
        q = select(Employee).where(Employee.pesel_hash == pesel_hash)
        if e.id is not None:
            q = q.where(Employee.id != e.id)
        existing = db.scalar(q)
        if existing is not None:
            raise _conflict("pesel_duplicate", "Pracownik z tym numerem PESEL już istnieje.", existing)

    if not confirm:
        first = data.get("first_name", e.first_name)
        last = data.get("last_name", e.last_name)
        born = data.get("birth_date", e.birth_date)
        relevant = {"first_name", "last_name", "birth_date", "pesel"} & data.keys()
        if born is not None and relevant:
            q = select(Employee).where(
                func.lower(Employee.first_name) == first.lower(),
                func.lower(Employee.last_name) == last.lower(),
                Employee.birth_date == born,
            )
            if e.id is not None:
                q = q.where(Employee.id != e.id)
            existing = db.scalar(q.limit(1))
            if existing is not None:
                raise _conflict(
                    "possible_duplicate",
                    "Istnieje już pracownik o tym samym imieniu, nazwisku i dacie urodzenia. "
                    "Czy na pewno to inna osoba?",
                    existing,
                )
    return pesel_hash


def _assign(e: Employee, data: dict[str, Any], pesel_hash: str | None) -> dict[str, Any]:
    """Przypisuje pola i zwraca opis zmian do historii (bez wartości danych osobowych)."""
    changes: dict[str, Any] = {}
    for field, new in data.items():
        if field == "pesel":
            if new is None and e.pesel_enc is not None:
                e.pesel_enc = e.pesel_hash = e.pesel_last2 = None
                changes["pesel"] = "usunięty"
            elif new is not None and pesel_hash != e.pesel_hash:
                e.pesel_enc = crypto.encrypt(new)
                e.pesel_hash = pesel_hash
                e.pesel_last2 = new[-2:]
                changes["pesel"] = "zmieniony"
            continue
        old = getattr(e, field)
        if old == new:
            continue
        setattr(e, field, new)
        if field in PERSONAL_FIELDS:
            changes[field] = "zmienione"
        else:
            changes[field] = {"from": _plain(old), "to": _plain(new)}
    return changes


def _plain(v: Any) -> Any:
    if isinstance(v, date):
        return v.isoformat()
    if hasattr(v, "value"):
        return v.value
    return v


# ---------- lista ----------

SortKey = Literal["name", "-name", "number", "-number", "hire_date", "-hire_date"]
MissingKey = Literal["photo", "birth_date", "country", "pesel", "agency", "department", "position", "card"]


class ListFilters:
    """Filtry listy pracowników – wspólne dla listy i dla pobrania samych identyfikatorów."""

    def __init__(
        self,
        q: str | None = None,
        agency_id: Annotated[list[int] | None, Query()] = None,
        department_id: Annotated[list[int] | None, Query()] = None,
        position_id: Annotated[list[int] | None, Query()] = None,
        status_: Annotated[Literal["active", "terminated", "all"], Query(alias="status")] = "active",
        missing: Annotated[list[MissingKey] | None, Query()] = None,
        sort: SortKey = "name",
        attention: bool = False,
    ):
        self.attention = attention
        self.q, self.agency_id, self.department_id, self.position_id = (
            q,
            agency_id,
            department_id,
            position_id,
        )
        self.status, self.missing, self.sort = status_, missing or [], sort

    def query(self, user: User, db: Session | None = None) -> Select:
        conditions: list[Any] = []
        if self.q and self.q.strip():
            for token in self.q.split():
                like = f"%{token.lower()}%"
                digits = token.lstrip("0") or "0"
                conditions.append(
                    or_(
                        func.lower(Employee.first_name).like(like),
                        func.lower(Employee.last_name).like(like),
                        cast(Employee.number, String) == digits if token.isdigit() else false(),
                    )
                )
        # wielokrotny wybór: osoba pasuje, gdy należy do którejkolwiek z wybranych agencji / wydziałów /
        # stanowisk
        if self.agency_id:
            conditions.append(Employee.agency_id.in_(self.agency_id))
        if self.department_id:
            conditions.append(Employee.department_id.in_(self.department_id))
        if self.position_id:
            conditions.append(Employee.position_id.in_(self.position_id))
        if self.status != "all":
            conditions.append(Employee.status == EmployeeStatus(self.status))
        for m in self.missing:
            if m == "photo":
                conditions.append(~select(Photo.id).where(Photo.employee_id == Employee.id).exists())
            elif m == "pesel":
                conditions.append(Employee.pesel_hash.is_(None))
            elif m == "country":
                conditions.append(Employee.country_id.is_(None))
            elif m == "card":
                # karta nigdy niewydrukowana (wpis „card_printed” w dzienniku) – miernik pilotu
                conditions.append(
                    ~select(AuditLog.id)
                    .where(
                        AuditLog.action == "card_printed",
                        AuditLog.entity_type == "employee",
                        AuditLog.entity_id == cast(Employee.id, String),
                    )
                    .exists()
                )
            else:
                conditions.append(getattr(Employee, f"{m}_id" if m != "birth_date" else m).is_(None))
        base = select(Employee).where(and_(*conditions)) if conditions else select(Employee)
        base = apply_scope(base, user)
        if self.attention and db is not None:
            # ci sami co w kolumnie „Wymaga uwagi” – liczone tą samą funkcją (bez rozjazdu filtra i kolumny)
            cand = list(db.scalars(base.limit(5000)).unique())
            keep = [eid for eid, r in attention_reasons(db, cand).items() if r]
            base = base.where(Employee.id.in_(keep or [-1]))
        return base

    def order(self) -> tuple:
        return {
            "name": (func.lower(Employee.last_name), func.lower(Employee.first_name), Employee.number),
            "-name": (func.lower(Employee.last_name).desc(), func.lower(Employee.first_name).desc()),
            "number": (Employee.number,),
            "-number": (Employee.number.desc(),),
            "hire_date": (Employee.hire_date.asc().nulls_last(), Employee.number),
            "-hire_date": (Employee.hire_date.desc().nulls_last(), Employee.number),
        }[self.sort]


Filters = Annotated[ListFilters, Depends()]


@router.get("", response_model=Page[EmployeeOut])
def list_employees(
    ctx: Auth,
    db: DbSession,
    filters: Filters,
    limit: Annotated[int, Query(ge=1, le=200)] = 50,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> Page[EmployeeOut]:
    base = filters.query(ctx.user, db)
    total = db.scalar(select(func.count()).select_from(base.subquery())) or 0
    rows = db.scalars(base.order_by(*filters.order()).limit(limit).offset(offset)).unique()
    today = date.today()
    return Page[EmployeeOut](
        items=[to_out(e, ctx.user, today) for e in rows], total=total, limit=limit, offset=offset
    )


def attention_reasons(
    db: Session, visible: list[Employee], today: date | None = None
) -> dict[int, list[str]]:
    """Powody „Wymaga uwagi” (jedno źródło dla kolumny listy i filtra): braki danych, dokumenty pobytowe
    i badania nieważne albo kończące się, zadania z checklist po terminie (bez spełnionych automatycznie)."""
    from datetime import timedelta

    from app.models import ChecklistItem, MedicalExam, WorkPermit

    today = today or date.today()
    out: dict[int, list[str]] = {e.id: [] for e in visible}
    vid = list(out)
    if not vid:
        return out
    fmt = lambda d: d.strftime("%d.%m")  # noqa: E731
    permits = dict(
        db.execute(
            select(WorkPermit.employee_id, func.max(WorkPermit.valid_until))
            .where(WorkPermit.employee_id.in_(vid))
            .group_by(WorkPermit.employee_id)
        ).all()
    )
    exams = dict(
        db.execute(
            select(MedicalExam.employee_id, func.max(MedicalExam.valid_until))
            .where(MedicalExam.employee_id.in_(vid))
            .group_by(MedicalExam.employee_id)
        ).all()
    )
    overdue: dict[int, int] = {}
    by_id = {e.id: e for e in visible}
    for it in db.scalars(
        select(ChecklistItem).where(
            ChecklistItem.employee_id.in_(vid),
            ChecklistItem.done_at.is_(None),
            ChecklistItem.skipped.is_(False),
            ChecklistItem.due_date < today,
        )
    ):
        if lifecycle.item_state(db, it, by_id[it.employee_id], today) == "overdue":
            overdue[it.employee_id] = overdue.get(it.employee_id, 0) + 1
    for e in visible:
        r = out[e.id]
        gaps = [
            label
            for label, ok in (
                ("zdjęcia", e.photo is not None),
                ("PESEL", e.pesel_hash is not None),
                ("daty urodzenia", e.birth_date is not None),
                ("obywatelstwa", e.country_id is not None),
                ("agencji", e.agency_id is not None),
                ("wydziału", e.department_id is not None),
                ("stanowiska", e.position_id is not None),
            )
            if not ok
        ]
        if gaps:
            r.append("brak " + ", ".join(gaps))
        u = permits.get(e.id)
        if u:
            if u < today:
                r.append("dokument pobytowy nieważny")
            elif u - today <= timedelta(days=60):
                r.append(f"dokument pobytowy do {fmt(u)}")
        u = exams.get(e.id)
        if u:
            if u < today:
                r.append("badania nieważne")
            elif u - today <= timedelta(days=30):
                r.append(f"badania do {fmt(u)}")
        n = overdue.get(e.id, 0)
        if n:
            r.append(
                "1 zadanie po terminie"
                if n == 1
                else f"{n} zadania po terminie"
                if n < 5
                else f"{n} zadań po terminie"
            )
    return out


@router.get("/attention", response_model=dict[int, list[str]])
def list_attention(
    ctx: Annotated[AuthContext, Depends(require_roles(Role.admin, Role.hr, Role.manager))],
    db: DbSession,
    ids: Annotated[list[int], Query(max_length=200)],
) -> dict[int, list[str]]:
    """„Wymaga uwagi” dla wierszy listy (jedno zapytanie na stronę), w zakresie widoczności."""
    visible = list(db.scalars(apply_scope(select(Employee).where(Employee.id.in_(ids)), ctx.user)).unique())
    return attention_reasons(db, visible)


@router.get("/ids", response_model=list[int])
def list_ids(ctx: Auth, db: DbSession, filters: Filters) -> list[int]:
    """Identyfikatory wszystkich pracowników spełniających filtry (np. „zaznacz wszystkie” do druku)."""
    base = filters.query(ctx.user, db).with_only_columns(Employee.id)
    return list(db.scalars(base.order_by(*filters.order()).limit(5000)))


# ---------- PESEL: sprawdzenie w formularzu ----------


@router.post("/check-pesel", response_model=PeselCheckOut)
def check_pesel(body: PeselCheckIn, ctx: StaffAuth, db: DbSession, exclude_id: int | None = None) -> Any:
    pesel = normalize(body.pesel)
    try:
        info = parse(pesel)
    except PeselError as exc:
        return PeselCheckOut(valid=False, message=str(exc))
    q = select(Employee).where(Employee.pesel_hash == crypto.blind_index(pesel))
    if exclude_id is not None:
        q = q.where(Employee.id != exclude_id)
    existing = db.scalar(q)
    dup = None
    if existing is not None:
        dup = {
            "id": existing.id,
            "number": format_number(existing.number),
            "name": f"{existing.last_name} {existing.first_name}",
            "archived": existing.status == EmployeeStatus.terminated,
            "termination_date": _plain(existing.termination_date),
        }
    return PeselCheckOut(valid=True, birth_date=info.birth_date, sex=Sex(info.sex), duplicate_of=dup)


# ---------- jeden pracownik ----------


@router.get("/by-number/{code}", response_model=EmployeeOut)
def get_by_card(code: str, ctx: Auth, request: Request, db: DbSession) -> EmployeeOut:
    """Wyszukanie po numerze ewidencyjnym z karty (kod QR lub wpisany ręcznie)."""
    digits = "".join(ch for ch in code if ch.isdigit())
    if not digits or len(digits) > 9:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="To nie jest numer z karty pracownika.")
    e = db.scalar(apply_scope(select(Employee).where(Employee.number == int(digits)), ctx.user))
    if e is None:
        raise HTTPException(
            status.HTTP_404_NOT_FOUND,
            detail=f"Nie znaleziono pracownika o numerze {digits.zfill(6)} (albo nie masz do niego dostępu).",
        )
    audit(
        db,
        request,
        "card_scanned",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number)},
    )
    db.commit()
    return to_out(e, ctx.user)


@router.get("/by-card-code/{code}", response_model=EmployeeOut)
def get_by_card_code(code: str, ctx: Auth, request: Request, db: DbSession, via: str = "qr") -> EmployeeOut:
    """Wyszukanie po kodzie z karty w aplikacji (zmienia się co minutę)."""
    from app import vcard

    if ctx.user.role == Role.employee:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    parsed = vcard.parse(code)
    bad = HTTPException(status.HTTP_410_GONE, detail="Kod nieważny – poproś o pokazanie karty jeszcze raz.")
    if parsed is None:
        raise bad
    number, c = parsed
    e = db.scalar(apply_scope(select(Employee).where(Employee.number == number), ctx.user))
    if e is None or e.status.value == "terminated" or not vcard.verify(number, c):
        raise bad
    if e.card_blocked:
        raise HTTPException(status.HTTP_423_LOCKED, detail="Karta jest czasowo zablokowana przez kadry.")
    audit(
        db,
        request,
        "card_scanned",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number), "source": "app"},
    )
    db.commit()
    # otwarta karta na telefonie pracownika pokazuje „Karta zeskanowana poprawnie”
    channel = "nfc" if via == "nfc" else "qr"
    _last_scan[e.number] = (time.time(), channel)
    _live_card(db, e, {"t": "card", "scan": channel})
    return to_out(e, ctx.user)


# ostatni odczyt karty (w pamięci procesu, jak zdarzenia na żywo) – dla aplikacji „APT Karta” bez sesji
_last_scan: dict[int, tuple[float, str]] = {}


class CardScanOut(BaseModel):
    at: float | None
    channel: str | None
    # stan i dane karty dla aplikacji „APT Karta” (to samo, co pracownik widzi na swojej karcie)
    card_status: str = "valid"
    first_name: str | None = None
    last_name: str | None = None
    number: str | None = None
    agency: str | None = None
    department: str | None = None
    position: str | None = None
    photo_version: str | None = None


def _card_employee(code: str, db) -> Employee:
    from app import vcard

    parsed = vcard.parse(code)
    if parsed is None or not vcard.verify(*parsed):
        raise HTTPException(status.HTTP_410_GONE, detail="Kod nieważny.")
    e = db.scalar(select(Employee).where(Employee.number == parsed[0]))
    if e is None:
        raise HTTPException(status.HTTP_410_GONE, detail="Kod nieważny.")
    return e


@router.get("/card-scan", response_model=CardScanOut)
def card_scan_status(code: str, db: DbSession) -> CardScanOut:
    """Aplikacja z kartą: ostatni odczyt, stan i dane karty (aktualny kod dowodzi, że to ta karta)."""
    e = _card_employee(code, db)
    at, channel = _last_scan.get(e.number, (None, None))
    return CardScanOut(
        at=at,
        channel=channel,
        card_status="invalid" if e.status.value == "terminated" else "blocked" if e.card_blocked else "valid",
        first_name=e.first_name,
        last_name=e.last_name,
        number=format_number(e.number),
        agency=e.agency.name if e.agency else None,
        department=e.department.name if e.department else None,
        position=e.position.name if e.position else None,
        photo_version=str(e.photo.id) if e.photo else None,
    )


@router.get("/card-photo")
def card_photo(code: str, db: DbSession) -> Response:
    """Zdjęcie na kartę w aplikacji „APT Karta” (po aktualnym kodzie karty)."""
    from app import photos, storage

    e = _card_employee(code, db)
    if e.photo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak zdjęcia.")
    path = photos.path_for(e.photo.file_name)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak pliku zdjęcia.")
    return Response(
        storage.read(path), media_type=e.photo.content_type, headers={"Cache-Control": "no-store"}
    )


def _live_card(db, e: Employee, event: dict) -> None:
    from app import live

    for uid in db.scalars(select(User.id).where(User.employee_id == e.id)):
        live.to_user(uid, event)


class CardBlockIn(BaseModel):
    blocked: bool


@router.post("/{employee_id}/card-block", response_model=EmployeeOut)
def set_card_block(
    employee_id: int, body: CardBlockIn, ctx: StaffAuth, request: Request, db: DbSession
) -> EmployeeOut:
    """Czasowa blokada karty (urlop, decyzja kadr) – kod z aplikacji nie przechodzi przez skaner."""
    e = get_visible(db, ctx.user, employee_id)
    if e.card_blocked != body.blocked:
        e.card_blocked = body.blocked
        audit(
            db,
            request,
            "card_blocked" if body.blocked else "card_unblocked",
            user=ctx.user,
            entity_type="employee",
            entity_id=e.id,
            details={"number": format_number(e.number)},
        )
        db.commit()
        _live_card(db, e, {"t": "card", "status": "blocked" if body.blocked else "valid"})
    return to_out(e, ctx.user)


@router.get("/{employee_id}", response_model=EmployeeOut)
def get_employee(employee_id: int, ctx: Auth, db: DbSession) -> EmployeeOut:
    return to_out(get_visible(db, ctx.user, employee_id), ctx.user)


@router.post("", response_model=EmployeeOut, status_code=status.HTTP_201_CREATED)
def create_employee(body: EmployeeIn, ctx: StaffAuth, request: Request, db: DbSession) -> EmployeeOut:
    values = body.model_dump(
        exclude={"confirm_duplicate", "phone", "phone_abroad", "email"}, exclude_unset=False
    )
    if not values.get("pesel"):
        values.pop("pesel", None)
    e = Employee(first_name=body.first_name, last_name=body.last_name, status=EmployeeStatus.active)
    data = _validate(db, e, values, creating=True)
    pesel_hash = _check_duplicates(db, e, data, body.confirm_duplicate)
    from app.routers import me as me_mod

    # kontakt sprawdzony przed zapisem – zły numer lub zajęty e-mail nie zostawia pół-dodanej osoby
    kontakt = [
        (kind, *me_mod.prepare_unverified(db, None, kind, raw))
        for kind, raw in (("phone", body.phone), ("abroad", body.phone_abroad), ("email", body.email))
        if raw
    ]
    _assign(e, data, pesel_hash)
    for kind, enc, h in kontakt:
        me_mod.apply_unverified(e, kind, enc, h)
    db.add(e)
    db.flush()
    db.refresh(e)
    lifecycle.record_assignment(db, e, e.hire_date or date.today(), "zatrudnienie", ctx.user.full_name)
    lifecycle.maybe_onboarding(db, e)
    audit(
        db,
        request,
        "employee_created",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number)},
    )
    db.commit()
    return to_out(e, ctx.user)


MANAGER_EDITABLE = {"position_id", "notes"}


@router.patch("/{employee_id}", response_model=EmployeeOut)
def update_employee(
    employee_id: int, body: EmployeePatch, ctx: Auth, request: Request, db: DbSession
) -> EmployeeOut:
    user = ctx.user
    if user.role in (Role.viewer, Role.agency):
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    e = get_visible(db, user, employee_id)
    fields = body.model_fields_set - {"confirm_duplicate", "effective_date"}
    if user.role == Role.manager and not fields <= MANAGER_EDITABLE:
        raise HTTPException(
            status.HTTP_403_FORBIDDEN, detail="Kierownik może zmieniać tylko stanowisko i uwagi."
        )
    values = {f: getattr(body, f) for f in fields}
    data = _validate(db, e, values, creating=False)
    pesel_hash = _check_duplicates(db, e, data, body.confirm_duplicate)
    effective = body.effective_date or date.today()
    planned = None
    assignment = {k: v for k, v in data.items() if k in lifecycle.ASSIGNMENT_FIELDS}
    if assignment:
        lifecycle.check_effective_date(db, e, effective)
        if effective > date.today():
            # zmiana przydziału w przyszłości – zapisujemy plan, reszta pól zmienia się od razu
            for k in assignment:
                data.pop(k)
            assignment = {k: v for k, v in assignment.items() if getattr(e, k) != v}
            if assignment:
                planned = lifecycle.plan_change(db, e, effective, assignment, user.full_name)
    changes = _assign(e, data, pesel_hash)
    lifecycle.after_update(db, e, changes, user.full_name, effective)
    if planned is not None:
        audit(
            db,
            request,
            "planned_change_created",
            user=user,
            entity_type="employee",
            entity_id=e.id,
            details={
                "number": format_number(e.number),
                "effective_date": effective.isoformat(),
                "changes": {k: _plain(v) for k, v in planned.changes.items()},
            },
        )
    if changes:
        audit(
            db,
            request,
            "employee_updated",
            user=user,
            entity_type="employee",
            entity_id=e.id,
            details={
                "number": format_number(e.number),
                "changes": changes,
                **(
                    {"effective_date": effective.isoformat()}
                    if lifecycle.ASSIGNMENT_FIELDS & changes.keys()
                    else {}
                ),
            },
        )
    db.commit()
    db.refresh(e)
    return to_out(e, user)


@router.post("/{employee_id}/terminate", response_model=EmployeeOut)
def terminate(
    employee_id: int, body: TerminateIn, ctx: StaffAuth, request: Request, db: DbSession
) -> EmployeeOut:
    e = get_visible(db, ctx.user, employee_id)
    if e.status == EmployeeStatus.terminated:
        raise _bad("Pracownik jest już w archiwum.")
    if e.hire_date and body.termination_date < e.hire_date:
        raise _bad("Data zwolnienia jest wcześniejsza niż data zatrudnienia.")
    e.status = EmployeeStatus.terminated
    e.termination_date = body.termination_date
    lifecycle.create_checklist(db, e, "offboarding", body.termination_date)
    lifecycle.cancel_pending(db, e)
    audit(
        db,
        request,
        "employee_terminated",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number), "termination_date": body.termination_date.isoformat()},
    )
    db.commit()
    db.refresh(e)
    return to_out(e, ctx.user)


@router.post("/{employee_id}/restore", response_model=EmployeeOut)
def restore(employee_id: int, ctx: StaffAuth, request: Request, db: DbSession) -> EmployeeOut:
    e = get_visible(db, ctx.user, employee_id)
    if e.status == EmployeeStatus.active:
        raise _bad("Pracownik jest aktywny.")
    previous = e.termination_date
    # cofnięcie omyłkowego zwolnienia – checklista odejścia nie jest już potrzebna
    db.execute(
        delete(ChecklistItem).where(ChecklistItem.employee_id == e.id, ChecklistItem.kind == "offboarding")
    )
    e.status = EmployeeStatus.active
    e.termination_date = None
    e.retention_hold_until = None
    e.retention_hold_reason = None
    audit(
        db,
        request,
        "employee_restored",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number), "previous_termination_date": _plain(previous)},
    )
    db.commit()
    db.refresh(e)
    return to_out(e, ctx.user)


@router.post("/{employee_id}/pesel", response_model=PeselOut)
def reveal_pesel(employee_id: int, ctx: StaffAuth, request: Request, db: DbSession) -> PeselOut:
    """Pełny PESEL. Każdy odczyt zapisywany w dzienniku zdarzeń."""
    e = get_visible(db, ctx.user, employee_id)
    if e.pesel_enc is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Pracownik nie ma wpisanego numeru PESEL.")
    pesel = crypto.decrypt(e.pesel_enc)
    audit(
        db,
        request,
        "pesel_viewed",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number)},
    )
    db.commit()
    return PeselOut(pesel=pesel)


@router.get("/{employee_id}/history", response_model=list[AuditOut])
def history(employee_id: int, ctx: StaffAuth, db: DbSession) -> list[AuditOut]:
    get_visible(db, ctx.user, employee_id)
    rows = db.scalars(
        select(AuditLog)
        .where(AuditLog.entity_type == "employee", AuditLog.entity_id == str(employee_id))
        .order_by(AuditLog.ts.desc(), AuditLog.id.desc())
        .limit(200)
    )
    return [AuditOut.model_validate(r) for r in rows]


# ---------- zdjęcie ----------


@router.get("/{employee_id}/photo")
def get_photo(employee_id: int, ctx: Auth, db: DbSession) -> Response:
    e = get_visible(db, ctx.user, employee_id)
    if e.photo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak zdjęcia.")
    path = photos.path_for(e.photo.file_name)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak pliku zdjęcia.")
    return Response(
        storage.read(path),
        media_type=e.photo.content_type,
        headers={"Cache-Control": "private, max-age=86400", "ETag": str(e.photo.id)},
    )


PhotoAuth = Annotated[AuthContext, Depends(require_roles(Role.admin, Role.hr, Role.agency))]


async def store_uploaded_photo(
    db: Session, request: Request, actor: User | None, e: Employee, file: UploadFile, who: str | None = None
) -> None:
    """Sprawdza, przetwarza i zapisuje zdjęcie pracownika (kadry, agencja albo sam pracownik)."""
    limit = get_settings().photo_max_upload_mb * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Plik jest za duży (maks. {get_settings().photo_max_upload_mb} MB).",
        )
    try:
        processed = photos.process(raw)
    except photos.PhotoError as exc:
        raise _bad(str(exc)) from exc

    file_name = photos.save(e.id, processed)
    old_file = e.photo.file_name if e.photo else None
    if e.photo is not None:
        db.delete(e.photo)
        db.flush()
    e.photo = Photo(
        employee_id=e.id,
        file_name=file_name,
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
        username=who,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number), "size": len(processed.data)},
    )
    db.commit()
    if old_file:
        photos.delete(old_file)
    db.refresh(e)


class EnhanceOut(BaseModel):
    image: str  # data URL (JPEG 600×800)
    notes: list[dict[str, str]]
    changed: list[str]


async def enhance_uploaded(file: UploadFile, key: str) -> EnhanceOut:
    """Podgląd automatycznej poprawy zdjęcia – nic nie zapisuje, wynik zatwierdza człowiek."""
    import base64

    from starlette.concurrency import run_in_threadpool

    from app import photo_fix
    from app.hardening import limiter

    if not limiter.allow((key, "photo-enhance"), 30, 3600.0):
        raise HTTPException(status.HTTP_429_TOO_MANY_REQUESTS, detail="Zbyt wiele prób. Spróbuj za godzinę.")
    limit = get_settings().photo_max_upload_mb * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Plik jest za duży (maks. {get_settings().photo_max_upload_mb} MB).",
        )
    try:
        res = await run_in_threadpool(photo_fix.enhance, raw)
    except photo_fix.FixError as exc:
        raise _bad(str(exc)) from exc
    return EnhanceOut(
        image="data:image/jpeg;base64," + base64.b64encode(res.jpeg).decode(),
        notes=[{"level": n.level, "text": n.text} for n in res.notes],
        changed=res.changed,
    )


@router.post("/{employee_id}/photo/enhance", response_model=EnhanceOut)
async def enhance_photo(
    employee_id: int, ctx: PhotoAuth, db: DbSession, file: Annotated[UploadFile, File()]
) -> EnhanceOut:
    get_visible(db, ctx.user, employee_id)
    return await enhance_uploaded(file, f"u{ctx.user.id}")


@router.put("/{employee_id}/photo", response_model=EmployeeOut)
async def upload_photo(
    employee_id: int,
    ctx: PhotoAuth,
    request: Request,
    db: DbSession,
    file: Annotated[UploadFile, File()],
) -> EmployeeOut:
    e = get_visible(db, ctx.user, employee_id)
    await store_uploaded_photo(db, request, ctx.user, e, file)
    return to_out(e, ctx.user)


@router.delete("/{employee_id}/photo", status_code=status.HTTP_204_NO_CONTENT)
def delete_photo(employee_id: int, ctx: StaffAuth, request: Request, db: DbSession) -> Response:
    e = get_visible(db, ctx.user, employee_id)
    if e.photo is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak zdjęcia.")
    old_file = e.photo.file_name
    db.delete(e.photo)
    audit(
        db,
        request,
        "photo_deleted",
        user=ctx.user,
        entity_type="employee",
        entity_id=e.id,
        details={"number": format_number(e.number)},
    )
    db.commit()
    photos.delete(old_file)
    return Response(status_code=status.HTTP_204_NO_CONTENT)
