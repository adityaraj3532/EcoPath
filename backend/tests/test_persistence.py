import sqlite3
from fastapi.testclient import TestClient
from backend.app import main, dispatch

API = "/api/v1/dispatch"
ROSTER = dict(
    seats=[20] + [0]*9,
    drivers=[f"Driver {n}" for n in range(10)],
    pupils=[dict(id=n, name=f"Student {n}", grade="1", stop=0) for n in [1,2]],
    stops=[dict(id=0, name="Campus", time="07:25", bus=0)],
    reserve=1,
)


def test_database_reopen_and_revocation(tmp_path):
    with TestClient(main.app) as c:
        assert c.get("/api/v1/health").status_code == 200
        key = c.post(API, json=ROSTER).json()["key"]
        headers = {"x-dispatch": key}
        invite = dict(action="invite",role="student",id=1)
        token = c.post(API+"/action",headers=headers,json=invite).json()["token"]
    db = tmp_path / "dispatch.sqlite3"
    with sqlite3.connect(db) as conn:
        saved = "\n".join(conn.iterdump())
        assert token not in saved and key not in saved
    with TestClient(main.app) as c:
        assert c.get(API,headers={"x-dispatch":token}).json()["child"]["id"] == 1
        assert c.post(API+"/action",headers=headers,json=invite).is_success
        assert c.get(API,headers={"x-dispatch":token}).status_code == 403
        assert c.post(API+"/action",headers=headers,json={"action":"close"}).is_success
        assert c.get(API,headers=headers).status_code == 403


def test_school_subjects_and_scope(monkeypatch):
    # Replace only identity verification and the school mode storage guard.
    monkeypatch.setattr(dispatch, "school_mode", lambda: True)
    profile = dict(school_id="college-a",role="admin")
    main.app.dependency_overrides[dispatch.authorized_school] = lambda: profile.copy()
    h = {"x-dispatch": "school"}
    try:
        with TestClient(main.app) as c:
            assert c.post(API,json=ROSTER).is_success
            assert c.post(API,json=ROSTER).status_code == 409
            assert c.post(API+"/action",headers=h,json=dict(action="invite",role="driver",id=0)).status_code == 403
            profile.update(role="parent",transport_subject=2)
            assert c.get(API,headers=h).json()["child"]["id"] == 2
            assert c.post(API,json=ROSTER).status_code == 403
            assert c.post(API+"/action",headers=h,json=dict(action="close")).status_code == 403
            profile.update(role="student",transport_subject=3)
            assert c.get(API,headers=h).status_code == 403
            profile.update(role="driver",transport_subject=1)
            assert c.get(API,headers=h).json()["bus"]["number"] == "Bus 01"
            profile.update(role="admin",school_id="other-school")
            assert c.get(API,headers=h).status_code == 403
    finally:
        main.app.dependency_overrides.pop(dispatch.authorized_school)


def test_school_without_credentials(monkeypatch):
    monkeypatch.setenv("ECOPATH_MODE", "school")
    c = TestClient(main.app)
    assert c.get(API, headers={"x-dispatch":"school"}).status_code == 401
    assert c.post(API, json=ROSTER).status_code == 401
