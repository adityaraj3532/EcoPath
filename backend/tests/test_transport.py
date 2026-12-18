from pathlib import Path
import json
from fastapi.testclient import TestClient
from backend.app import main

client = TestClient(main.app)


def test_solver():
    scenario = json.loads(
        (Path(__file__).resolve().parents[2] / "data/replay.json").read_text()
    )["scenario"]
    response = client.post("/api/v1/optimize", json=scenario)
    assert response.status_code == 200
    seen = []
    for r, capacity in zip(response.json(), scenario["seats"]):
        assert r[-1][1] <= 5400 and r[-1][1] - r[0][1] <= 3600
        stops = [n for n, t in r[1:-1]]
        assert sum(scenario["demand"][n - 1] for n in stops) <= capacity
        seen.extend(stops)
    assert sorted(seen) == list(range(1, 39))
    scenario["seats"] = [0] * 10
    assert client.post("/api/v1/optimize", json=scenario).status_code == 422


def test_school_only():
    assert client.post("/api/v1/returns").status_code == 404
    assert not any("returns" in path for path in main.app.openapi()["paths"])


def test_windows_bundle_and_replay():
    from backend.app.preview import app
    from backend.app.planner import roads
    from math import ceil

    page = TestClient(app).get("/")
    assert page.status_code == 200 and "EcoPath" in page.text
    replay = json.loads(
        (Path(__file__).resolve().parents[2] / "data/replay.json").read_text()
    )
    scenario = replay["scenario"]
    assert sum(scenario["demand"]) == 160
    active = [i for i,r in enumerate(replay["plan"]) if len(r)>2]
    assert len(active) == 7
    assert sum(scenario["seats"][i]+1 for i in active) == 170
    visited = []
    for cap, route in zip(scenario["seats"], replay["plan"]):
        assert route[0][0] == route[-1][0] == 0
        assert 0 <= route[0][1] <= route[-1][1] <= 4200
        assert route[-1][1] - route[0][1] <= 3600
        assert sum(scenario["demand"][n - 1] for n, t in route[1:-1]) <= cap
        for (a, start), (b, end) in zip(route, route[1:]):
            if a or b:
                assert replay["legs"][f"{a}-{b}"]
            assert end - start >= ceil(roads["t"][a][b]) + (120 if a else 0)
            if b:
                visited.append(b)
                assert abs(end - 60 * (scenario["times"][b - 1] - 405)) <= 600
    assert sorted(visited) == list(range(1, 39))


def test_fewer_buses():
    from backend.app.planner import Scenario, optimize

    replay = json.loads(Path("data/replay.json").read_text())["scenario"]
    replay["demand"] = [n * 3 // 4 for n in replay["demand"]]
    used = lambda plan: sum(len(r) > 2 for r in plan)
    base = optimize(Scenario(**replay))
    lean = optimize(Scenario(**replay, vehicle_cost=15000))
    assert used(lean) <= used(base)
