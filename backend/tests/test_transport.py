from concurrent.futures import ThreadPoolExecutor
import json
from fastapi.testclient import TestClient
from backend.app import main, rides

client = TestClient(main.app)


def test_solver():
    scenario = json.loads((rides.database.parent / "data/replay.json").read_text())[
        "scenario"
    ]
    response = client.post("/api/v1/optimize", json=scenario)
    assert response.status_code == 200
    seen = []
    for r, capacity in zip(response.json(), scenario["seats"]):
        assert r[-1][1] <= 5400 and r[-1][1] - r[0][1] <= 3600
        stops = [n for n, t in r[1:-1]]
        assert sum(scenario["demand"][n - 1] for n in stops) <= capacity
        seen.extend(stops)
    assert sorted(seen) == list(range(1, 39))
    scenario["seats"] = [0] * 8
    assert client.post("/api/v1/optimize", json=scenario).status_code == 422


def test_lock(tmp_path, monkeypatch):
    monkeypatch.setattr(rides, "database", tmp_path / "test.db")
    trip = client.post("/api/v1/returns?capacity=1").json()
    path = "/api/v1/returns/" + trip["id"]

    def reserve(_):
        return client.post(path + "/tickets", json={"seats": 1})

    assert reserve(0).status_code == 409
    checks = dict(expected="School", empty=True, inspected=True, schedule_clear=True)
    assert (
        client.post(
            path + "/transition", json=checks, headers={"x-operator": "wrong"}
        ).status_code
        == 403
    )
    headers = {"x-operator": trip["operator"]}
    assert (
        client.post(
            path + "/transition", json={**checks, "empty": False}, headers=headers
        ).status_code
        == 409
    )
    assert (
        client.post(path + "/transition", json=checks, headers=headers).status_code
        == 200
    )
    with ThreadPoolExecutor(2) as pool:
        responses = list(pool.map(reserve, [1, 2]))
    assert sorted(r.status_code for r in responses) == [200, 409]
    ticket = next(r.json()["ticket"] for r in responses if r.status_code == 200)
    assert (
        client.delete(path + "/tickets", headers={"x-ticket": ticket}).json()[
            "available"
        ]
        == 1
    )


def test_windows_bundle_and_replay():
    from backend.app.preview import app
    from backend.app.planner import roads
    from math import ceil

    page = TestClient(app).get("/")
    assert page.status_code == 200 and "EcoRoute" in page.text
    replay = json.loads((rides.database.parent / "data/replay.json").read_text())
    scenario = replay["scenario"]
    assert sum(scenario["demand"]) == 200
    visited = []
    for cap, route in zip(scenario["seats"], replay["plan"]):
        assert route[0][0] == route[-1][0] == 0
        assert 0 <= route[0][1] <= route[-1][1] <= 5400
        assert route[-1][1] - route[0][1] <= 3600
        assert sum(scenario["demand"][n - 1] for n, t in route[1:-1]) <= cap
        for (a, start), (b, end) in zip(route, route[1:]):
            if a or b:
                assert replay["legs"][f"{a}-{b}"]
            assert end - start >= ceil(roads["t"][a][b]) + (120 if a else 0)
            if b:
                visited.append(b)
                assert abs(end - 60 * (scenario["times"][b - 1] - 405)) <= 1500
    assert sorted(visited) == list(range(1, 39))
