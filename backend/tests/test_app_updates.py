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
    assert r.json()[0]["version_code"] == 1 and r.json()[0]["latest"] is True
    assert _up(admin_client, _apk()).status_code == 409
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
    assert r["version_code"] == 1
    assert client.get(r["url"]).content == _apk()
    assert admin_client.get(URL + "/versions").json()[0]["source"] == "server"


def test_android_stable_and_cleanup(tmp_path, monkeypatch, admin_client, client):
    """Starsze wersje znikają tydzień po nowszej; oznaczona jako stabilna zostaje."""
    import json
    from datetime import timedelta

    from app.deps import utcnow
    from app.routers import app_updates

    monkeypatch.setattr(app_updates, "apk_version", lambda raw: (int(raw[:1]), f"1.{raw[:1].decode()}"))
    for n in (b"1", b"2", b"3"):
        assert _up(admin_client, n).status_code == 200
    assert _up(admin_client, b"2").status_code == 409  # starsza niż najnowsza
    r = admin_client.post(URL + "/stable", json={"version_code": 1}).json()
    assert [v["version_code"] for v in r] == [3, 2, 1]
    assert r[2]["stable"] and r[2]["delete_at"] is None and r[1]["delete_at"]
    # wersje 2 i 3 dodane 10 dni temu – 2 po tygodniu od pojawienia się 3 znika, stabilna 1 zostaje
    p = tmp_path / "apk" / "versions.json"
    st = json.loads(p.read_text())
    for v in st["versions"]:
        if v["version_code"] > 1:
            v["added_at"] = (utcnow() - timedelta(days=10)).isoformat()
    p.write_text(json.dumps(st))
    assert [v["version_code"] for v in admin_client.get(URL + "/versions").json()] == [3, 1]
    assert not (tmp_path / "apk" / "versions" / "2.apk").exists()
    assert admin_client.get(URL + "/versions/1.apk").content == b"1"
    from fastapi.testclient import TestClient

    from app.main import app

    assert TestClient(app).get(URL + "/versions").status_code in (401, 403)
