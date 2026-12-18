"""Run with python -m scripts.cache from repository root."""

from scripts.roads import ids, request, root, json
from backend.app.planner import Scenario, solve

baseline = [
    [0] + [i for i, k in enumerate(ids) if k // 100 == b] + [0] for b in range(10)
]
s = Scenario(
    demand=[6 if k < 800 else 8 for k in ids[1:]],
    seats=[32, 32, 35, 30, 30, 32, 35, 30, 32, 32],
    times=[440 + 6 * (k % 100) for k in ids[1:]],
    traffic=1,
    limit=60,
)
plan = solve(s)
seed = solve(Scenario(**s.model_dump(exclude={"vehicle_cost","window"}),vehicle_cost=15000,window=15))
(root/"data/seed.json").write_text(json.dumps(dict(plan=seed,demand=s.demand)))
print(plan, flush=True)
cache = dict(scenario=s.model_dump(exclude_unset=True), plan=plan, legs={})
for route in baseline + [[j for j,t in path] for path in seed] + [[j for j, t in path] for path in plan]:
    if len(route) < 3 or all(f"{a}-{b}" in cache["legs"] for a,b in zip(route,route[1:])):
        continue
    trip = request("route", route, "overview=false&steps=true&geometries=geojson")[
        "routes"
    ][0]
    for a, b, leg in zip(route, route[1:], trip["legs"]):
        cache["legs"][f"{a}-{b}"] = [
            [round(y, 5), round(x, 5)]
            for step in leg["steps"]
            for x, y in step["geometry"]["coordinates"][:-1]
        ] + [leg["steps"][-1]["geometry"]["coordinates"][-1][::-1]]
    (root / "data/replay.json").write_text(json.dumps(cache, separators=(",", ":")))
