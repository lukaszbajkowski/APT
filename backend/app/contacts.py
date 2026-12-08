"""Telefony pracownika: najwyżej jeden polski (+48) i jeden zagraniczny.

Numery leżą w dwóch polach (``phone_*`` i ``phone2_*``) w dowolnej kolejności – który jest polski,
a który zagraniczny, wynika z kierunkowego. Dzięki temu dotychczasowe numery zostają na miejscu.
SMS idzie na numer polski, a na zagraniczny tylko wtedy, gdy polskiego nie ma.
"""

from datetime import datetime

from sqlalchemy import or_, select
from sqlalchemy.orm import Session

from app import crypto
from app.models import Employee

_SLOTS = (
    ("phone_enc", "phone_verified_at", "phone_hash"),
    ("phone2_enc", "phone2_verified_at", "phone2_hash"),
)


def is_polish(value: str) -> bool:
    """Numer po normalizacji (same cyfry z kierunkowym)."""
    return value.startswith("48")


def _dec(blob: bytes | None) -> str | None:
    try:
        return crypto.decrypt_contact(blob) if blob else None
    except ValueError:
        return None


def _slot_of(e: Employee, abroad: bool) -> int | None:
    for i, (enc, _, _) in enumerate(_SLOTS):
        value = _dec(getattr(e, enc))
        if value is not None and is_polish(value) != abroad:
            return i
    return None


def get_phone(e: Employee, abroad: bool) -> tuple[str | None, bool]:
    """(numer, potwierdzony) – polski albo zagraniczny."""
    i = _slot_of(e, abroad)
    if i is None:
        return None, False
    enc, verified, _ = _SLOTS[i]
    return _dec(getattr(e, enc)), getattr(e, verified) is not None


def put_phone(e: Employee, abroad: bool, enc: bytes, verified_at: datetime | None, h: str) -> None:
    """Zapisuje numer na miejsce numeru tego samego rodzaju albo w wolne pole."""
    i = _slot_of(e, abroad)
    if i is None:
        i = next((j for j, (c, _, _) in enumerate(_SLOTS) if getattr(e, c) is None), 0)
    c, v, hc = _SLOTS[i]
    setattr(e, c, enc)
    setattr(e, v, verified_at)
    setattr(e, hc, h)


def clear_phone(e: Employee, abroad: bool) -> None:
    i = _slot_of(e, abroad)
    if i is not None:
        for attr in _SLOTS[i]:
            setattr(e, attr, None)


def sms_phone(e: Employee, verified_only: bool = False) -> str | None:
    """Numer do SMS: polski, a gdy go brak – zagraniczny."""
    for abroad in (False, True):
        value, verified = get_phone(e, abroad)
        if value and (verified or not verified_only):
            return value
    return None


def phone_taken(db: Session, e_id: int | None, h: str) -> bool:
    """Czy numer (skrót) ma już inny pracownik – w którymkolwiek polu."""
    q = select(Employee.id).where(or_(Employee.phone_hash == h, Employee.phone2_hash == h))
    if e_id is not None:
        q = q.where(Employee.id != e_id)
    return db.scalar(q.limit(1)) is not None


def email_taken(db: Session, e_id: int | None, h: str) -> bool:
    q = select(Employee.id).where(Employee.email_hash == h)
    if e_id is not None:
        q = q.where(Employee.id != e_id)
    return db.scalar(q.limit(1)) is not None
