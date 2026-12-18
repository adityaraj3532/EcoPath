import json
from pathlib import Path
from math import ceil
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
    seats: list[int] = Field(min_length=8, max_length=8)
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


BUFFER = 5


def solve(s: Scenario):
    if any(not 0 <= n <= 100 for n in s.demand + s.seats) or any(
        not 405 <= n <= 485 for n in s.times
    ):
        raise HTTPException(422, "Invalid seats, demand or pickup time")
    if sum(s.demand) > sum(s.seats):
        raise HTTPException(422, "Insufficient seats. Restore a bus or reduce demand.")
    if not slots.acquire(False):
        raise HTTPException(429, "Solver busy. Retry shortly.")
    try:
        return optimize(s)
    finally:
        slots.release()


def optimize(s):
    nodes = [0] + [i + 1 for i, n in enumerate(s.demand) if n]
    manager = cp.RoutingIndexManager(len(nodes), 8, 0)
    routing = cp.RoutingModel(manager)

    def node(i):
        return nodes[manager.IndexToNode(i)]

    def distance(i, j):
        return round(roads["d"][node(i)][node(j)])

    def duration(i, j):
        return ceil(roads["t"][node(i)][node(j)] * s.traffic) + (120 if node(i) else 0)

    def load(i):
        return s.demand[node(i) - 1] if node(i) else 0

    routing.SetArcCostEvaluatorOfAllVehicles(routing.RegisterTransitCallback(distance))
    if s.vehicle_cost:
        routing.SetFixedCostOfAllVehicles(s.vehicle_cost)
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
    for v in range(8):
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
    params.time_limit.seconds = 3
    solution = routing.SolveWithParameters(params)
    if not solution:
        raise HTTPException(
            422,
            "No feasible plan found within 3 seconds. Try lighter traffic or more capacity.",
        )
    result = []
    for v in range(8):
        i = routing.Start(v)
        path = []
        while True:
            path.append([node(i), solution.Value(clock.CumulVar(i))])
            if routing.IsEnd(i):
                break
            i = solution.Value(routing.NextVar(i))
        result.append(path)
    return result
