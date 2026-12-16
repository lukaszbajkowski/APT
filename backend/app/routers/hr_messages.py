"""„Napisz do kadr”: wątki pracownika z kadrami (w aplikacji, bez załączników).

Pracownik zakłada wątek (temat z listy) i dopisuje wiadomości; kadry i administrator odpowiadają i
ustawiają status: new → in_progress → done. Nowa wiadomość pracownika otwiera zamknięty wątek ponownie.
Kadry mogą też same zacząć rozmowę z pracownikiem, który ma aktywne konto (własny temat, status „w toku”).
"""

import re
from collections.abc import Callable
from datetime import datetime, timedelta
from typing import Annotated, Any, Literal

from fastapi import APIRouter, File, Form, HTTPException, Request, UploadFile, status
from fastapi.responses import Response
from pydantic import BaseModel, Field
from sqlalchemy import func, or_, select
from sqlalchemy.orm import object_session

from app import live, mailer, message_files, photos, storage
from app.audit import audit
from app.config import get_settings
from app.deps import Auth, DbSession, StaffAuth, utcnow
from app.emails import Email
from app.models import Employee, HrMessage, HrMessageFile, HrThread, HrThreadMember, Role, VoiceCall
from app.routers.employees import format_number

SUBJECTS = [
    "Dane osobowe (poprawka)",
    "Zatrudnienie i stanowisko",
    "Karta identyfikacyjna",
    "Szkolenia",
    "Dokumenty do podpisu",
    "Dostęp do konta",
    "Inne",
]
Status = Literal["new", "in_progress", "done"]
ARCHIVE_DAYS = 30  # zakończona rozmowa bez ruchu tyle dni trafia do archiwum sama
AUTO_CLOSE_DAYS = 3  # rozmowa „w toku”, w której po odpowiedzi kadr pracownik milczy, zamyka się sama
MAX_OPEN = 10
MAX_PER_HOUR = 10
MAX_RECIPIENTS = 50  # wysyłka do kilku osób (osobno albo wspólna rozmowa)

me_router = APIRouter(prefix="/api/me/messages", tags=["me"])
staff_router = APIRouter(prefix="/api/hr-messages", tags=["hr-messages"])


class MsgFileOut(BaseModel):
    id: int
    name: str
    size: int
    kind: Literal["image", "audio", "file"]
    ext: str = ""
    width: int | None = None
    height: int | None = None


class MessageOut(BaseModel):
    id: int
    files: list[MsgFileOut] = []
    from_staff: bool
    mine: bool = False
    kind: Literal["message", "status", "call"] = "message"
    author_name: str | None = None
    body: str
    # notatka kadr z rozmowy głosowej – tylko dla kadr
    note: str | None = None
    created_at: datetime


class ThreadOut(BaseModel):
    id: int
    subject: str
    status: Status
    created_at: datetime
    updated_at: datetime
    messages: list[MessageOut]
    employee_id: int | None = None
    employee_name: str | None = None
    employee_number: str | None = None
    archived: bool = False
    other_seen_at: datetime | None = None
    # pracownik w grupie: kiedy kadry ostatnio otworzyły rozmowę
    hr_seen_at: datetime | None = None
    is_group: bool = False
    members: list["MemberOut"] = []
    batch_size: int | None = None
    group_name: str | None = None
    icon: str | None = None
    icon_nodes: list | None = None
    photo_version: str | None = None


class MemberOut(BaseModel):
    employee_id: int | None = None
    name: str
    number: str | None = None
    # ostatnie otwarcie rozmowy – „kto jeszcze nie przeczytał” w grupie
    seen_at: datetime | None = None
    me: bool = False
    # kadry: zdjęcie i miejsce pracy – lista uczestników przy rozmowie grupowej
    has_photo: bool = False
    photo_version: str | None = None
    place: str | None = None


class ThreadRow(BaseModel):
    id: int
    subject: str
    status: Status
    updated_at: datetime
    last_from_staff: bool
    preview: str
    unread: bool = False
    unread_count: int = 0
    archived: bool = False
    employee_id: int | None = None
    employee_name: str | None = None
    employee_number: str | None = None
    is_group: bool = False
    member_count: int = 0
    batch_size: int | None = None
    group_name: str | None = None
    icon: str | None = None
    icon_nodes: list | None = None
    photo_version: str | None = None


def _ename(e: Employee) -> str:
    return f"{e.last_name} {e.first_name}"


def _group_label(t: HrThread) -> str:
    if t.group_name:
        return t.group_name
    names = [_ename(m.employee) for m in t.members]
    head = ", ".join(names[:3])
    return f"{head} +{len(names) - 3}" if len(names) > 3 else head


def _member(t: HrThread, eid: int | None) -> HrThreadMember | None:
    return next((m for m in t.members if m.employee_id == eid), None)


def _seen(t: HrThread, staff: bool, eid: int | None = None) -> datetime | None:
    if staff:
        return t.staff_seen_at
    if t.is_group:
        m = _member(t, eid)
        return m.seen_at if m else None
    return t.employee_seen_at


def _set_seen(t: HrThread, staff: bool, eid: int | None, when: datetime) -> None:
    if staff:
        t.staff_seen_at = when
    elif t.is_group:
        m = _member(t, eid)
        if m:
            m.seen_at = when
    else:
        t.employee_seen_at = when


def _is_other(m: HrMessage, staff: bool, uid: int | None) -> bool:
    """Wiadomość drugiej strony: dla kadr – od pracownika; dla pracownika – od kadr albo innego uczestnika."""
    if staff:
        return not m.from_staff
    return m.from_staff or m.author_id != uid


def _author_name(m: HrMessage, staff: bool, t: HrThread) -> str | None:
    if m.from_staff:
        return m.author.full_name if staff and m.author else None
    if t.is_group and m.author and m.author.employee_id:  # w grupie widać, kto z uczestników pisze
        mem = _member(t, m.author.employee_id)
        return _ename(mem.employee) if mem else m.author.full_name
    return None


def _archived(t: HrThread, staff: bool, eid: int | None = None) -> bool:
    if staff:
        return t.staff_archived_at is not None
    if t.is_group:
        m = _member(t, eid)
        return m is not None and m.archived_at is not None
    return t.employee_archived_at is not None


def _photo_version(t: HrThread) -> str | None:
    return t.photo_file.rsplit("_", 1)[-1][:12] if t.photo_file else None


