"""Run with python -m scripts.cache from repository root."""

from scripts.roads import ids, request, root, json
from backend.app.planner import Scenario, solve

baseline = [
    [0] + [i for i, k in enumerate(ids) if k // 100 == b] + [0] for b in range(10)
]
s = Scenario(
    demand=[4 if k < 800 else (6 if k % 100 == 0 else 5) for k in ids[1:]],
    seats=[19, 24, 19, 24, 24, 19, 19, 24, 24, 24],
    times=[440 + 6 * (k % 100) for k in ids[1:]],
    traffic=1,
    limit=60, window=10,
)
seed = solve(Scenario(**s.model_dump(exclude={"vehicle_cost","window"}),vehicle_cost=15000,window=10,mileage=[6,6.2,5.8,6.5,6.3,6,5.7,6.4,6.1,6.2]))
plan=seed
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
