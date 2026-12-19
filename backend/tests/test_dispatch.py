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


def ver(key):
    return read(key).json()["version"]


def test_portals(monkeypatch):
    roster = dict(
        seats=[1] * 10,
        drivers=["D"] * 10,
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
    # Everyone rides by default; the admin only records exceptions.
    assert read(key).json()["published"]
    assert post(key, "mark", ids=[2], present=False, version=ver(key)).status_code == 200
    assert post(driver, "ride", id=1).status_code == 409
    assert post(key, "publish", version=0).status_code == 409
    plan = [[[0, 0], [1, 2700], [0, 3600]]] + [[[0, 0], [0, 0]]] * 9
    assert post(key, "publish", version=ver(key), plan=plan).status_code == 200
    assert post(driver, "gps", lat=28, lng=77).status_code == 409
    assert post(driver, "begin").status_code == 200
    assert post(driver, "ride", id=2).status_code == 409
    assert post(driver, "ride", id=1).status_code == 200
    assert post(key, "mark", ids=[1], version=2).status_code == 409
    assert post(driver, "gps", lat=28, lng=77).status_code == 200
    assert read(parent).json()["gps"]["0"]["simulated"] is False
    assert post(driver, "gps", lat=28, lng=77, simulated=True).status_code == 200
    assert read(student).json()["gps"]["0"]["simulated"] is True
    assert post(driver, "stop").status_code == 200
    assert not read(student).json()["gps"]
    assert post(driver, "gps", lat=28, lng=77, accuracy=8).status_code == 200
    assert read(parent).json()["gps"]["0"]["accuracy"] == 8
    assert not read(link("parent", 2)).json()["gps"]
    assert post(driver, "ride", id=1, status="Arrived at school").status_code == 200
    assert "Arrived at school" in read(parent).text
    later = dispatch.time() + 61
    monkeypatch.setattr(dispatch, "time", lambda: later)
    assert not read(parent).json()["gps"]
    link("parent")
    assert read(parent).status_code == 403
    assert post(key, "close").status_code == 200
    assert read(driver).status_code == 403


def test_admin_authorization_and_seats():
    key = client.post(
        path,
        json=dict(
            seats=[2] * 10,
            drivers=["D"] * 10,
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
    assert "Unsafe crossing" in read(parent).json()["child"]["last_review"]["text"]
    uid = request(parent, "drop-off")
    decision["request_id"] = uid
    assert post(key, "review", **decision).status_code == 200
    assert read(child).json()["drop"] == "S1"
    assert read(parent).json()["child"]["last_review"]["text"].startswith("School approved drop-off · S1")
    assert read(parent).json()["child"]["stop"] == 0
    assert post(key, "review", **decision).status_code == 409
    assert post(key, "mark", ids=[1, 2], version=ver(key), present=True).status_code == 200
    assert read(child).json()["metrics"]["available"] == 0
    for action in ("consent", "match"):
        assert post(parent, action).status_code == 422

    uid = request(child, "pickup")
    decision["request_id"] = uid
    assert post(parent, "review", **decision).status_code == 403
    assert post(key, "review", **decision).status_code == 200
    state = read(child).json()
    assert state["child"]["stopTime"] == "07:15"
    assert state["child"]["stop"] == 1
    # The approved change re-plans: both children now share one bus.
    assert state["choices"][1]["available"] == state["metrics"]["available"] == 0
    assert state["bus"]["riders"] == 2
    post(key, "close")


def test_bus_status_stops_and_parent_cancel(monkeypatch):
    now = dispatch.datetime(2026, 12, 18, 21, 59, tzinfo=dispatch.IST)
    monkeypatch.setattr(dispatch, "now_ist", lambda: now)
    roster = dict(
        seats=[2] + [0] * 9,
        drivers=[f"D{n}" for n in range(10)],
        phones=["+91 98100 00000"] * 10,
        pupils=[dict(id=i, name=f"P{i}", grade="5", stop=0) for i in (1, 2)],
        stops=[dict(id=i, name=f"S{i}", time="07:30", bus=i) for i in range(2)],
    )
    key = client.post(path, json=roster).json()["key"]
    parent = post(key, "invite", role="parent", id=1).json()["token"]
    driver = post(key, "invite", role="driver", id=0).json()["token"]
    # Everyone rides by default and the day's plan is published at start.
    assert read(key).json()["published"]
    state = read(parent).json()
    assert state["bus"]["driver"] == "D0" and state["bus"]["phone"]
    assert [s["name"] for s in state["route"]] == ["S0"]

    # Admin sets a later departure; parents see it.
    assert post(parent, "busstatus", id=0).status_code == 403
    assert (
        post(
            key, "busstatus", id=0, bus_status="Scheduled later", departs="07:40"
        ).status_code
        == 200
    )
    assert read(parent).json()["bus"]["departs"] == "07:40"

    student = post(key, "invite", role="student", id=2).json()["token"]
    def report(status):
        return post(parent, "cancel", status=status, pickup_date="2026-12-19")
    assert post(parent, "cancel", status="Absent", pickup_date="2026-12-18").status_code == 409
    assert post(parent, "cancel", status="Absent", pickup_date="2026-02-30").status_code == 409
    assert post(parent, "cancel", status="Absent", pickup_date="2026-12-21").status_code == 200
    assert report("Absent").status_code == 200
    assert read(parent).json()["child"]["status"] == "Waiting"
    assert report("Waiting").status_code == 200
    assert report("Absent").status_code == 200
    admin = read(key).json()
    assert admin["pupils"][0]["leaves"]["2026-12-19"] == "Parent"
    fields = dict(id=1, pickup_date="2026-12-19", version=admin["version"])
    assert post(parent, "attendance", present=True, **fields).status_code == 403
    assert post(key, "attendance", present=True, **fields).status_code == 200
    assert "2026-12-19" not in read(parent).json()["child"]["leaves"]
    assert post(key, "attendance", present=False, **fields).status_code == 200
    assert read(parent).json()["child"]["leaves"]["2026-12-19"] == "Admin"
    assert report("Waiting").status_code == 200
    assert report("Absent").status_code == 200
    now = now.replace(hour=22, minute=0)
    dispatch.nightly_tick()
    assert report("Waiting").status_code == 409
    assert read(parent).json()["child"]["leaves"] == {"2026-12-21": "Parent"}
    assert post(parent, "cancel", status="Absent", pickup_date="2026-12-22").status_code == 200
    assert post(parent, "cancel", status="Waiting", pickup_date="2026-12-22").status_code == 200
    assert read(parent).json()["child"]["status"] == "Absent"
    admin = read(key).json()
    assert admin["published"] and admin["fleet"][0]["riders"] == 1
    assert admin["date"] == "2026-12-19"
    assert admin["plan"][0][-1][1] <= 4200
    stop = read(student).json()["stop"]
    assert "07:20" <= stop["time"] <= "07:40"
    assert stop["time"] in read(driver).json()["notice"]["text"]
    assert "Bus 01" in read(student).json()["child"]["events"][0]["text"]
    now += dispatch.timedelta(hours=9)
    assert read(key).json()["version"] == admin["version"]
    assert read(parent).json()["child"]["status"] == "Absent"

    fields["version"] = admin["version"]
    assert post(key, "attendance", present=True, **fields).status_code == 200
    assert read(parent).json()["child"]["status"] == "Waiting"
    fields["version"] = read(key).json()["version"]
    assert post(key, "attendance", present=False, **fields).status_code == 200
    fields["version"] = read(key).json()["version"]

    # Drivers cannot manually complete or undo stops.
    assert post(driver, "stopdone", stop=0, status="Completed").status_code == 422
    assert post(driver, "begin").status_code == 200
    assert post(key, "attendance", present=True, **fields).status_code == 409
    assert read(key).json()["fleet"][0]["status"] == "On route"
    assert post(driver, "stopdone", stop=0, status="Completed").status_code == 422
    x, y = dispatch.roads["points"][1]
    assert post(driver, "gps", simulated=True, lat=y, lng=x, stop=1).is_success
    assert not read(driver).json()["route"][0]["done"]
    assert post(driver, "gps", simulated=True, lat=y, lng=x, stop=0).is_success
    assert read(parent).json()["route"][0]["done"]
    assert post(driver, "stopdone", stop=0, status="Awaiting").status_code == 422

    assert post(parent, "cancel", status="Absent").status_code == 409
    assert post(parent, "cancel", status="Waiting").status_code == 409
    assert post(driver, "ride", id=2).status_code == 200
    assert post(driver, "ride", id=2, status="Arrived at school").status_code == 200
    assert post(driver, "end").status_code == 200
    assert read(key).json()["fleet"][0]["status"] == "Completed"
    post(key, "close")


def test_adopt_applied_schedule():
    roster = dict(
        seats=[2] * 10,
        drivers=["D"] * 10,
        pupils=[dict(id=i + 1, name=f"P{i}", grade="5", stop=i + 1) for i in range(2)],
        stops=[dict(id=i + 1, name=f"S{i}", time="07:30", bus=i) for i in range(2)],
    )
    key = client.post(path, json=roster).json()["key"]
    driver = post(key, "invite", role="driver", id=1).json()["token"]
    parent = post(key, "invite", role="parent", id=2).json()["token"]
    # Pupil 2 walks to stop 1; Bus 01 goes to maintenance; Bus 02 takes both.
    # Road node n is stop id n - 1.
    plan = [[[0, 0], [0, 0]], [[0, 0], [2, 2760], [0, 3600]]] + [[[0, 0], [0, 0]]] * 8
    bad = [[[0, 0], [0, 0]], [[0, 0], [3, 2760], [0, 3600]]] + [[[0, 0], [0, 0]]] * 8
    assert post(parent, "adopt", version=ver(key), plan=plan).status_code == 403
    assert post(key, "adopt", version=ver(key) - 1, plan=plan, moves=[[2, 1]], down=[0]).status_code == 409
    assert post(key, "adopt", version=ver(key), plan=bad, moves=[[2, 1]], down=[0]).status_code == 409
    # A rejected plan leaves every pupil at their stop.
    assert {p["stop"] for p in read(key).json()["pupils"]} == {1, 2}
    assert post(key, "adopt", version=ver(key), plan=plan, moves=[[2, 1]], down=[0]).status_code == 200
    admin = read(key).json()
    assert admin["fleet"][0]["status"] == "In maintenance"
    assert admin["fleet"][1]["riders"] == 2
    assert admin["usual"]["1"] == "07:31"
    assert admin["replanned"]["reason"] == "schedule applied by admin"
    family = read(parent).json()
    assert family["bus"]["number"] == "Bus 02" and family["stop"]["time"] == "07:31"
    assert family["child"]["events"][0]["text"].startswith(
        "New schedule from school · Bus 02 · 07:31 · S0 · was Bus 0"
    )
    notice = read(driver).json()["notice"]
    assert notice["text"] == "New schedule from school · 1 stops · 2 riders · first pickup 07:31"
    assert post(key, "attendance", id=2, present=False, pickup_date=admin["date"], version=ver(key)).status_code == 200
    assert post(key, "adopt", version=ver(key), plan=plan).status_code == 200
    assert "· 1 rider ·" in read(driver).json()["notice"]["text"]


    # Undo a combined pickup without restoring attendance or losing advance leave.
    assert post(parent, "cancel", pickup_date="2099-01-03", status="Absent").is_success
    assert read(parent).json()["child"]["beforeMerge"] == 2
    assert post(key, "adopt", reset=True, moves=[[2, 2]], version=ver(key), plan=plan).is_success
    child = read(parent).json()["child"]
    assert child["stop"] == 2 and "beforeMerge" not in child
    assert child["status"] == "Absent" and child["leaves"]["2099-01-03"] == "Parent"
    assert read(key).json()["replanned"]["reason"] == "optimization reset"


def test_gps_auto_completion(monkeypatch):
    roster = dict(seats=[2] + [0] * 9, drivers=["Driver"] * 10,
                  pupils=[dict(id=1, name="A", grade="1", stop=0)],
                  stops=[dict(id=0, name="Gate", time="07:30", bus=0)])
    key = client.post(path, json=roster).json()["key"]
    driver = post(key, "invite", role="driver", id=0).json()["token"]
    student = post(key, "invite", role="student", id=1).json()["token"]
    assert post(driver, "begin").status_code == 200
    parent = post(key, "invite", role="parent", id=1).json()["token"]
    assert post(driver, "report", note="Breakdown", delay=5).is_success
    for token in (driver, student, parent):
        assert read(token).json()["metrics"]["incident"]["text"] == "Bus 01 · Breakdown · 5 min delay"
    assert post(driver, "end").status_code == 409
    assert post(driver, "report", note="Service resumed", delay=0).is_success
    assert read(parent).json()["metrics"]["delay"] == 0
    now = dispatch.time()
    monkeypatch.setattr(dispatch, "time", lambda: now)
    x, y = dispatch.roads["points"][1]
    for offset, accuracy, expected in [(0, 90, False), (0, 8, False),
                                       (.002, 8, False), (0, 8, False),
                                       (0, 8, True), (0, 8, True)]:
        now += 5
        assert post(driver, "gps", lat=y + offset, lng=x, accuracy=accuracy).status_code == 200
        assert read(student).json()["route"][0]["done"] is expected
    assert read(key).json()["fleet"][0]["done"] == 1
    assert read(student).json()["child"]["status"] == "Waiting"
    assert post(driver, "ride", id=1, status="Boarded").is_success
    assert post(driver, "end").status_code == 409
    assert post(driver, "ride", id=1, status="Arrived at school").is_success
    assert post(driver, "end").is_success
    assert read(parent).json()["metrics"]["incident"] is None
    post(key, "close")
