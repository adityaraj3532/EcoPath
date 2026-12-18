import json
from pathlib import Path
from math import ceil
from itertools import combinations
from time import monotonic
from threading import BoundedSemaphore
from fastapi import HTTPException
from pydantic import BaseModel, Field
from ortools.constraint_solver import pywrapcp as cp, routing_enums_pb2 as enums

roads = json.loads(
    (Path(__file__).resolve().parents[2] / "data/roads.json").read_text()
)
slots = BoundedSemaphore(2)


class Scenario(BaseModel):
    demand: list[int] = Field(min_length=38, max_length=38)
    seats: list[int] = Field(min_length=10, max_length=10)
    times: list[int] = Field(min_length=38, max_length=38)
    traffic: float = Field(ge=1, le=2.2)
    limit: int = Field(ge=30, le=60)
    # Metres-equivalent charged for every bus that leaves the depot. A positive
    # value makes the solver consolidate pickups onto fewer buses.
    vehicle_cost: int = Field(default=0, ge=0, le=100000)
    # Minutes a pickup may move from its usual time. Daily re-plans keep this
    # small so families see a steady pickup time.
    window: int = Field(default=25, ge=5, le=25)
    # Minute of the day school starts; buses arrive BUFFER minutes earlier.
    school: int = Field(default=480, ge=420, le=540)
    # Each bus's km per litre: the least efficient buses stay in the depot
    # first, and plans are compared by diesel.
    mileage: list[float] | None = Field(default=None, min_length=10, max_length=10)


BUFFER = 5


# Plans already solved, keyed by their scenario. data/plans.json ships plans
# for the demo's everyday scenarios, so opening a portal on a slow host does
# not wait for the solver; other results are remembered while the server runs.
PLANS_FILE = Path(__file__).resolve().parents[2] / "data/plans.json"
plans: dict[str, list] = (
    json.loads(PLANS_FILE.read_text()) if PLANS_FILE.exists() else {}
)
KEEP = 512


def key(s: Scenario) -> str:
    return json.dumps(s.model_dump(), sort_keys=True, separators=(",", ":"))


def solve(s: Scenario):
    known = plans.get(key(s))
    if known is not None:
        return json.loads(json.dumps(known))
    plan = solve_now(s)
    if len(plans) >= KEEP:
        plans.pop(next(iter(plans)))
    plans[key(s)] = json.loads(json.dumps(plan))
    return plan


def solve_now(s: Scenario):
    if any(not 0 <= n <= 100 for n in s.demand + s.seats) or any(
        not 405 <= n <= 485 for n in s.times
    ):
        raise HTTPException(422, "Invalid seats, demand or pickup time")
    if sum(s.demand) > sum(s.seats):
        raise HTTPException(422, "Insufficient seats. Restore a bus or reduce demand.")
    if not slots.acquire(False):
        raise HTTPException(429, "Solver busy. Retry shortly.")
    try:
        plan = optimize(s, MAIN)
        return fewest(s, plan) if s.vehicle_cost else plan
    finally:
        slots.release()


def litres(s, plan):
    km = s.mileage or [6.0] * 10
    return sum(
        sum(roads["d"][a][b] for (a, _), (b, _) in zip(r, r[1:])) / 1000 / km[v]
        for v, r in enumerate(plan)
    )


def buses(plan):
    return sum(len(r) > 2 for r in plan)


def fewest(s, plan):
    """Fewest buses first, then the least diesel.

    Every bus left in the depot saves its whole trip. Try the smallest fleets
    whose seats hold today's riders, most fuel-efficient buses first; at the
    size already reached, try other fleets of that size too, so the least
    efficient buses are the ones that stay in the depot.
    """
    riders = sum(s.demand)
    ready = [v for v in range(10) if s.seats[v]]
    km = s.mileage or [6.0] * 10
    first = tuple(v for v in ready if len(plan[v]) > 2)

    def fleets(k):
        found = [
            f
            for f in combinations(ready, k)
            if sum(s.seats[v] for v in f) >= riders and f != first
        ]
        # Most efficient buses first; among equals, the most spare seats.
        return sorted(
            found,
            key=lambda f: (sum(1 / km[v] for v in f), -sum(s.seats[v] for v in f)),
        )

    start = monotonic()

    def route(fleet):
        """Routes using only this fleet, or None (also once time is up)."""
        if monotonic() - start + EACH > BUDGET:
            return None
        sub = s.model_copy(
            update={"seats": [n if v in fleet else 0 for v, n in enumerate(s.seats)]}
        )
        try:
            tried = optimize(sub, EACH)
        except HTTPException:
            # With only a seat or two to spare the solver can miss every
            # starting plan; let it start with stops left out, then fit them in.
            try:
                tried = optimize(sub, EACH, drop=True)
            except HTTPException:
                return None
        return tried if buses(tried) <= len(fleet) else None

    best = lambda options: min(
        (p for p in options if p), key=lambda p: (buses(p), litres(s, p))
    )
    # Fewer buses: the smallest fleets that seat everyone, efficient first.
    for k in range(1, buses(plan)):
        for fleet in fleets(k)[:PROBES]:
            found = route(fleet)
            if found:
                return best([plan, found])
    # Same number of buses: park the least efficient ones instead.
    return best([plan] + [route(f) for f in fleets(buses(plan))[:FLEETS]])