def _out(t: HrThread, staff: bool, uid: int | None = None, eid: int | None = None) -> ThreadOut:
    # notatki kadr do rozmów głosowych z tego wątku: wpis „status:sekundy:id”; starsze wpisy (bez id)
    # dopasowane po czasie zakończenia rozmowy w tym wątku
    notes: dict[int, str] = {}
    sess = object_session(t)
    calls = [m for m in t.messages if m.kind == "call"]
    if staff and calls and sess is not None:
        rows = sess.execute(
            select(VoiceCall.id, VoiceCall.ended_at, VoiceCall.note).where(
                VoiceCall.thread_id == t.id, VoiceCall.note.is_not(None)
            )
        ).all()
        by_id = {r.id: r.note for r in rows}
        for m in calls:
            parts = m.body.split(":")
            if len(parts) == 3 and parts[2].isdigit():
                n = by_id.get(int(parts[2]))
            else:
                n = next(
                    (
                        r.note
                        for r in rows
                        if r.ended_at and abs((r.ended_at - m.created_at).total_seconds()) < 5
                    ),
                    None,
                )
            if n:
                notes[m.id] = n
    others_seen = (
        [m.seen_at for m in t.members if m.employee_id != eid]
        if t.is_group
        else [t.employee_seen_at if staff else t.staff_seen_at]
    )
    if t.is_group and not staff:
        others_seen = [t.staff_seen_at, *others_seen]
    return ThreadOut(
        id=t.id,
        icon=t.icon,
        icon_nodes=t.icon_nodes,
        photo_version=_photo_version(t),
        archived=_archived(t, staff, eid),
        is_group=t.is_group,
        batch_size=t.batch_size if staff else None,
        members=[
            MemberOut(
                employee_id=m.employee_id if staff else None,
                name=_ename(m.employee),
                number=format_number(m.employee.number) if staff else None,
                seen_at=m.seen_at,
                me=not staff and m.employee_id == eid,
                has_photo=staff and m.employee.photo is not None,
                photo_version=str(m.employee.photo.id) if staff and m.employee.photo else None,
                place=" · ".join(
                    x.name for x in (m.employee.position, m.employee.department, m.employee.agency) if x
                )
                or None
                if staff
                else None,
            )
            for m in t.members
        ],
        subject=t.subject,
        status=t.status,  # type: ignore[arg-type]
        created_at=t.created_at,
        updated_at=t.updated_at,
        messages=[
            MessageOut(
                id=m.id,
                from_staff=m.from_staff,
                mine=(m.from_staff if staff else (not m.from_staff and m.author_id == uid)),
                kind=m.kind,  # type: ignore[arg-type]
                author_name=_author_name(m, staff, t),
                body=m.body,
                note=notes.get(m.id),
                created_at=m.created_at,
                files=[
                    MsgFileOut(
                        id=f.id,
                        name=f.original_name,
                        size=f.size,
                        kind="image"
                        if f.content_type.startswith("image/")
                        else "audio"
                        if f.content_type.startswith("audio/")
                        else "file",
                        ext=f.file_name.rsplit(".", 1)[-1],
                        width=f.width,
                        height=f.height,
                    )
                    for f in m.files
                ],
            )
            for m in t.messages
        ],
        employee_id=t.employee_id if staff else None,
        employee_name=(_group_label(t) if t.is_group else _ename(t.employee))
        if staff and (t.is_group or t.employee)
        else None,
        employee_number=format_number(t.employee.number) if staff and t.employee else None,
        # ✓✓: w grupie dopiero, gdy przeczytali wszyscy pozostali (najwcześniejszy odczyt)
        hr_seen_at=t.staff_seen_at if t.is_group and not staff else None,
        group_name=t.group_name,
        other_seen_at=None if not others_seen or None in others_seen else min(others_seen),
    )


def close_stale(db: DbSession) -> int:
    """Zamyka rozmowy, w których po odpowiedzi kadr pracownik milczy od AUTO_CLOSE_DAYS dni."""
    cutoff = utcnow() - timedelta(days=AUTO_CLOSE_DAYS)
    closed = 0
    for t in db.scalars(
        select(HrThread).where(HrThread.status == "in_progress", HrThread.updated_at < cutoff)
    ).unique():
        last = _last(t)
        if not last.from_staff or last.created_at >= cutoff:
            continue
        if t.is_group:  # wspólna rozmowa nie zamyka się sama – kadry kończą ją ręcznie
            continue
        t.status = "done"
        t.messages.append(HrMessage(kind="status", from_staff=True, body="done_auto"))
        audit(
            db,
            None,
            "hr_thread_auto_closed",
            username="system",
            entity_type="employee",
            entity_id=t.employee_id,
            details={"thread": t.id, "days": AUTO_CLOSE_DAYS},
        )
        closed += 1
    if closed:
        db.commit()
    return closed


def auto_archive(db: DbSession) -> int:
    """Zakończone rozmowy bez ruchu od ARCHIVE_DAYS dni trafiają do archiwum obu stron."""
    cutoff = utcnow() - timedelta(days=ARCHIVE_DAYS)
    now = utcnow()
    n = 0
    for t in db.scalars(
        select(HrThread).where(
            HrThread.status == "done",
            HrThread.updated_at < cutoff,
            or_(HrThread.staff_archived_at.is_(None), HrThread.employee_archived_at.is_(None)),
        )
    ).unique():
        t.staff_archived_at = t.staff_archived_at or now
        t.employee_archived_at = t.employee_archived_at or now
        for m in t.members:
            m.archived_at = m.archived_at or now
        audit(
            db,
            None,
            "hr_thread_auto_archived",
            username="system",
            entity_type="employee",
            entity_id=t.employee_id,
            details={"thread": t.id, "days": ARCHIVE_DAYS},
        )
        n += 1
    if n:
        db.commit()
    return n


def _archive(db: DbSession, t: HrThread, staff: bool, on: bool, ctx, request: Request) -> None:
    if on and t.status != "done":
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Archiwizować można tylko zakończone rozmowy."
        )
    if not staff and t.is_group:
        m = _member(t, ctx.user.employee_id)
        if m:
            m.archived_at = utcnow() if on else None
    else:
        setattr(t, "staff_archived_at" if staff else "employee_archived_at", utcnow() if on else None)
    audit(
        db,
        request,
        "hr_thread_archived" if on else "hr_thread_unarchived",
        user=ctx.user,
        entity_type="employee",
        entity_id=t.employee_id,
        details={"thread": t.id, "side": "kadry" if staff else "pracownik"},
    )
    db.commit()


def _last(t: HrThread) -> HrMessage:
    """Ostatnia prawdziwa wiadomość albo rozmowa głosowa (bez zdarzeń zmiany statusu)."""
    return next(m for m in reversed(t.messages) if m.kind in ("message", "call"))


def call_label(body: str) -> str:
    """Wpis rozmowy głosowej („status:sekundy”) jako tekst – podgląd na liście."""
    st, _, rest = body.partition(":")
    secs = rest.partition(":")[0]
    if st == "missed":
        return "Nieodebrana rozmowa"
    if st == "declined":
        return "Rozmowa odrzucona"
    s = int(secs or 0)
    return f"Rozmowa głosowa · {s} s" if s < 60 else f"Rozmowa głosowa · {s // 60} min {s % 60} s"


