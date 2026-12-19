"""Aktualizacje aplikacji „APT Karta” (Android, poza sklepem).

Nowa wersja przychodzi z aktualizacją serwera (`backend/release/apt-karta.apk`)
albo jest wgrywana w „Stan systemu”; serwer odczytuje z pliku numer wersji i trzyma
listę wersji. Telefony dostają najnowszą (adresy publiczne – aplikacja nie jest tajna).
Wersja oznaczona jako stabilna zostaje na stałe; pozostałe starsze serwer usuwa
tydzień po pojawieniu się nowszej.
"""

from __future__ import annotations

import hashlib
import io
import json
import struct
import zipfile
from datetime import datetime, timedelta
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, File, HTTPException, Request, UploadFile, status
from fastapi.responses import FileResponse
from pydantic import BaseModel

from app.audit import audit
from app.config import get_settings
from app.deps import AdminAuth, DbSession, utcnow

router = APIRouter(prefix="/api/app-updates", tags=["app-updates"])

MAX_MB = 60
APK_NAME = "apt-karta.apk"
KEEP_DAYS = 7
APK_TYPE = "application/vnd.android.package-archive"
# wersja wysyłana razem z kodem: trafia na serwer przy zwykłej aktualizacji (update.sh)
BUNDLED = Path(__file__).resolve().parents[2] / "release" / APK_NAME


def _dir() -> Path:
    d = Path(get_settings().data_dir) / "apk"
    d.mkdir(parents=True, exist_ok=True)
    return d


class AndroidRelease(BaseModel):
    version_code: int | None = None
    version_name: str | None = None
    size: int | None = None
    sha256: str | None = None
    url: str | None = None


class AndroidVersion(BaseModel):
    version_code: int
    version_name: str
    size: int
    added_at: str
    # "server" – z aktualizacji serwera (repozytorium), "upload" – wgrana w „Stan systemu”
    source: str
    latest: bool = False
    stable: bool = False
    delete_at: str | None = None  # kiedy serwer usunie plik (starsza, nie stabilna)


def _vdir() -> Path:
    d = _dir() / "versions"
    d.mkdir(parents=True, exist_ok=True)
    return d


def _load() -> dict:
    p = _dir() / "versions.json"
    st = json.loads(p.read_text()) if p.exists() else {"versions": [], "stable": None}
    old = _dir() / "android.json"
    if old.exists() and (_dir() / APK_NAME).exists():
        # pierwsza wersja zapisu (jeden plik) – przeniesienie do listy wersji
        m = json.loads(old.read_text())
        if not any(v["version_code"] == m["version_code"] for v in st["versions"]):
            (_dir() / APK_NAME).replace(_vdir() / f"{m['version_code']}.apk")
            st["versions"].append(
                {**m, "added_at": m.get("uploaded_at") or utcnow().isoformat(), "source": "upload"}
            )
        else:
            (_dir() / APK_NAME).unlink()
        old.unlink()
        _save(st)
    return st


def _save(st: dict) -> None:
    p = _dir() / "versions.json"
    tmp = p.with_suffix(".tmp")
    tmp.write_text(json.dumps(st))
    tmp.replace(p)


def _add(st: dict, raw: bytes, code: int, name: str, source: str) -> None:
    (_vdir() / f"{code}.apk").write_bytes(raw)
    st["versions"] = [v for v in st["versions"] if v["version_code"] != code]
    st["versions"].append(
        {
            "version_code": code,
            "version_name": name,
            "size": len(raw),
            "sha256": hashlib.sha256(raw).hexdigest(),
            "added_at": utcnow().isoformat(),
            "source": source,
        }
    )


def _live(st: dict) -> list[dict]:
    return [v for v in st["versions"] if not v.get("deleted_at")]


def _delete_at(st: dict, v: dict) -> datetime | None:
    if v["version_code"] == st.get("stable"):
        return None
    newer = [
        datetime.fromisoformat(n["added_at"]) for n in st["versions"] if n["version_code"] > v["version_code"]
    ]
    return min(newer) + timedelta(days=KEEP_DAYS) if newer else None


def _sync() -> dict:
    """Wersja z repozytorium trafia na listę raz; starsze nie stabilne znikają po tygodniu."""
    st = _load()
    changed = False
    if BUNDLED.exists():
        raw = BUNDLED.read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        if st.get("bundled_sha") != digest:
            st["bundled_sha"] = digest
            changed = True
            try:
                code, name = apk_version(raw)
                if not any(v["version_code"] == code for v in st["versions"]):
                    _add(st, raw, code, name, "server")
            except ValueError:
                pass
    now = utcnow()
    for v in _live(st):
        at = _delete_at(st, v)
        if at and at <= now:
            (_vdir() / f"{v['version_code']}.apk").unlink(missing_ok=True)
            v["deleted_at"] = now.isoformat()
            changed = True
    if changed:
        _save(st)
    return st


def _latest(st: dict) -> dict | None:
    live = _live(st)
    return max(live, key=lambda v: v["version_code"]) if live else None


def _strings(buf: bytes, off: int) -> list[str]:
    _, hsize, _, count, _, flags, start = struct.unpack_from("<HHIIIII", buf, off)
    utf8 = bool(flags & 0x100)
    offs = struct.unpack_from(f"<{count}I", buf, off + hsize)
    out = []
    for o in offs:
        p = off + start + o
        if utf8:
            n = buf[p]
            p += 2 if n & 0x80 else 1
            m = buf[p]
            if m & 0x80:
                m = ((m & 0x7F) << 8) | buf[p + 1]
                p += 2
            else:
                p += 1
            out.append(buf[p : p + m].decode("utf-8", "replace"))
        else:
            n = struct.unpack_from("<H", buf, p)[0]
            p += 2
            if n & 0x8000:
                n = ((n & 0x7FFF) << 16) | struct.unpack_from("<H", buf, p)[0]
                p += 2
            out.append(buf[p : p + n * 2].decode("utf-16-le", "replace"))
    return out


