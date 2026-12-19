"""Aktualizacje „APT Karta”: wgranie .apk przez administratora, wersja i pobieranie bez logowania."""

import io
import zipfile
from pathlib import Path

import pytest

from app.config import get_settings

MANIFEST = (Path(__file__).parent / "fixtures" / "AndroidManifest-karta.bin").read_bytes()


def _apk() -> bytes:
    b = io.BytesIO()
    with zipfile.ZipFile(b, "w") as z:
        z.writestr("AndroidManifest.xml", MANIFEST)
    return b.getvalue()


@pytest.fixture(autouse=True)
def _data(tmp_path, monkeypatch):
    from app.routers import app_updates

    monkeypatch.setattr(get_settings(), "data_dir", str(tmp_path))
    monkeypatch.setattr(app_updates, "BUNDLED", tmp_path / "release" / "apt-karta.apk")


URL = "/api/app-updates/android"


def _up(c, data: bytes):
    return c.post(URL, files={"file": ("a.apk", data, "application/octet-stream")})


def test_android_release(admin_client, client, make_user):
    assert client.get("/api/app-updates/android").json()["version_code"] is None
    assert client.get("/api/app-updates/android/apt-karta.apk").status_code == 404
    bad = admin_client.post(
        "/api/app-updates/android", files={"file": ("x.apk", b"nie zip", "application/octet-stream")}
    )
    assert bad.status_code == 400
    r = admin_client.post(
        "/api/app-updates/android", files={"file": ("a.apk", _apk(), "application/octet-stream")}
    )
    assert r.status_code == 200, r.text
    assert r.json()["version_code"] == 1 and r.json()["version_name"] == "1.0"
    pub = client.get("/api/app-updates/android").json()
    assert pub["url"] == "/api/app-updates/android/apt-karta.apk"
    f = client.get(pub["url"])
    assert f.status_code == 200 and f.content == _apk()


def test_android_upload_admin_only(client, make_user):
    from app.models import Role
    from tests.conftest import login

    make_user("kadry", Role.hr)
    login(client, "kadry")
    assert _up(client, _apk()).status_code == 403


def test_android_bundled_with_server_update(tmp_path, client, admin_client):
    """Wersja z repozytorium – bez wgrywania; wgrana ta sama lub nowsza ma pierwszeństwo."""
    (tmp_path / "release").mkdir()
    (tmp_path / "release" / "apt-karta.apk").write_bytes(_apk())
    r = client.get(URL).json()
    assert r["version_code"] == 1 and r["source"] == "server"
    assert client.get(r["url"]).content == _apk()
    assert _up(admin_client, _apk()).json()["source"] == "upload"
