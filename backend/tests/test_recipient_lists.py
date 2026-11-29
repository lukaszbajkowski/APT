"""Listy odbiorców wiadomości: prywatne / wspólne, listy w listach bez zapętleń, rozwinięcie do osób."""

from fastapi.testclient import TestClient

from app.main import app
from app.models import Role
from tests.conftest import login
from tests.test_accounts import emp, hr  # noqa: F401
from tests.test_me import _second_account


def _other_hr(make_user) -> TestClient:
    make_user("kadry2", Role.hr)
    c = TestClient(app)
    login(c, "kadry2")
    return c


def _put(c, lid, **body):
    return c.put(f"/api/recipient-lists/{lid}", json=body)


def test_lists_private_shared_nested(hr, emp, make_user):  # noqa: F811
    eid2, _ = _second_account(hr)
    a = hr.post("/api/recipient-lists", json={"name": "Zmiana A", "shared": True, "employee_ids": [emp]})
    assert a.status_code == 201, a.text
    a = a.json()
    # osoba bez konta jest liczona, ale nie trafia do rozwinięcia
    assert a["people"] == [] and a["without_account"] == 1
    b = hr.post(
        "/api/recipient-lists",
        json={"name": "Wszystkie zmiany", "shared": True, "employee_ids": [eid2], "list_ids": [a["id"]]},
    ).json()
    assert [p["employee_id"] for p in b["people"]] == [eid2] and b["contains"] == [a["id"]]
    assert {i["kind"] for i in b["items"]} == {"person", "list"}
    # zapętlenie (A ⊂ B, więc B nie może trafić do A) – także wprost do siebie
    r = _put(hr, a["id"], name="Zmiana A", shared=True, list_ids=[b["id"]])
    assert r.status_code == 400 and "zawiera już" in r.json()["detail"]
    r = _put(hr, a["id"], name="Zmiana A", shared=True, list_ids=[a["id"]])
    assert r.status_code == 400
    # lista w wspólnej liście nie może stać się prywatna
    r = _put(hr, a["id"], name="Zmiana A", shared=False, employee_ids=[emp])
    assert r.status_code == 400 and "musi zostać wspólna" in r.json()["detail"]
    # prywatna lista: inny pracownik kadr jej nie widzi i nie może jej użyć
    mine = hr.post("/api/recipient-lists", json={"name": "Moja", "employee_ids": [eid2]}).json()
    other = _other_hr(make_user)
    names = [x["name"] for x in other.get("/api/recipient-lists").json()]
    assert "Moja" not in names and "Wszystkie zmiany" in names
    assert _put(other, mine["id"], name="x", employee_ids=[eid2]).status_code == 404
    # wspólna lista nie może zawierać prywatnej
    r = hr.post("/api/recipient-lists", json={"name": "W", "shared": True, "list_ids": [mine["id"]]})
    assert r.status_code == 400
    # usunięcie listy usuwa ją z list, które ją zawierały
    assert hr.delete(f"/api/recipient-lists/{a['id']}").status_code == 204
    b2 = next(x for x in hr.get("/api/recipient-lists").json() if x["id"] == b["id"])
    assert b2["contains"] == [] and [i["kind"] for i in b2["items"]] == ["person"]


def test_list_sharing_rules(hr, emp, make_user):  # noqa: F811
    eid2, _ = _second_account(hr)
    body = {"name": "Wspólna", "shared": True, "employee_ids": [eid2]}
    shared = hr.post("/api/recipient-lists", json=body).json()
    other = _other_hr(make_user)
    # tylko autor zmienia „kto widzi”
    r = _put(other, shared["id"], name="Wspólna", shared=False, employee_ids=[eid2])
    assert r.status_code == 403
    # cudza prywatna lista zawiera wspólną – wspólna nie może stać się prywatna (tamta straciłaby osoby)
    p = other.post("/api/recipient-lists", json={"name": "Moja", "list_ids": [shared["id"]]})
    assert p.status_code == 201, p.text
    r = _put(hr, shared["id"], name="Wspólna", shared=False, employee_ids=[eid2])
    assert r.status_code == 400 and "innej osoby" in r.json()["detail"]
    # zmiana składu przez kogoś z kadr (bez zmiany „kto widzi”) jest dozwolona
    r = _put(other, shared["id"], name="Wspólna 2", shared=True, employee_ids=[eid2, emp])
    assert r.status_code == 200


def test_lists_need_staff_and_items(hr, emp):  # noqa: F811
    assert hr.post("/api/recipient-lists", json={"name": "Pusta"}).status_code == 400
    assert TestClient(app).get("/api/recipient-lists").status_code == 401
