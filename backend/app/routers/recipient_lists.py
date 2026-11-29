"""Listy odbiorców wiadomości (kadry): zapisane zestawy osób i innych list do szybkiego wybierania w „Do”.

Prywatna lista – widzi i zmienia tylko autor; wspólna – wszyscy z kadr. Lista może zawierać inne listy,
ale nigdy siebie samej (także pośrednio). Wspólna lista może zawierać tylko listy wspólne (inaczej część
odbiorców byłaby niewidoczna dla reszty kadr). Przy użyciu lista rozwija się do aktywnych osób z kontem
w aplikacji – każda osoba raz; osoby bez konta są tylko liczone („nie dostaną wiadomości”).
"""

from datetime import datetime

from fastapi import APIRouter, HTTPException, Request, status
from pydantic import BaseModel, Field
from sqlalchemy import or_, select

from app.audit import audit
from app.deps import DbSession, StaffAuth, utcnow
from app.models import Employee, EmployeeStatus, RecipientList, RecipientListItem
from app.routers.employees import format_number

router = APIRouter(prefix="/api/recipient-lists", tags=["hr-messages"])

MAX_ITEMS = 200


class ItemOut(BaseModel):
    kind: str  # "person" | "list"
    id: int
    name: str
    number: str | None = None


class PersonOut(BaseModel):
    employee_id: int
    name: str
    number: str


class ListOut(BaseModel):
    id: int
    name: str
    shared: bool
    mine: bool
    owner_name: str | None
    updated_at: datetime
    items: list[ItemOut]
    # rozwinięcie: osoby, które dostaną wiadomość (aktywne, z kontem), bez powtórzeń
    people: list[PersonOut]
    without_account: int
    # wszystkie listy zawarte w tej (także pośrednio) – do blokady zapętleń w edycji
    contains: list[int]


class ListIn(BaseModel):
    name: str = Field(min_length=1, max_length=120)
    shared: bool = False
    employee_ids: list[int] = Field(default_factory=list, max_length=MAX_ITEMS)
    list_ids: list[int] = Field(default_factory=list, max_length=MAX_ITEMS)


def _ename(e: Employee) -> str:
    return f"{e.last_name} {e.first_name}"


def _visible(db: DbSession, uid: int) -> list[RecipientList]:
    q = select(RecipientList).where(or_(RecipientList.shared.is_(True), RecipientList.owner_id == uid))
    return list(db.scalars(q.order_by(RecipientList.name)).unique())


def _descendants(lists: dict[int, RecipientList], start: int) -> set[int]:
    seen: set[int] = set()
    stack = [i.child_list_id for i in lists[start].items if i.child_list_id] if start in lists else []
    while stack:
        lid = stack.pop()
        if lid in seen or lid not in lists:
            continue
        seen.add(lid)
        stack.extend(i.child_list_id for i in lists[lid].items if i.child_list_id)
    return seen


def _employee_ids(lists: dict[int, RecipientList], lid: int) -> set[int]:
    ids = {i.employee_id for i in lists[lid].items if i.employee_id}
    for d in _descendants(lists, lid):
        ids |= {i.employee_id for i in lists[d].items if i.employee_id}
    return ids


def _people(db: DbSession, ids: set[int]) -> tuple[list[PersonOut], int]:
    from app.routers.passkeys import employee_account

    if not ids:
        return [], 0
    emps = db.scalars(
        select(Employee).where(Employee.id.in_(ids), Employee.status == EmployeeStatus.active)
    ).unique()
    out, missing = [], 0
    for e in sorted(emps, key=lambda x: (x.last_name, x.first_name)):
        if employee_account(db, e.id) is None:
            missing += 1
        else:
            out.append(PersonOut(employee_id=e.id, name=_ename(e), number=format_number(e.number)))
    return out, missing


def _out(db: DbSession, lists: dict[int, RecipientList], rl: RecipientList, uid: int) -> ListOut:
    emp_ids = [i.employee_id for i in rl.items if i.employee_id]
    emps: dict[int, Employee] = {}
    if emp_ids:
        emps = {e.id: e for e in db.scalars(select(Employee).where(Employee.id.in_(emp_ids))).unique()}
    items: list[ItemOut] = []
    for i in rl.items:
        if i.child_list_id and i.child_list_id in lists:
            items.append(ItemOut(kind="list", id=i.child_list_id, name=lists[i.child_list_id].name))
        elif i.employee_id and i.employee_id in emps:
            e = emps[i.employee_id]
            items.append(ItemOut(kind="person", id=e.id, name=_ename(e), number=format_number(e.number)))
    people, missing = _people(db, _employee_ids(lists, rl.id))
    owner = rl.owner
    return ListOut(
        id=rl.id,
        name=rl.name,
        shared=rl.shared,
        mine=rl.owner_id == uid,
        owner_name=owner.full_name if owner else None,
        updated_at=rl.updated_at,
        items=items,
        people=people,
        without_account=missing,
        contains=sorted(_descendants(lists, rl.id)),
    )