# Seconds for the first solve and for each other fleet, how many fleets of
# the same size and of smaller sizes are tried, and the most seconds in all.
MAIN, EACH, FLEETS, PROBES, BUDGET = 2, 2, 2, 3, 6


def optimize(s, seconds=3, drop=False):
    nodes = [0] + [i + 1 for i, n in enumerate(s.demand) if n]
    manager = cp.RoutingIndexManager(len(nodes), 10, 0)
    routing = cp.RoutingModel(manager)

    def node(i):
        return nodes[manager.IndexToNode(i)]

    def distance(i, j):
        return round(roads["d"][node(i)][node(j)])

    def duration(i, j):
        return ceil(roads["t"][node(i)][node(j)] * s.traffic) + (120 if node(i) else 0)

    def load(i):
        return s.demand[node(i) - 1] if node(i) else 0

    # Routes are costed by distance: per-bus diesel costs made the search
    # much weaker. Mileage decides which buses stay in the depot (fewest).
    routing.SetArcCostEvaluatorOfAllVehicles(routing.RegisterTransitCallback(distance))
    if s.vehicle_cost:
        routing.SetFixedCostOfAllVehicles(s.vehicle_cost)
    # drop: the search may start by skipping stops at a cost no route
    # outweighs, then fits them in. Tight fleets otherwise find no start.
    if drop:
        for i in range(1, len(nodes)):
            routing.AddDisjunction([manager.NodeToIndex(i)], 10**8)
    routing.AddDimensionWithVehicleCapacity(
        routing.RegisterUnaryTransitCallback(load), 0, s.seats, True, "Seats"
    )
    routing.AddDimension(
        routing.RegisterTransitCallback(duration), 1800, 5400, False, "Time"
    )
    clock = routing.GetDimensionOrDie("Time")
    for i, n in enumerate(nodes[1:], 1):
        target = s.times[n - 1] - 405
        clock.CumulVar(manager.NodeToIndex(i)).SetRange(
            max(0, target - s.window) * 60,
            min(s.school - BUFFER - 405, target + s.window) * 60,
        )
    for v in range(10):
        clock.SetSpanUpperBoundForVehicle(s.limit * 60, v)
        clock.CumulVar(routing.End(v)).SetMax((s.school - BUFFER - 405) * 60)
        routing.AddVariableMaximizedByFinalizer(clock.CumulVar(routing.Start(v)))
    params = cp.DefaultRoutingSearchParameters()
    params.first_solution_strategy = (
        enums.FirstSolutionStrategy.PARALLEL_CHEAPEST_INSERTION
    )
    params.local_search_metaheuristic = (
        enums.LocalSearchMetaheuristic.GUIDED_LOCAL_SEARCH
    )
    params.time_limit.seconds = seconds
    solution = routing.SolveWithParameters(params)
    if solution and drop and any(
        routing.IsStart(i) is False
        and not routing.IsEnd(i)
        and solution.Value(routing.NextVar(i)) == i
        for i in range(routing.Size())
    ):
        solution = None
    if not solution:
        raise HTTPException(
            422,
            "No feasible plan found. Try lighter traffic, more buses or a later school start.",
        )
    result = []
    for v in range(10):
        i = routing.Start(v)
        path = []
        while True:
            path.append([node(i), solution.Value(clock.CumulVar(i))])
            if routing.IsEnd(i):
                break
            i = solution.Value(routing.NextVar(i))
        result.append(path)
    return result