def _counts(m: HrMessage) -> bool:
    """Liczy się jako nowe: wiadomość albo nieodebrana rozmowa (odebraną się słyszało)."""
    return m.kind == "message" or (m.kind == "call" and m.body.startswith("missed"))


def _change_status(t: HrThread, new: str, user, staff: bool) -> None:
    if t.status != new:
        t.status = new
        if new != "done":  # wznowiona rozmowa wraca do skrzynek obu stron
            t.staff_archived_at = t.employee_archived_at = None
            for m in t.members:
                m.archived_at = None
        t.messages.append(HrMessage(kind="status", from_staff=staff, author_id=user.id, body=new))


def _unread(t: HrThread, staff: bool, uid: int | None = None, eid: int | None = None) -> bool:
    """Ostatnia wiadomość jest od drugiej strony i nie była jeszcze otwarta."""
    last = _last(t)
    seen = _seen(t, staff, eid)
    return _counts(last) and _is_other(last, staff, uid) and (seen is None or seen < last.created_at)


def _unread_count(t: HrThread, staff: bool, uid: int | None = None, eid: int | None = None) -> int:
    """Liczba wiadomości od drugiej strony, których jeszcze nie otwarto."""
    seen = _seen(t, staff, eid)
    return sum(
        1
        for m in t.messages
        if _counts(m) and _is_other(m, staff, uid) and (seen is None or m.created_at > seen)
    )


def _row(t: HrThread, staff: bool, uid: int | None = None, eid: int | None = None) -> ThreadRow:
    last = _last(t)
    return ThreadRow(
        id=t.id,
        subject=t.subject,
        status=t.status,  # type: ignore[arg-type]
        updated_at=t.updated_at,
        last_from_staff=last.from_staff,
        preview=(call_label(last.body) if last.kind == "call" else (last.body or _files_label(last)))[:120],
        unread=_unread(t, staff, uid, eid),
        unread_count=_unread_count(t, staff, uid, eid),
        archived=_archived(t, staff, eid),
        employee_id=t.employee_id if staff else None,
        employee_name=(_group_label(t) if t.is_group else _ename(t.employee))
        if staff and (t.is_group or t.employee)
        else None,
        employee_number=format_number(t.employee.number) if staff and t.employee else None,
        is_group=t.is_group,
        member_count=len(t.members),
        batch_size=t.batch_size if staff else None,
        group_name=t.group_name,
        icon=t.icon,
        icon_nodes=t.icon_nodes,
        photo_version=_photo_version(t),
    )


def _files_label(m: HrMessage) -> str:
    imgs = sum(1 for f in m.files if f.content_type.startswith("image/"))
    voice = sum(1 for f in m.files if f.content_type.startswith("audio/"))
    other = len(m.files) - imgs - voice
    parts = ["Wiadomość głosowa" if voice == 1 else f"Wiadomości głosowe: {voice}"] if voice else []
    if imgs:
        parts.append("Zdjęcie" if imgs == 1 else f"Zdjęcia: {imgs}")
    if other:
        last = next(f for f in reversed(m.files) if not f.content_type.startswith(("image/", "audio/")))
        parts.append(f"Plik: {last.original_name}" if other == 1 else f"Pliki: {other}")
    return ", ".join(parts) or "Załącznik"


async def _read_uploads(files: list[UploadFile] | None) -> list[message_files.Prepared]:
    ups = [f for f in (files or []) if f.filename]
    if len(ups) > message_files.MAX_FILES:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail=f"Najwyżej {message_files.MAX_FILES} plików w wiadomości."
        )
    out = []
    for f in ups:
        raw = await f.read(message_files.MAX_MB * 1024 * 1024 + 1)
        try:
            out.append(message_files.prepare(f.filename or "plik", raw))
        except message_files.FileError as e:
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    return out


def _attach(db: DbSession, t: HrThread, m: HrMessage, prepared: list[message_files.Prepared]) -> None:
    for p in prepared:
        f = HrMessageFile(
            original_name=p.name,
            file_name="tmp",
            content_type=p.content_type,
            size=len(p.data),
            width=p.width,
            height=p.height,
        )
        m.files.append(f)
        db.flush()
        f.file_name = message_files.write(t.id, f.id, p)
        message_files.warm_preview(t.id, f.file_name, f.content_type)


def _file_response(
    db: DbSession, file_id: int, thumb: bool, can: Callable[[HrThread], bool], range_header: str | None = None
) -> Response:
    f = db.get(HrMessageFile, file_id)
    if f is None or not can(f.message.thread):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono pliku.")
    data = message_files.read(f.message.thread_id, f.file_name, thumb and f.content_type.startswith("image/"))
    ctype = "image/jpeg" if thumb and f.content_type.startswith("image/") else f.content_type
    from urllib.parse import quote

    viewable = f.content_type.startswith(("image/", "audio/")) or f.content_type == "application/pdf"
    disp = "inline" if viewable else "attachment"
    headers = {
        "Cache-Control": "private, max-age=3600",
        "Content-Disposition": f"{disp}; filename*=UTF-8''{quote(f.original_name)}",
        "X-Content-Type-Options": "nosniff",
        "Accept-Ranges": "bytes",
    }
    # nagrania: przeglądarki (Safari) odtwarzają tylko przy obsłudze zakresów bajtów
    if range_header and range_header.startswith("bytes="):
        start_s, _, end_s = range_header[6:].split(",")[0].partition("-")
        size = len(data)
        try:
            start = int(start_s) if start_s else max(0, size - int(end_s))
            end = min(int(end_s), size - 1) if end_s and start_s else size - 1
        except ValueError:
            start, end = 0, size - 1
        if start >= size or start > end:
            return Response(status_code=416, headers={"Content-Range": f"bytes */{size}"})
        headers["Content-Range"] = f"bytes {start}-{end}/{size}"
        return Response(data[start : end + 1], status_code=206, media_type=ctype, headers=headers)
    return Response(data, media_type=ctype, headers=headers)


class FilePagesOut(BaseModel):
    pages: int
    signed: bool = False
    title: str


def _msg_file(db: DbSession, file_id: int, can: Callable[[HrThread], bool]) -> HrMessageFile:
    f = db.get(HrMessageFile, file_id)
    if f is None or not can(f.message.thread):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono pliku.")
    return f


def _preview_data(f: HrMessageFile) -> tuple[bytes, str]:
    from app import templating

    try:
        return message_files.preview_source(f.message.thread_id, f.file_name, f.content_type)
    except templating.PdfUnavailable as e:
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Podglądu tego pliku nie da się przygotować – pobierz go.",
        ) from e


def _preview_info(db: DbSession, file_id: int, can: Callable[[HrThread], bool]) -> FilePagesOut:
    from app import preview

    f = _msg_file(db, file_id, can)
    data, ext = _preview_data(f)
    return FilePagesOut(pages=preview.page_count(data, ext), title=f.original_name)