@router.get("", response_model=list[ListOut])
def list_lists(ctx: StaffAuth, db: DbSession) -> list[ListOut]:
    vis = _visible(db, ctx.user.id)
    lists = {x.id: x for x in vis}
    return [_out(db, lists, x, ctx.user.id) for x in vis]


def _apply(db: DbSession, ctx: StaffAuth, rl: RecipientList, body: ListIn) -> None:
    vis = {x.id: x for x in _visible(db, ctx.user.id)}
    child_ids = list(dict.fromkeys(body.list_ids))
    for c in child_ids:
        if c not in vis:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nie znaleziono jednej z list.")
        # bez zapętleń: lista nie może zawierać samej siebie – wprost ani przez inną listę
        if rl.id is not None and (c == rl.id or rl.id in _descendants(vis, c)):
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Lista „{vis[c].name}” zawiera już tę listę – nie można jej tu dodać.",
            )
        if body.shared and not vis[c].shared:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Wspólna lista może zawierać tylko listy wspólne („{vis[c].name}” jest prywatna).",
            )
    if rl.id is not None and body.shared != rl.shared and rl.owner_id != ctx.user.id:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Tylko autor listy może zmienić, kto ją widzi.")
    if rl.id is not None and rl.shared and not body.shared:
        # sprawdzamy wszystkie listy (także cudze prywatne) – inaczej po cichu straciłyby te osoby
        parents = db.scalars(
            select(RecipientList)
            .join(RecipientListItem, RecipientListItem.list_id == RecipientList.id)
            .where(RecipientListItem.child_list_id == rl.id)
        ).unique()
        bad = [x for x in parents if x.shared or x.owner_id != rl.owner_id]
        if bad:
            where = f"listy „{bad[0].name}”" if bad[0].id in vis else "listy innej osoby z kadr"
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=f"Lista jest częścią {where} – musi zostać wspólna (inaczej tamta straci te osoby).",
            )
    emp_ids = list(dict.fromkeys(body.employee_ids))
    if emp_ids:
        found = set(db.scalars(select(Employee.id).where(Employee.id.in_(emp_ids))))
        if len(found) != len(emp_ids):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nie znaleziono jednej z osób.")
    if not emp_ids and not child_ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Dodaj do listy co najmniej jedną osobę.")
    rl.name = body.name.strip()
    rl.shared = body.shared
    rl.updated_at = utcnow()
    rl.items = [RecipientListItem(employee_id=e) for e in emp_ids] + [
        RecipientListItem(child_list_id=c) for c in child_ids
    ]


def _own_or_shared(db: DbSession, ctx: StaffAuth, list_id: int) -> RecipientList:
    rl = db.get(RecipientList, list_id)
    if rl is None or not (rl.shared or rl.owner_id == ctx.user.id):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono listy.")
    return rl


@router.post("", response_model=ListOut, status_code=status.HTTP_201_CREATED)
def create_list(body: ListIn, ctx: StaffAuth, request: Request, db: DbSession) -> ListOut:
    now = utcnow()
    rl = RecipientList(name="", owner_id=ctx.user.id, shared=False, created_at=now, updated_at=now)
    _apply(db, ctx, rl, body)
    db.add(rl)
    db.flush()
    audit(db, request, "recipient_list_created", user=ctx.user, details={"list": rl.id, "shared": rl.shared})
    db.commit()
    lists = {x.id: x for x in _visible(db, ctx.user.id)}
    return _out(db, lists, lists[rl.id], ctx.user.id)


@router.put("/{list_id}", response_model=ListOut)
def update_list(list_id: int, body: ListIn, ctx: StaffAuth, request: Request, db: DbSession) -> ListOut:
    rl = _own_or_shared(db, ctx, list_id)
    _apply(db, ctx, rl, body)
    audit(db, request, "recipient_list_updated", user=ctx.user, details={"list": rl.id, "shared": rl.shared})
    db.commit()
    lists = {x.id: x for x in _visible(db, ctx.user.id)}
    return _out(db, lists, lists[rl.id], ctx.user.id)


@router.delete("/{list_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_list(list_id: int, ctx: StaffAuth, request: Request, db: DbSession) -> None:
    rl = _own_or_shared(db, ctx, list_id)
    # pozycje innych list wskazujące na tę listę znikają razem z nią (ON DELETE CASCADE)
    audit(db, request, "recipient_list_deleted", user=ctx.user, details={"list": rl.id, "name": rl.name})
    db.delete(rl)
    db.commit()