def apk_version(raw: bytes) -> tuple[int, str]:
    """versionCode i versionName z binarnego AndroidManifest.xml."""
    try:
        man = zipfile.ZipFile(io.BytesIO(raw)).read("AndroidManifest.xml")
    except (zipfile.BadZipFile, KeyError) as e:
        raise ValueError("To nie jest plik .apk.") from e
    strings: list[str] = []
    off = 8
    while off + 8 <= len(man):
        ctype, hsize, csize = struct.unpack_from("<HHI", man, off)
        if csize < 8:
            break
        if ctype == 0x0001:
            strings = _strings(man, off)
        elif ctype == 0x0102:
            name = struct.unpack_from("<I", man, off + 20)[0]
            if strings and name < len(strings) and strings[name] == "manifest":
                a_start, a_size, a_count = struct.unpack_from("<HHH", man, off + 24)
                code, vname = None, ""
                for i in range(a_count):
                    a = off + 16 + a_start + i * a_size
                    _, an, raw_v, _, _, dtype, data = struct.unpack_from("<IIIHBBI", man, a)
                    key = strings[an] if an < len(strings) else ""
                    if key == "versionCode" and dtype in (0x10, 0x11):
                        code = data
                    elif key == "versionName":
                        idx = raw_v if raw_v != 0xFFFFFFFF else data
                        vname = strings[idx] if dtype == 0x03 and idx < len(strings) else str(data)
                if code is None:
                    break
                return code, vname
        off += csize
    raise ValueError("Nie udało się odczytać wersji z pliku .apk.")


@router.get("/android", response_model=AndroidRelease)
def android_latest() -> AndroidRelease:
    v = _latest(_sync())
    if v is None:
        return AndroidRelease()
    return AndroidRelease(
        version_code=v["version_code"],
        version_name=v["version_name"],
        size=v["size"],
        sha256=v["sha256"],
        url=f"/api/app-updates/android/{APK_NAME}",
    )


@router.get(f"/android/{APK_NAME}")
def android_download() -> FileResponse:
    v = _latest(_sync())
    if v is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak wgranej wersji aplikacji.")
    return FileResponse(
        _vdir() / f"{v['version_code']}.apk",
        media_type="application/vnd.android.package-archive",
        filename=APK_NAME,
    )


@router.get("/android/versions", response_model=list[AndroidVersion])
def android_versions(ctx: AdminAuth) -> list[AndroidVersion]:
    st = _sync()
    top = _latest(st)
    out = []
    for v in sorted(_live(st), key=lambda v: -v["version_code"]):
        at = _delete_at(st, v)
        out.append(
            AndroidVersion(
                version_code=v["version_code"],
                version_name=v["version_name"],
                size=v["size"],
                added_at=v["added_at"],
                source=v["source"],
                latest=v is top,
                stable=v["version_code"] == st.get("stable"),
                delete_at=at.isoformat() if at else None,
            )
        )
    return out


@router.get("/android/versions/{code}.apk")
def android_version_file(code: int, ctx: AdminAuth) -> FileResponse:
    p = _vdir() / f"{code}.apk"
    if not any(v["version_code"] == code for v in _live(_sync())) or not p.exists():
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Tej wersji nie ma już na serwerze.")
    return FileResponse(
        p, media_type="application/vnd.android.package-archive", filename=f"apt-karta-{code}.apk"
    )


class StableIn(BaseModel):
    version_code: int | None


@router.post("/android/stable", response_model=list[AndroidVersion])
def android_stable(body: StableIn, ctx: AdminAuth, request: Request, db: DbSession) -> list[AndroidVersion]:
    st = _sync()
    if body.version_code is not None and not any(v["version_code"] == body.version_code for v in _live(st)):
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Tej wersji nie ma już na serwerze.")
    st["stable"] = body.version_code
    _save(st)
    audit(db, request, "app_release_stable", user=ctx.user, details={"code": body.version_code})
    db.commit()
    return android_versions(ctx)


@router.post("/android", response_model=list[AndroidVersion])
async def android_upload(
    ctx: AdminAuth, request: Request, db: DbSession, file: Annotated[UploadFile, File()]
) -> list[AndroidVersion]:
    limit = MAX_MB * 1024 * 1024
    raw = await file.read(limit + 1)
    if len(raw) > limit:
        raise HTTPException(
            status.HTTP_413_REQUEST_ENTITY_TOO_LARGE, detail=f"Plik jest za duży (max {MAX_MB} MB)."
        )
    try:
        code, name = apk_version(raw)
    except ValueError as e:
        raise HTTPException(status.HTTP_400_BAD_REQUEST, detail=str(e)) from e
    st = _sync()
    if any(v["version_code"] == code for v in st["versions"]):
        raise HTTPException(status.HTTP_409_CONFLICT, detail=f"Wersja {name or code} jest już na serwerze.")
    top = _latest(st)
    if top and code < top["version_code"]:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Na serwerze jest już nowsza wersja ({top['version_name'] or top['version_code']}).",
        )
    _add(st, raw, code, name, "upload")
    _save(st)
    audit(db, request, "app_release_uploaded", user=ctx.user, details={"version": name, "code": code})
    db.commit()
    return android_versions(ctx)