def _preview_page(db: DbSession, file_id: int, page: int, can: Callable[[HrThread], bool]) -> Response:
    from app import preview

    f = _msg_file(db, file_id, can)
    data, ext = _preview_data(f)
    if not 0 <= page < preview.page_count(data, ext):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie ma takiej strony.")
    png = preview.render_page(data, ext, page, "", mark=False)
    # bez znaku wodnego – jak sam plik może zostać w pamięci przeglądarki (szybkie ponowne otwarcie)
    return Response(png, media_type="image/png", headers={"Cache-Control": "private, max-age=3600"})


class FileTextOut(BaseModel):
    title: str
    text: str
    truncated: bool = False


class SheetOut(BaseModel):
    name: str
    rows: list[list[str]]
    more: bool = False


class FileTableOut(BaseModel):
    title: str
    sheets: list[SheetOut]


def _file_text(db: DbSession, file_id: int, can: Callable[[HrThread], bool]) -> FileTextOut:
    f = _msg_file(db, file_id, can)
    if not f.file_name.endswith((".txt", ".csv")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="To nie jest plik tekstowy.")
    raw = message_files.read(f.message.thread_id, f.file_name)
    return FileTextOut(
        title=f.original_name, text=message_files.text_of(raw), truncated=len(raw) > message_files.TEXT_MAX
    )


def _file_table(db: DbSession, file_id: int, can: Callable[[HrThread], bool]) -> FileTableOut:
    from app import templating

    f = _msg_file(db, file_id, can)
    if not f.file_name.endswith((".csv", ".xlsx", ".xls", ".ods")):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="To nie jest arkusz.")
    try:
        sheets = message_files.table_of(f.message.thread_id, f.file_name)
    except (templating.PdfUnavailable, Exception) as e:  # noqa: BLE001 – uszkodzony arkusz: zostaje pobranie
        raise HTTPException(
            status.HTTP_422_UNPROCESSABLE_ENTITY, detail="Tego arkusza nie da się pokazać – pobierz go."
        ) from e
    return FileTableOut(title=f.original_name, sheets=[SheetOut(**x) for x in sheets])


def _employee_id(ctx: Auth) -> int:
    if ctx.user.role != Role.employee or ctx.user.employee_id is None:
        raise HTTPException(status.HTTP_403_FORBIDDEN, detail="Brak uprawnień.")
    return ctx.user.employee_id


def _own_thread(db: DbSession, employee_id: int, thread_id: int) -> HrThread:
    t = db.get(HrThread, thread_id)
    if t is None or (t.employee_id != employee_id and _member(t, employee_id) is None):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono wiadomości.")
    return t


# --- pracownik ----------------------------------------------------------------------------


@me_router.get("/subjects", response_model=list[str])
def subjects(ctx: Auth) -> list[str]:
    _employee_id(ctx)
    return SUBJECTS


@me_router.get("/count")
def my_count(ctx: Auth, db: DbSession) -> dict[str, int]:
    eid = _employee_id(ctx)
    close_stale(db)
    rows = [t for t in _mine(db, eid) if not _archived(t, False, eid)]
    return {"unread": sum(1 for t in rows if _unread(t, False, ctx.user.id, eid))}


@me_router.get("", response_model=list[ThreadRow])
def my_threads(ctx: Auth, db: DbSession, archived: bool = False) -> list[ThreadRow]:
    eid = _employee_id(ctx)
    close_stale(db)
    rows = [t for t in _mine(db, eid) if _archived(t, False, eid) == archived]
    return [_row(t, False, ctx.user.id, eid) for t in rows]


def _mine(db: DbSession, eid: int) -> list[HrThread]:
    """Rozmowy pracownika: własne i grupowe, w których uczestniczy (najnowsze najpierw)."""
    group_ids = select(HrThreadMember.thread_id).where(HrThreadMember.employee_id == eid)
    return list(
        db.scalars(
            select(HrThread)
            .where(or_(HrThread.employee_id == eid, HrThread.id.in_(group_ids)))
            .order_by(HrThread.updated_at.desc())
        ).unique()
    )


@me_router.get("/{thread_id}", response_model=ThreadOut)
def my_thread(thread_id: int, ctx: Auth, db: DbSession) -> ThreadOut:
    eid = _employee_id(ctx)
    t = _own_thread(db, eid, thread_id)
    if _unread(t, False, ctx.user.id, eid):
        _set_seen(t, False, eid, utcnow())
        db.commit()
    return _out(t, False, ctx.user.id, eid)


@me_router.get("/{thread_id}/photo")
def my_group_photo(thread_id: int, ctx: Auth, db: DbSession) -> Response:
    return _photo_response(_own_thread(db, _employee_id(ctx), thread_id))


@me_router.post("/{thread_id}/archive", response_model=ThreadOut)
def my_archive(thread_id: int, ctx: Auth, request: Request, db: DbSession) -> ThreadOut:
    eid = _employee_id(ctx)
    t = _own_thread(db, eid, thread_id)
    _archive(db, t, False, True, ctx, request)
    return _out(t, False, ctx.user.id, eid)


@me_router.post("/{thread_id}/unarchive", response_model=ThreadOut)
def my_unarchive(thread_id: int, ctx: Auth, request: Request, db: DbSession) -> ThreadOut:
    eid = _employee_id(ctx)
    t = _own_thread(db, eid, thread_id)
    _archive(db, t, False, False, ctx, request)
    return _out(t, False, ctx.user.id, eid)


class NewThreadIn(BaseModel):
    subject: str = Field(max_length=80)
    body: str = Field(default="", max_length=2000)


class BodyIn(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    # z kolejki na urządzeniu – drugi raz ta sama wiadomość nie powstaje (patrz _already_sent)
    client_key: str | None = Field(default=None, max_length=40, pattern=r"^[A-Za-z0-9_-]+$")


def _already_sent(t: HrThread, key: str | None, author_id: int) -> bool:
    """Ta osoba wysłała już wiadomość z tym kluczem (połączenie zerwane po zapisie, wysyłka ponowna)."""
    return bool(key) and any(m.client_key == key and m.author_id == author_id for m in t.messages)


def _uid_of(db: DbSession, eid: int) -> int:
    from app.models import User

    return db.scalar(select(User.id).where(User.employee_id == eid)) or -1


def _check_rate(db: DbSession, eid: int) -> None:
    sent = db.scalar(
        select(func.count())
        .select_from(HrMessage)
        .join(HrThread, HrThread.id == HrMessage.thread_id)
        .where(
            or_(HrThread.employee_id == eid, HrMessage.author_id == _uid_of(db, eid)),
            HrMessage.from_staff.is_(False),
            HrMessage.kind == "message",
            HrMessage.created_at > utcnow() - timedelta(hours=1),
        )
    )
    if (sent or 0) >= MAX_PER_HOUR:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, detail="Za dużo wiadomości. Spróbuj za godzinę."
        )


