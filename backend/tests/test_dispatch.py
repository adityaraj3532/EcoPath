from fastapi.testclient import TestClient
from backend.app.main import app
from backend.app import dispatch

client = TestClient(app)
path = "/api/v1/dispatch"


def headers(key):
    return {"x-dispatch": key}


def post(key, a, **kwargs):
    return client.post(
        path + "/action", json=dict(action=a, **kwargs), headers=headers(key)
    )


def read(key):
    return client.get(path, headers=headers(key))


def test_portals(monkeypatch):
    roster = dict(
        seats=[1] * 8,
        drivers=["D"] * 8,
        pupils=[dict(id=i + 1, name=f"P{i}", grade="5", stop=i) for i in range(2)],
        stops=[dict(id=i, name=f"S{i}", time="07:30", bus=i) for i in range(2)],
    )
    key = client.post(path, json=roster).json()["key"]

    def link(role, id=1):
        return post(key, "invite", role=role, id=id).json()["token"]

    parent = link("parent")
    student = link("student")
    driver = link("driver", 0)
    assert "pupils" not in read(parent).json()
    assert "P1" not in read(student).text
    assert post(parent, "mark", ids=[1], present=True, version=0).status_code == 403
    assert post(student, "gps", lat=28, lng=77).status_code == 403
    assert post(student, "submit", name="A", grade="6A", stop=1).status_code == 200
    assert read(key).json()["pupils"][0]["request"]["name"] == "A"
    assert post(key, "mark", ids=[1], present=True, version=0).status_code == 200
    assert post(driver, "ride", id=1).status_code == 409
    assert post(key, "publish", version=0).status_code == 409
    plan = [[[0, 0], [1, 2700], [0, 3600]]] + [[[0, 0], [0, 0]]] * 7
    assert post(key, "publish", version=1, plan=plan).status_code == 200
    assert post(driver, "ride", id=2).status_code == 409
    assert post(driver, "ride", id=1).status_code == 200
    assert post(key, "mark", ids=[1], version=2).status_code == 409
    assert post(driver, "gps", lat=28, lng=77).status_code == 200
    assert "0" in read(parent).json()["gps"]
    assert not read(link("parent", 2)).json()["gps"]
    assert post(driver, "ride", id=1, status="Arrived at school").status_code == 200
    assert "Arrived at school" in read(parent).text
    monkeypatch.setattr(dispatch, "time", lambda: 9999999999)
    assert not read(parent).json()["gps"]
    link("parent")
    assert read(parent).status_code == 403
    assert post(key, "close").status_code == 200
    assert read(driver).status_code == 403
