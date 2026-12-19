"""Aktualizacje aplikacji „APT Karta” (Android, poza sklepem).

Administrator wgrywa plik .apk w „Stan systemu”; serwer odczytuje z niego numer wersji. Aplikacja na telefonie
pyta o najnowszą wersję i pobiera plik – oba adresy są publiczne (sama aplikacja nie jest tajna).
"""

from __future__ import annotations

import hashlib
import io
import json
import struct
import zipfile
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


def _dir() -> Path:
    d = Path(get_settings().data_dir) / "apk"
    d.mkdir(parents=True, exist_ok=True)
    return d


class AndroidRelease(BaseModel):
    version_code: int | None = None
    version_name: str | None = None
    size: int | None = None
    sha256: str | None = None
    uploaded_at: str | None = None
    # "server" – z aktualizacji serwera (repozytorium), "upload" – wgrana w „Stan systemu”
    source: str | None = None
    url: str | None = None


# wersja wysyłana razem z kodem: trafia na serwer przy zwykłej aktualizacji (update.sh)
BUNDLED = Path(__file__).resolve().parents[2] / "release" / APK_NAME
_bundled_cache: dict[tuple[float, int], AndroidRelease] = {}


def _bundled() -> AndroidRelease | None:
    if not BUNDLED.exists():
        return None
    st = BUNDLED.stat()
    key = (st.st_mtime, st.st_size)
    if key not in _bundled_cache:
        raw = BUNDLED.read_bytes()
        try:
            code, name = apk_version(raw)
        except ValueError:
            return None
        _bundled_cache.clear()
        _bundled_cache[key] = AndroidRelease(
            version_code=code,
            version_name=name,
            size=len(raw),
            sha256=hashlib.sha256(raw).hexdigest(),
            source="server",
        )
    return _bundled_cache[key]


def _uploaded() -> AndroidRelease | None:
    p = _dir() / "android.json"
    if not p.exists() or not (_dir() / APK_NAME).exists():
        return None
    return AndroidRelease(**json.loads(p.read_text()), source="upload")


def _best() -> tuple[AndroidRelease | None, Path | None]:
    b, u = _bundled(), _uploaded()
    if u and (not b or (u.version_code or 0) >= (b.version_code or 0)):
        return u, _dir() / APK_NAME
    if b:
        return b, BUNDLED
    return None, None


def _read_meta() -> AndroidRelease:
    r, _ = _best()
    if r is None:
        return AndroidRelease()
    return r.model_copy(update={"url": f"/api/app-updates/android/{APK_NAME}"})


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
    return _read_meta()


@router.get(f"/android/{APK_NAME}")
def android_download() -> FileResponse:
    _, p = _best()
    if p is None:
        raise HTTPException(status.HTTP_404_NOT_FOUND, detail="Brak wgranej wersji aplikacji.")
    return FileResponse(p, media_type="application/vnd.android.package-archive", filename=APK_NAME)


@router.post("/android", response_model=AndroidRelease)
async def android_upload(
    ctx: AdminAuth, request: Request, db: DbSession, file: Annotated[UploadFile, File()]
) -> AndroidRelease:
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
    old = _read_meta()
    if old.version_code is not None and code < old.version_code:
        raise HTTPException(
            status.HTTP_409_CONFLICT,
            detail=f"Wgrana jest już nowsza wersja ({old.version_name or old.version_code}).",
        )
    d = _dir()
    tmp = d / (APK_NAME + ".tmp")
    tmp.write_bytes(raw)
    tmp.replace(d / APK_NAME)
    meta = {
        "version_code": code,
        "version_name": name,
        "size": len(raw),
        "sha256": hashlib.sha256(raw).hexdigest(),
        "uploaded_at": utcnow().isoformat(),
    }
    (d / "android.json").write_text(json.dumps(meta))
    audit(db, request, "app_release_uploaded", user=ctx.user, details={"version": name, "code": code})
    db.commit()
    return _read_meta()