@me_router.post("", response_model=ThreadOut, status_code=status.HTTP_201_CREATED)
def create_thread(body: NewThreadIn, ctx: Auth, request: Request, db: DbSession) -> ThreadOut:
    return _create_thread(body, [], ctx, request, db)


@me_router.post("/with-files", response_model=ThreadOut, status_code=status.HTTP_201_CREATED)
async def create_thread_files(
    ctx: Auth,
    request: Request,
    db: DbSession,
    data: Annotated[str, Form(max_length=4000)],
    files: Annotated[list[UploadFile] | None, File()] = None,
) -> ThreadOut:
    """Nowa rozmowa z plikami w pierwszej wiadomości (formularz: `data` – JSON jak w POST „”)."""
    body = _form_model(NewThreadIn, data)
    return _create_thread(body, await _read_uploads(files), ctx, request, db)


def _form_model(model: type[BaseModel], data: str) -> Any:
    from pydantic import ValidationError

    try:
        return model.model_validate_json(data)
    except ValidationError as e:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_ENTITY, detail=e.errors()) from e


def _create_thread(
    body: NewThreadIn, prepared: list, ctx: Auth, request: Request, db: DbSession
) -> ThreadOut:
    eid = _employee_id(ctx)
    if body.subject not in SUBJECTS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wybierz temat z listy.")
    text = body.body.strip()
    if not text and not prepared:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wpisz treść wiadomości.")
    _check_rate(db, eid)
    open_count = db.scalar(
        select(func.count())
        .select_from(HrThread)
        .where(HrThread.employee_id == eid, HrThread.status != "done")
    )
    if (open_count or 0) >= MAX_OPEN:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Masz za dużo otwartych spraw. Poczekaj na odpowiedź kadr."
        )
    now = utcnow()
    t = HrThread(employee_id=eid, subject=body.subject, status="new", created_at=now, updated_at=now)
    first = HrMessage(from_staff=False, author_id=ctx.user.id, body=text, created_at=now)
    t.messages.append(first)
    db.add(t)
    db.flush()
    _attach(db, t, first, prepared)
    audit(
        db,
        request,
        "hr_thread_created",
        user=ctx.user,
        entity_type="employee",
        entity_id=eid,
        details={"thread": t.id, "subject": t.subject},
    )
    db.commit()
    db.refresh(t)
    _push_staff(db, t.id)
    return _out(t, False, ctx.user.id, eid)


def _my_can(eid: int) -> Callable[[HrThread], bool]:
    return lambda t: t.employee_id == eid or _member(t, eid) is not None


@me_router.get("/files/{file_id}/preview", response_model=FilePagesOut)
def my_file_preview(file_id: int, ctx: Auth, db: DbSession) -> FilePagesOut:
    return _preview_info(db, file_id, _my_can(_employee_id(ctx)))


@me_router.get("/files/{file_id}/preview/page/{page}")
def my_file_page(file_id: int, page: int, ctx: Auth, db: DbSession) -> Response:
    return _preview_page(db, file_id, page, _my_can(_employee_id(ctx)))


@me_router.get("/files/{file_id}/text")
def my_file_text(file_id: int, ctx: Auth, db: DbSession) -> FileTextOut:
    return _file_text(db, file_id, _my_can(_employee_id(ctx)))


@me_router.get("/files/{file_id}/table")
def my_file_table(file_id: int, ctx: Auth, db: DbSession) -> FileTableOut:
    return _file_table(db, file_id, _my_can(_employee_id(ctx)))


@me_router.get("/files/{file_id}")
def my_file(file_id: int, request: Request, ctx: Auth, db: DbSession, thumb: bool = False) -> Response:
    eid = _employee_id(ctx)
    return _file_response(db, file_id, thumb, _my_can(eid), request.headers.get("range"))


@me_router.post("/{thread_id}/files", response_model=ThreadOut)
async def my_reply_files(
    thread_id: int,
    ctx: Auth,
    request: Request,
    db: DbSession,
    body: Annotated[str, Form(max_length=2000)] = "",
    files: Annotated[list[UploadFile] | None, File()] = None,
    client_key: Annotated[str | None, Form(max_length=40, pattern=r"^[A-Za-z0-9_-]+$")] = None,
) -> ThreadOut:
    prepared = await _read_uploads(files)
    return _my_reply(thread_id, body, prepared, ctx, request, db, client_key)


@me_router.post("/{thread_id}/messages", response_model=ThreadOut)
def my_reply(thread_id: int, body: BodyIn, ctx: Auth, request: Request, db: DbSession) -> ThreadOut:
    return _my_reply(thread_id, body.body, [], ctx, request, db, body.client_key)


def _my_reply(
    thread_id: int,
    raw: str,
    prepared: list,
    ctx: Auth,
    request: Request,
    db: DbSession,
    client_key: str | None = None,
) -> ThreadOut:
    eid = _employee_id(ctx)
    t = _own_thread(db, eid, thread_id)
    if _already_sent(t, client_key, ctx.user.id):
        return _out(t, False, ctx.user.id, eid)
    text = raw.strip()
    if not text and not prepared:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wpisz treść wiadomości.")
    _check_rate(db, eid)
    now = utcnow()
    msg = HrMessage(from_staff=False, author_id=ctx.user.id, body=text, created_at=now, client_key=client_key)
    t.messages.append(msg)
    db.flush()
    _attach(db, t, msg, prepared)
    if t.status == "done":
        _change_status(t, "new", ctx.user, False)
    t.updated_at = now
    _set_seen(t, False, eid, now)
    audit(
        db,
        request,
        "hr_message_sent",
        user=ctx.user,
        entity_type="employee",
        entity_id=eid,
        details={"thread": t.id, **({"files": len(prepared)} if prepared else {})},
    )
    db.commit()
    db.refresh(t)
    _push_staff(db, t.id)
    if t.is_group:  # pozostali uczestnicy dostają powiadomienie (bez treści)
        _notify_members(t, skip=eid)
    return _out(t, False, ctx.user.id, eid)


# --- kadry --------------------------------------------------------------------------------


@staff_router.get("/count")
def new_count(ctx: StaffAuth, db: DbSession) -> dict[str, int]:
    close_stale(db)
    n = db.scalar(select(func.count()).select_from(HrThread).where(HrThread.status == "new"))
    rows = db.scalars(
        select(HrThread).where(HrThread.status != "done", HrThread.staff_archived_at.is_(None))
    ).unique()
    return {"new": n or 0, "unread": sum(1 for t in rows if _unread(t, True))}


