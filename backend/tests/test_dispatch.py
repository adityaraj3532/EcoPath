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
    assert (
        post(student, "submit", name="A", grade="6A", stop=1, note="Moved").status_code
        == 200
    )
    assert read(key).json()["pupils"][0]["request"]["name"] == "A"
    assert post(key, "mark", ids=[1], present=True, version=0).status_code == 200
    assert post(driver, "ride", id=1).status_code == 409
    assert post(key, "publish", version=0).status_code == 409
    plan = [[[0, 0], [1, 2700], [0, 3600]]] + [[[0, 0], [0, 0]]] * 7
    assert post(key, "publish", version=1, plan=plan).status_code == 200
    assert post(driver, "gps", lat=28, lng=77).status_code == 409
    assert post(driver, "begin").status_code == 200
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


def test_admin_authorization_and_carpool():
    key = client.post(
        path,
        json=dict(
            seats=[2] * 8,
            drivers=["D"] * 8,
            pupils=[dict(id=i, name=f"Child {i}", grade="6", stop=0) for i in (1, 2)],
            stops=[dict(id=i, name=f"S{i}", time="07:20", bus=i) for i in (0, 1)],
        ),
    ).json()["key"]

    def token(role, n=1):
        return post(key, "invite", role=role, id=n).json()["token"]

    child, parent, other = token("student"), token("parent"), token("parent", 2)
    info = dict(name="Child 1", grade="6", stop=1)

    assert post(child, "submit", note="   ", **info).status_code == 409
    assert (
        post(child, "submit", note="Moved", preferred="25:00", **info).status_code
        == 422
    )
    info.update(note="Moved", preferred="07:15")

    def request(user, target):
        return post(user, "submit", target=target, **info).json()["child"]["request"][
            "uid"
        ]

    uid = request(child, "pickup")
    decision = dict(decision="approve", request_id=uid, checked=True, id=1)
    assert read(key).json()["pupils"][0]["request"]["stage"] == "school"
    assert post(key, "guardian", **decision).status_code == 403
    assert post(other, "guardian", **decision).status_code == 403
    assert post(parent, "guardian", **decision).status_code == 403
    assert read(child).json()["child"]["stop"] == 0
    assert (
        post(key, "review", id=1, decision="reject", request_id=uid).status_code == 409
    )
    assert (
        post(
            key,
            "review",
            id=1,
            decision="reject",
            request_id=uid,
            note="Unsafe crossing",
        ).status_code
        == 200
    )
    assert read(parent).json()["child"]["stop"] == 0
    uid = request(parent, "drop-off")
    decision["request_id"] = uid
    assert post(key, "review", **decision).status_code == 200
    assert read(child).json()["drop"] == "S1"
    assert post(key, "review", **decision).status_code == 409
    assert post(key, "mark", ids=[1, 2], version=0, present=True).status_code == 200
    post(parent, "consent", decision="approve", seats=1)
    post(other, "consent", decision="approve")
    pair = read(parent).json()["child"]["pair"]
    assert "other" not in pair
    assert (
        post(parent, "match", decision="approve", request_id=pair["uid"]).status_code
        == 200
    )
    assert read(child).json()["metrics"]["available"] == 0
    assert (
        post(other, "match", decision="approve", request_id=pair["uid"]).status_code
        == 200
    )
    assert read(child).json()["child"]["shared"]
    assert read(child).json()["metrics"]["available"] == 2
    assert post(parent, "consent", decision="reject").status_code == 200
    assert not read(child).json()["child"]["shared"]

    uid = request(child, "pickup")
    decision["request_id"] = uid
    assert post(parent, "review", **decision).status_code == 403
    assert post(key, "review", **decision).status_code == 200
    state = read(child).json()
    assert state["child"]["stopTime"] == "07:15"
    assert state["child"]["stop"] == 1
    assert state["choices"][1]["available"] == state["metrics"]["available"] == 1
    post(key, "close")