@staff_router.get("", response_model=list[ThreadRow])
def staff_threads(
    ctx: StaffAuth,
    db: DbSession,
    status_filter: Status | None = None,
    q: str | None = None,
    archived: bool = False,
) -> list[ThreadRow]:
    close_stale(db)
    col = HrThread.staff_archived_at
    stmt = (
        select(HrThread)
        .outerjoin(Employee, Employee.id == HrThread.employee_id)
        .where(col.is_not(None) if archived else col.is_(None))
    )
    if status_filter:
        stmt = stmt.where(HrThread.status == status_filter)
    if q and q.strip():
        like = f"%{q.strip()}%"
        stmt = stmt.where(
            or_(
                Employee.last_name.ilike(like),
                Employee.first_name.ilike(like),
                HrThread.subject.ilike(like),
                HrThread.group_name.ilike(like),
            )
        )
    rows = db.scalars(stmt.order_by(HrThread.updated_at.desc()).limit(300)).unique()
    return [_row(t, True) for t in rows]


def _thread(db: DbSession, thread_id: int) -> HrThread:
    t = db.get(HrThread, thread_id)
    if t is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono wątku.")
    return t


class GroupPickPerson(BaseModel):
    employee_id: int
    name: str
    number: str


class GroupPickOut(BaseModel):
    label: str
    people: list[GroupPickPerson]
    # aktywni pracownicy z grupy bez konta w aplikacji – nie dostaną wiadomości
    without_account: int


@staff_router.get("/group-pick", response_model=GroupPickOut)
def group_pick(
    ctx: StaffAuth,
    db: DbSession,
    agency_id: int | None = None,
    department_id: int | None = None,
    position_id: int | None = None,
) -> GroupPickOut:
    """Odbiorcy z filtra: aktywni pracownicy agencji / wydziału / stanowiska (także razem) z kontem."""
    from app.models import Agency, Department, Position
    from app.routers.broadcasts import TargetIn, _recipients
    from app.routers.passkeys import employee_account

    if not (agency_id or department_id or position_id):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wybierz agencję, wydział lub stanowisko.")
    target = TargetIn(agency_id=agency_id, department_id=department_id, position_id=position_id)
    emps = _recipients(db, target)
    people = [
        GroupPickPerson(employee_id=e.id, name=_ename(e), number=format_number(e.number))
        for e in sorted(emps, key=lambda e: (e.last_name, e.first_name))
        if employee_account(db, e.id) is not None
    ]
    parts = []
    if agency_id and (a := db.get(Agency, agency_id)):
        parts.append(f"Agencja: {a.name}")
    if department_id and (d := db.get(Department, department_id)):
        parts.append(f"Wydział: {d.name}")
    if position_id and (pz := db.get(Position, position_id)):
        parts.append(f"Stanowisko: {pz.name}")
    return GroupPickOut(label=" · ".join(parts), people=people, without_account=len(emps) - len(people))


@staff_router.get("/{thread_id}", response_model=ThreadOut)
def staff_thread(thread_id: int, ctx: StaffAuth, db: DbSession) -> ThreadOut:
    t = _thread(db, thread_id)
    if _unread(t, True):
        t.staff_seen_at = utcnow()
        db.commit()
    return _out(t, True)


@staff_router.get("/files/{file_id}/preview", response_model=FilePagesOut)
def staff_file_preview(file_id: int, ctx: StaffAuth, db: DbSession) -> FilePagesOut:
    return _preview_info(db, file_id, lambda t: True)


@staff_router.get("/files/{file_id}/preview/page/{page}")
def staff_file_page(file_id: int, page: int, ctx: StaffAuth, db: DbSession) -> Response:
    return _preview_page(db, file_id, page, lambda t: True)


@staff_router.get("/files/{file_id}/text")
def staff_file_text(file_id: int, ctx: StaffAuth, db: DbSession) -> FileTextOut:
    return _file_text(db, file_id, lambda t: True)


@staff_router.get("/files/{file_id}/table")
def staff_file_table(file_id: int, ctx: StaffAuth, db: DbSession) -> FileTableOut:
    return _file_table(db, file_id, lambda t: True)


@staff_router.get("/files/{file_id}")
def staff_file(
    file_id: int, request: Request, ctx: StaffAuth, db: DbSession, thumb: bool = False
) -> Response:
    return _file_response(db, file_id, thumb, lambda t: True, request.headers.get("range"))


@staff_router.post("/{thread_id}/files", response_model=ThreadOut)
async def staff_reply_files(
    thread_id: int,
    ctx: StaffAuth,
    request: Request,
    db: DbSession,
    body: Annotated[str, Form(max_length=2000)] = "",
    files: Annotated[list[UploadFile] | None, File()] = None,
    client_key: Annotated[str | None, Form(max_length=40, pattern=r"^[A-Za-z0-9_-]+$")] = None,
) -> ThreadOut:
    prepared = await _read_uploads(files)
    return _staff_reply(thread_id, body, prepared, ctx, request, db, client_key)


@staff_router.post("/{thread_id}/messages", response_model=ThreadOut)
def staff_reply(thread_id: int, body: BodyIn, ctx: StaffAuth, request: Request, db: DbSession) -> ThreadOut:
    return _staff_reply(thread_id, body.body, [], ctx, request, db, body.client_key)


def _staff_reply(
    thread_id: int,
    raw: str,
    prepared: list,
    ctx: StaffAuth,
    request: Request,
    db: DbSession,
    client_key: str | None = None,
) -> ThreadOut:
    t = _thread(db, thread_id)
    if _already_sent(t, client_key, ctx.user.id):
        return _out(t, True)
    text = raw.strip()
    if not text and not prepared:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wpisz treść odpowiedzi.")
    now = utcnow()
    msg = HrMessage(from_staff=True, author_id=ctx.user.id, body=text, created_at=now, client_key=client_key)
    t.messages.append(msg)
    db.flush()
    _attach(db, t, msg, prepared)
    if t.status in ("new", "done"):  # odpowiedź kadr otwiera także zamkniętą rozmowę
        _change_status(t, "in_progress", ctx.user, True)
    t.updated_at = now
    audit(
        db,
        request,
        "hr_message_replied",
        user=ctx.user,
        entity_type="employee",
        entity_id=t.employee_id,
        details={"thread": t.id, **({"files": len(prepared)} if prepared else {})},
    )
    db.commit()
    if t.is_group:
        _notify_members(t)
    else:
        _notify_employee(t)
    db.refresh(t)
    return _out(t, True)


@staff_router.post("/{thread_id}/archive", response_model=ThreadOut)
def staff_archive(thread_id: int, ctx: StaffAuth, request: Request, db: DbSession) -> ThreadOut:
    t = _thread(db, thread_id)
    _archive(db, t, True, True, ctx, request)
    return _out(t, True)


@staff_router.post("/{thread_id}/unarchive", response_model=ThreadOut)
def staff_unarchive(thread_id: int, ctx: StaffAuth, request: Request, db: DbSession) -> ThreadOut:
    t = _thread(db, thread_id)
    _archive(db, t, True, False, ctx, request)
    return _out(t, True)


class StatusIn(BaseModel):
    status: Status


@staff_router.post("/{thread_id}/status", response_model=ThreadOut)
def set_status(thread_id: int, body: StatusIn, ctx: StaffAuth, request: Request, db: DbSession) -> ThreadOut:
    t = _thread(db, thread_id)
    _change_status(t, body.status, ctx.user, True)
    t.updated_at = utcnow()
    audit(
        db,
        request,
        "hr_thread_status",
        user=ctx.user,
        entity_type="employee",
        entity_id=t.employee_id,
        details={"thread": t.id, "status": body.status},
    )
    db.commit()
    db.refresh(t)
    return _out(t, True)


class GroupNameIn(BaseModel):
    # pusta – wraca nazwa z nazwisk uczestników
    name: str = Field(default="", max_length=80)


@staff_router.post("/{thread_id}/name", response_model=ThreadOut)
def set_group_name(
    thread_id: int, body: GroupNameIn, ctx: StaffAuth, request: Request, db: DbSession
) -> ThreadOut:
    t = _thread(db, thread_id)
    if not t.is_group:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nazwę można nadać tylko rozmowie grupowej.")
    t.group_name = body.name.strip() or None
    audit(db, request, "hr_thread_name", user=ctx.user, details={"thread": t.id, "name": t.group_name})
    db.commit()
    db.refresh(t)
    return _out(t, True)


class GroupIconIn(BaseModel):
    # None – ikona domyślna (ludzie); ustawienie ikony usuwa zdjęcie. „t:nazwa” – ikona z katalogu Tabler
    # z kształtem w `nodes` (rysowany przez aplikację, bez wstawiania surowego SVG)
    icon: str | None = Field(default=None, pattern=r"^(t:)?[a-z0-9-]{1,40}$")
    nodes: list[tuple[str, dict[str, str]]] | None = Field(default=None, max_length=30)


SVG_TAGS = {"path", "circle", "rect", "line", "polyline", "polygon", "ellipse"}
SVG_ATTRS = {"d", "cx", "cy", "r", "rx", "ry", "x", "y", "x1", "y1", "x2", "y2", "width", "height", "points"}
SVG_VALUE = re.compile(r"^[0-9a-zA-Z .,\-]{1,3000}$")


def _clean_nodes(icon: str | None, nodes: list[tuple[str, dict[str, str]]] | None) -> list | None:
    if not icon or not icon.startswith("t:"):
        return None
    if not nodes:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Brak kształtu ikony.")
    for tag, attrs in nodes:
        if (
            tag not in SVG_TAGS
            or not set(attrs) <= SVG_ATTRS
            or not all(SVG_VALUE.match(v) for v in attrs.values())
        ):
            raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Nieprawidłowy kształt ikony.")
    return [[tag, dict(attrs)] for tag, attrs in nodes]


def _drop_photo(t: HrThread) -> None:
    if t.photo_file:
        photos.delete(t.photo_file)
        t.photo_file = None


@staff_router.post("/{thread_id}/icon", response_model=ThreadOut)
def set_group_icon(
    thread_id: int, body: GroupIconIn, ctx: StaffAuth, request: Request, db: DbSession
) -> ThreadOut:
    t = _thread(db, thread_id)
    if not t.is_group:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Ikonę można ustawić tylko rozmowie grupowej."
        )
    nodes = _clean_nodes(body.icon, body.nodes)
    _drop_photo(t)
    t.icon = body.icon
    t.icon_nodes = nodes
    audit(db, request, "hr_thread_icon", user=ctx.user, details={"thread": t.id, "icon": t.icon})
    db.commit()
    db.refresh(t)
    live.changed()
    return _out(t, True)


@staff_router.post("/{thread_id}/photo", response_model=ThreadOut)
async def set_group_photo(
    thread_id: int, ctx: StaffAuth, request: Request, db: DbSession, file: Annotated[UploadFile, File()]
) -> ThreadOut:
    t = _thread(db, thread_id)
    if not t.is_group:
        raise HTTPException(
            status.HTTP_400_BAD_REQUEST, detail="Zdjęcie można ustawić tylko rozmowie grupowej."
        )
    limit = get_settings().photo_max_upload_mb * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE,
            detail=f"Plik jest za duży (maks. {get_settings().photo_max_upload_mb} MB).",
        )
    try:
        processed = photos.process_square(raw)
    except photos.PhotoError as exc:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(exc)) from exc
    _drop_photo(t)
    t.photo_file = photos.save_named(f"g{t.id}", processed)
    t.icon = None
    t.icon_nodes = None
    audit(db, request, "hr_thread_icon", user=ctx.user, details={"thread": t.id, "photo": True})
    db.commit()
    db.refresh(t)
    live.changed()
    return _out(t, True)


def _photo_response(t: HrThread) -> Response:
    if not t.photo_file:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak zdjęcia.")
    path = photos.path_for(t.photo_file)
    if not path.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak pliku zdjęcia.")
    return Response(
        storage.read(path), media_type="image/jpeg", headers={"Cache-Control": "private, max-age=86400"}
    )


@staff_router.get("/{thread_id}/photo")
def group_photo(thread_id: int, ctx: StaffAuth, db: DbSession) -> Response:
    return _photo_response(_thread(db, thread_id))


class StaffNewIn(BaseModel):
    employee_id: int | None = None
    employee_ids: list[int] = Field(default_factory=list, max_length=MAX_RECIPIENTS)
    # kilka osób: "separate" – osobna rozmowa z każdym, "group" – jedna wspólna rozmowa
    mode: Literal["separate", "group"] = "separate"
    subject: str = Field(min_length=3, max_length=80)
    body: str = Field(default="", max_length=2000)


MAX_STAFF_PER_HOUR = 30


@staff_router.post("", response_model=ThreadOut, status_code=status.HTTP_201_CREATED)
def staff_start(body: StaffNewIn, ctx: StaffAuth, request: Request, db: DbSession) -> ThreadOut:
    return _staff_start(body, [], ctx, request, db)


@staff_router.post("/with-files", response_model=ThreadOut, status_code=status.HTTP_201_CREATED)
async def staff_start_files(
    ctx: StaffAuth,
    request: Request,
    db: DbSession,
    data: Annotated[str, Form(max_length=4000)],
    files: Annotated[list[UploadFile] | None, File()] = None,
) -> ThreadOut:
    """Jak POST „”, z plikami w pierwszej wiadomości (każda z osobnych rozmów dostaje swoją kopię)."""
    body = _form_model(StaffNewIn, data)
    return _staff_start(body, await _read_uploads(files), ctx, request, db)


def _staff_start(
    body: StaffNewIn, prepared: list, ctx: StaffAuth, request: Request, db: DbSession
) -> ThreadOut:
    """Kadry zaczynają rozmowę z pracownikiem (albo kilkoma) z aktywnym kontem (inaczej jej nie przeczyta).

    Kilka osób: osobne rozmowy z jednej wysyłki (batch_id, odpowiedzi widzą tylko kadry) albo jedna
    wspólna rozmowa grupowa (uczestnicy widzą swoje wiadomości i nazwiska). Zwraca pierwszą / wspólną rozmowę.
    """
    import uuid

    from app.routers.passkeys import employee_account

    ids = list(dict.fromkeys([*([body.employee_id] if body.employee_id else []), *body.employee_ids]))
    if not ids:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wybierz odbiorcę.")
    if len(ids) > MAX_RECIPIENTS:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=f"Najwyżej {MAX_RECIPIENTS} odbiorców naraz.")
    people: list[Employee] = []
    for i in ids:
        e = db.get(Employee, i)
        if e is None:
            raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Nie znaleziono pracownika.")
        if employee_account(db, e.id) is None:
            raise HTTPException(
                status.HTTP_400_BAD_REQUEST,
                detail=(
                    f"{_ename(e)} nie ma aktywnego konta w aplikacji, więc nie przeczyta wiadomości."
                    if len(ids) > 1
                    else "Ten pracownik nie ma aktywnego konta w aplikacji, więc nie przeczyta wiadomości."
                ),
            )
        people.append(e)
    subject, text = body.subject.strip(), body.body.strip()
    if len(subject) < 3 or (not text and not prepared):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail="Wpisz temat i treść wiadomości.")
    sent = db.scalar(
        select(func.count())
        .select_from(HrThread)
        .join(HrMessage, HrMessage.thread_id == HrThread.id)
        .where(
            HrMessage.author_id == ctx.user.id,
            HrMessage.kind == "message",
            HrMessage.created_at > utcnow() - timedelta(hours=1),
        )
    )
    # wysyłka do kilku osób liczy się jak jedna wiadomość (limit chroni przed pomyłkową serią)
    if (sent or 0) >= MAX_STAFF_PER_HOUR:
        raise HTTPException(
            status.HTTP_429_TOO_MANY_REQUESTS, detail="Za dużo wiadomości. Spróbuj za godzinę."
        )
    now = utcnow()
    group = body.mode == "group" and len(people) > 1
    batch = uuid.uuid4().hex if len(people) > 1 and not group else None
    threads: list[HrThread] = []
    for e in [None] if group else people:
        t = HrThread(
            employee_id=e.id if e else None,
            is_group=group,
            batch_id=batch,
            batch_size=len(people) if len(people) > 1 else None,
            subject=subject,
            status="in_progress",
            created_at=now,
            updated_at=now,
            staff_seen_at=now,
        )
        if group:
            t.members = [HrThreadMember(employee_id=p.id) for p in people]
        t.messages.append(HrMessage(from_staff=True, author_id=ctx.user.id, body=text, created_at=now))
        db.add(t)
        threads.append(t)
    db.flush()
    for t in threads:
        _attach(db, t, t.messages[0], prepared)
    for t in threads:
        for p in people if group else [t.employee]:
            audit(
                db,
                request,
                "hr_thread_started_by_staff",
                user=ctx.user,
                entity_type="employee",
                entity_id=p.id,
                details={
                    "thread": t.id,
                    "subject": subject,
                    "number": format_number(p.number),
                    **(
                        {"mode": "group" if group else "separate", "recipients": len(people)}
                        if len(people) > 1
                        else {}
                    ),
                },
            )
    db.commit()
    for t in threads:
        if group:
            _notify_members(t, started=True)
        else:
            _notify_employee(t, started=True)
    first = threads[0]
    db.refresh(first)
    return _out(first, True)


def _push_staff(db: DbSession, thread_id: int | None = None) -> None:
    """Powiadomienie push dla kadr i administratorów (ogólne, bez nazwiska i treści); otwiera tę rozmowę."""
    from app import push
    from app.models import Role, User

    ids = list(db.scalars(select(User.id).where(User.role.in_([Role.admin, Role.hr]), User.is_active)))
    url = f"/wiadomosci?id={thread_id}" if thread_id else "/wiadomosci"
    push.notify_users(db, ids, "Nowa wiadomość od pracownika", "Sprawdź skrzynkę w aplikacji.", url)


def _notify_members(t: HrThread, started: bool = False, skip: int | None = None) -> None:
    """Rozmowa grupowa: powiadomienie push dla uczestników (bez treści i bez nazwisk)."""
    from app import i18n, push
    from app.db import SessionLocal
    from app.models import User

    with SessionLocal() as pdb:
        for m in t.members:
            if m.employee_id == skip:
                continue
            acct = pdb.scalar(select(User).where(User.employee_id == m.employee_id, User.is_active))
            if acct is None:
                continue
            push.notify_users(
                pdb,
                [acct.id],
                i18n.t(pdb, "Wiadomość w rozmowie grupowej", acct.language),
                i18n.t(pdb, "Nowa wiadomość w rozmowie „{subject}”.", acct.language).replace(
                    "{subject}", t.subject
                ),
                f"/moje-konto/wiadomosci?id={t.id}",
            )


def _notify_employee(t: HrThread, started: bool = False) -> None:
    """Krótka wiadomość bez treści odpowiedzi – na potwierdzony e-mail pracownika (jeśli jest)."""
    from app import crypto, i18n, notify, push
    from app.db import SessionLocal
    from app.models import User

    with SessionLocal() as pdb:
        acct = pdb.scalar(select(User).where(User.employee_id == t.employee_id, User.is_active))
        lang = acct.language if acct else None
        if acct:
            push.notify_users(
                pdb,
                [acct.id],
                i18n.t(pdb, "Wiadomość od kadr" if started else "Odpowiedź od kadr", lang),
                i18n.t(
                    pdb,
                    "Kadry napisały do Ciebie." if started else "Kadry odpowiedziały na Twoją wiadomość.",
                    lang,
                ),
                f"/moje-konto/wiadomosci?id={t.id}",
            )
        e = t.employee
        if (
            not e.email_enc
            or e.email_verified_at is None
            or not (mailer.enabled() or mailer.outbox is not None)
        ):
            return
        try:
            to = crypto.decrypt_contact(e.email_enc)
            raw = Email(
                subject=(
                    "Kadry napisały do Ciebie – Identyfikacja pracowników APT"
                    if started
                    else "Kadry odpowiedziały na Twoją wiadomość – Identyfikacja pracowników APT"
                ),
                title="Nowa wiadomość od kadr" if started else "Nowa odpowiedź od kadr",
                greeting="Dzień dobry {first_name},",
                paragraphs=[
                    "kadry napisały do Ciebie w aplikacji. Zaloguj się, aby przeczytać."
                    if started
                    else "kadry odpowiedziały w sprawie „{subject}”. Zaloguj się, aby przeczytać."
                ],
                # przycisk otwiera od razu tę rozmowę (po zalogowaniu)
                button=("Otwórz w aplikacji", notify._for(f"/moje-konto/wiadomosci?id={t.id}", acct)),
            )
            mailer.send(to, i18n.tr_email(pdb, raw, lang, first_name=e.first_name, subject=t.subject))
        except Exception:  # noqa: BLE001 – powiadomienie nie może blokować odpowiedzi
            pass
