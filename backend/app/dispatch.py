"""Short-lived, invitation-only transport drills. No anonymous roster lookup."""

from datetime import datetime, timezone, timedelta
from math import ceil
from .planner import roads
from threading import RLock
from secrets import token_urlsafe
from typing import Literal
from time import time
from fastapi import APIRouter, Header, HTTPException, Response
from pydantic import BaseModel, Field, ConfigDict

router = APIRouter(prefix="/api/v1/dispatch")
lock = RLock()
sessions = {}
IST = timezone(timedelta(hours=5, minutes=30))


class Model(BaseModel):
    model_config = ConfigDict(str_strip_whitespace=True)


class Child(Model):
    id: int = Field(gt=0)
    name: str = Field(min_length=1, max_length=60)
    grade: str = Field(min_length=1, max_length=12)
    stop: int


class Stop(Model):
    id: int
    name: str = Field(min_length=1, max_length=60)
    time: str = Field(pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    bus: int = Field(ge=0, lt=8)


class Roster(Model):
    mileage: list[float] = Field(
        default_factory=lambda: [6.0] * 8, min_length=8, max_length=8
    )
    pupils: list[Child] = Field(max_length=800)
    stops: list[Stop] = Field(max_length=200)
    seats: list[int] = Field(min_length=8, max_length=8)
    drivers: list[str] = Field(min_length=8, max_length=8)
    phones: list[str] = Field(
        default_factory=lambda: [""] * 8, min_length=8, max_length=8
    )


class Command(Model):
    action: Literal[
        "invite",
        "mark",
        "publish",
        "submit",
        "gps",
        "stop",
        "ride",
        "review",
        "close",
        "guardian",
        "begin",
        "end",
        "report",
        "cancel",
        "busstatus",
        "stopdone",
    ]
    role: Literal["student", "parent", "driver"] = "parent"
    id: int = 0
    ids: list[int] = Field(default_factory=list, max_length=800)
    present: bool = False
    decision: Literal["approve", "reject"] | None = None
    target: Literal["pickup", "drop-off"] = "pickup"
    preferred: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    request_id: str = ""
    checked: bool = False
    delay: int = Field(default=0, ge=0, le=120)
    version: int = -1
    plan: list[list[tuple[int, int]]] = Field(default_factory=list, max_length=8)
    name: str = Field(default="", max_length=60)
    grade: str = Field(default="", max_length=12)
    note: str = Field(default="", max_length=120)
    stop: int = -1
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    status: Literal[
        "Boarded", "Arrived at school", "Absent", "Waiting", "Completed", "Awaiting"
    ] = "Boarded"
    bus_status: Literal["Scheduled", "On route", "Scheduled later"] = "Scheduled"
    departs: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


def today():
    return datetime.now(IST).date().isoformat()


def require(test, message="Invalid dispatch operation", code=409):
    if not test:
        raise HTTPException(code, message)


def prune():
    for token, state in list(sessions.items()):
        if state["date"] != today():
            del sessions[token]


def resolve(key):
    prune()
    for owner, d in sessions.items():
        if owner == key:
            return d, "admin", 0
        if key in d["links"]:
            return d, *d["links"][key]
    raise HTTPException(
        403, "Link expired or revoked. Ask the administrator for a new link."
    )


def verified_stops(d, plan):
    """Recheck ordered stop coverage and drive time against the server matrix."""
    require(len(plan) == 8, "Expected eight vehicle slots")
    changes = {}
    for bus, path in enumerate(plan):
        require(2 <= len(path) <= 40 and path[0][0] == path[-1][0] == 0)
        require(
            0 <= path[0][1] <= path[-1][1] <= 5400 and path[-1][1] - path[0][1] <= 3600
        )
        for j, ((a, start), (b, end)) in enumerate(zip(path, path[1:])):
            require(0 <= b < len(roads["ids"]))
            require(
                end - start >= ceil(roads["t"][a][b]) + (120 if a else 0),
                "Travel time conflict",
            )
            if not b:
                require(j == len(path) - 2)
                continue
            k = roads["ids"][b]
            require(k in d["stops"] and k not in changes)
            stop = d["stops"][k]
            h, m = map(int, stop["time"].split(":"))
            require(
                end <= 4800 and abs(end - (60 * h + m - 405) * 60) <= 1500,
                "Outside pickup window",
            )
            hour, minute = divmod(405 + end // 60, 60)
            changes[k] = dict(stop, bus=bus, time=f"{hour:02}:{minute:02}")
    return changes


def log(p, message):
    p["events"] = [{"at": int(time() * 1000), "text": message}] + p["events"][:49]


def assignment(d, p):
    return d["stops"][p["stop"]]


def bus_rider(p):
    return p["present"]


def routed(p):
    """Present and not cancelled: the pupils a new plan has to pick up."""
    return p["present"] and p["status"] != "Absent"


def route_stops(d, bus):
    if d["published"]:
        used = set(d["planned"][bus])
    else:
        used = {p["stop"] for p in riders(d, bus) if routed(p)}
    stops = [s for s in d["stops"].values() if s["bus"] == bus and s["id"] in used]
    return sorted(stops, key=lambda s: s["time"])


def bus_info(d, bus):
    group = riders(d, bus)
    return dict(
        id=bus,
        number=f"Bus {bus + 1:02}",
        driver=d["drivers"][bus],
        phone=d["phones"][bus],
        seats=d["seats"][bus],
        status=d["status"][bus],
        departs=d["departs"][bus],
        trip=d["trips"][bus],
        delay=d["delays"][bus],
        stops=len(route_stops(d, bus)),
        done=len(d["done"][bus]),
        riders=sum(p["status"] != "Absent" for p in group),
        onboard=sum(p["status"] == "Boarded" for p in group),
    )


def route(d, bus):
    group = riders(d, bus)
    return [
        dict(
            s,
            done=s["id"] in d["done"][bus],
            waiting=sum(p["stop"] == s["id"] and p["status"] == "Waiting" for p in group),
            boarded=sum(
                p["stop"] == s["id"] and p["status"] in ("Boarded", "Arrived at school")
                for p in group
            ),
        )
        for s in route_stops(d, bus)
    ]


def riders(d, bus):
    return [
        p
        for p in d["pupils"].values()
        if bus_rider(p) and assignment(d, p)["bus"] == bus
    ]


def metrics(d, bus):
    group = riders(d, bus)
    reserved = [p for p in group if p["status"] in ["Waiting", "Boarded"]]
    cap = d["seats"][bus]
    segments = []
    onboard = 0
    for stop in sorted(d["stops"].values(), key=lambda s: s["time"]):
        count = sum(p["stop"] == stop["id"] for p in reserved)
        if count:
            onboard += count
            segments.append(dict(name=stop["name"], available=cap - onboard))
    return dict(
        trip=d["trips"][bus],
        delay=d["delays"][bus],
        capacity=cap,
        available=cap - len(reserved),
        onboard=sum(p["status"] == "Boarded" for p in group),
        segments=segments,
    )


def view(d, role, i):
    d["gps"] = {k: v for k, v in d["gps"].items() if time() * 1000 - v["at"] < 60000}
    base = dict(
        date=d["date"], role=role, id=i, version=d["version"], published=d["published"]
    )
    if role == "admin":
        return dict(
            base,
            pupils=list(d["pupils"].values()),
            stops=list(d["stops"].values()),
            gps=d["gps"],
            drivers=d["drivers"],
            trips=d["trips"],
            audit=d["audit"][:100],
            fleet=[bus_info(d, n) for n in range(8)],
            routes=[route(d, n) for n in range(8)],
        )
    if role == "driver":
        pupils = [
            {k: p[k] for k in ("id", "name", "stop", "status")}
            for p in d["pupils"].values()
            if bus_rider(p) and assignment(d, p)["bus"] == i
        ]
        return dict(
            base,
            pupils=pupils,
            metrics=metrics(d, i),
            stops=[
                s
                for s in d["stops"].values()
                if s["bus"] == i and any(p["stop"] == s["id"] for p in pupils)
            ],
            gps={i: d["gps"][i]} if i in d["gps"] else {},
            bus=bus_info(d, i),
            route=route(d, i),
        )
    p = d["pupils"][i]
    stop = assignment(d, p)
    bus = stop["bus"]
    availability = [metrics(d, n)["available"] for n in range(8)]
    choices = [dict(s, available=availability[s["bus"]]) for s in d["stops"].values()]
    return dict(
        base,
        child=p,
        drop=d["stops"][p["drop"]]["name"],
        metrics={**metrics(d, bus), "segments": []},
        choices=choices,
        stop=stop,
        driver=d["drivers"][bus],
        gps={bus: d["gps"][bus]} if bus_rider(p) and bus in d["gps"] else {},
        bus=bus_info(d, bus),
        route=route(d, bus),
    )


@router.post("")
def start(body: Roster):
    with lock:
        prune()
        require(len(sessions) < 100, "Demo capacity reached", 429)
        stops = {s.id: s.model_dump() for s in body.stops}
        pupils = {
            p.id: dict(p.model_dump(), present=False, status="Waiting", events=[])
            for p in body.pupils
        }
        require(
            len(stops) == len(body.stops)
            and len(pupils) == len(body.pupils)
            and all(p["stop"] in stops for p in pupils.values())
        )
        require(all(0 < m <= 50 for m in body.mileage))
        require(all(0 <= s <= 100 for s in body.seats))
        for p in pupils.values():
            p["drop"] = p["stop"]
        key = token_urlsafe(32)
        sessions[key] = dict(
            date=today(),
            pupils=pupils,
            stops=stops,
            seats=body.seats,
            mileage=body.mileage,
            drivers=body.drivers,
            phones=body.phones,
            status=["Scheduled" if n else "Not in service" for n in body.seats],
            departs=[""] * 8,
            done=[[] for _ in range(8)],
            planned=[[] for _ in range(8)],
            gps={},
            links={},
            trips=["Ready"] * 8,
            delays=[0] * 8,
            audit=[],
            version=0,
            published=False,
        )
        return dict(view(sessions[key], "admin", 0), key=key)


@router.get("")
def read(response: Response, x_dispatch: str = Header()):
    response.headers["Cache-Control"] = "no-store"
    with lock:
        return view(*resolve(x_dispatch))


@router.post("/action")
def act(cmd: Command, x_dispatch: str = Header()):
    with lock:
        d, role, i = resolve(x_dispatch)
        a = cmd.action
        allowed = {
            "admin": ["invite", "mark", "publish", "review", "close", "busstatus"],
            "driver": ["gps", "stop", "ride", "begin", "end", "report", "stopdone"],
            "student": ["submit"],
            "parent": ["submit", "cancel"],
        }
        require(a in allowed[role], "Permission denied", 403)
        people = d["pupils"]
        if a == "close":
            del sessions[x_dispatch]
            return {}
        if a == "invite":
            require(
                0 <= cmd.id < 8 and d["seats"][cmd.id] > 0
                if cmd.role == "driver"
                else cmd.id in people
            )
            pair = (cmd.role, cmd.id)
            for k, v in list(d["links"].items()):
                if v == pair:
                    del d["links"][k]
            token = token_urlsafe(32)
            d["links"][token] = pair
            return {"token": token}
        if a in ("submit", "review"):
            p = people.get(cmd.id if role == "admin" else i)
            require(p is not None)
            if a == "submit":
                require(not p.get("request"), "Complete the existing request first.")
                require(cmd.name and cmd.grade and cmd.stop in d["stops"])
                require(
                    role != "student" or cmd.note.strip(),
                    "Enter a reason for the change.",
                )
                req = dict(
                    preferred=cmd.preferred,
                    uid=token_urlsafe(12),
                    name=cmd.name,
                    grade=cmd.grade,
                    note=cmd.note,
                    stop=cmd.stop,
                    target=cmd.target,
                    stage="school",
                    origin=role,
                )
                p["request"] = req
                text = f"{role.title()} requested {cmd.target} at {d['stops'][cmd.stop]['name']} · awaiting {req['stage']}"
            else:
                req = p.get("request")
                require(
                    req
                    and req["uid"] == cmd.request_id
                    and req["stage"] == "school"
                    and cmd.decision,
                    "Request no longer awaits your decision.",
                )
                if cmd.decision == "reject":
                    require(cmd.note, "Provide a rejection reason.")
                    text = f"{role.title()} rejected {req['target']}: {cmd.note}"
                    del p["request"]
                else:
                    require(
                        cmd.checked and req["stop"] in roads["ids"][1:],
                        "Check route, timing and stop safety first.",
                    )
                    require(
                        all(t == "Ready" for t in d["trips"]),
                        "Changes locked after trip start.",
                    )
                    field = "stop" if req["target"] == "pickup" else "drop"
                    dest = d["stops"][req["stop"]]
                    bus = dest["bus"]
                    count = sum(
                        q != p and d["stops"][q[field]]["bus"] == bus
                        for q in people.values()
                    )
                    require(
                        count < d["seats"][bus], "No available seats for that stop."
                    )
                    p.update(name=req["name"], grade=req["grade"])
                    p[field] = req["stop"]
                    p[field + "Time"] = req["preferred"]
                    if field == "stop":
                        d["published"] = False
                        d["version"] += 1
                    text = f"School approved {req['target']} · {dest['name']}"
                    if req["preferred"]:
                        text += " · preferred " + req["preferred"]
                    del p["request"]
            log(p, text)
            d["audit"].insert(
                0,
                dict(
                    child=p["id"],
                    request=req["uid"],
                    role=role,
                    text=text,
                    at=int(time() * 1000),
                ),
            )
        if a == "cancel":
            p = people[i]
            require(p["present"], "Not on today's bus roster.")
            bus = assignment(d, p)["bus"]
            if cmd.status == "Absent":
                require(
                    p["status"] == "Waiting" and d["trips"][bus] != "Completed",
                    "The ride can only be cancelled before the student boards.",
                )
                p["status"] = "Absent"
                p["cancelled"] = True
                if not d["published"]:
                    d["version"] += 1
                text = "Parent cancelled today's ride · student absent"
            else:
                require(
                    p["status"] == "Absent" and "cancelled" in p,
                    "Only a ride cancelled by a parent can be restored.",
                )
                require(d["trips"][bus] == "Ready", "The trip has already started.")
                del p["cancelled"]
                covered = d["published"] and p["stop"] in d["planned"][bus]
                seated = sum(routed(q) for q in riders(d, bus)) < d["seats"][bus]
                p["status"] = "Waiting"
                if not (covered and seated):
                    # Stop missing from the published plan or bus full: re-plan.
                    d["published"] = False
                    d["version"] += 1
                text = "Parent restored today's ride"
            log(p, text)
            d["audit"].insert(0, dict(child=p["id"], text=text, at=int(time() * 1000)))
        if a == "busstatus":
            require(0 <= cmd.id < 8 and d["seats"][cmd.id] > 0, "Bus not in service.")
            require(d["trips"][cmd.id] != "Completed", "Trip already completed.")
            d["status"][cmd.id] = cmd.bus_status
            d["departs"][cmd.id] = cmd.departs or ""
            text = f"Bus {cmd.id + 1:02} · {cmd.bus_status}"
            if cmd.departs:
                text += " · departs " + cmd.departs
            for child in riders(d, cmd.id):
                log(child, text)
            d["audit"].insert(0, dict(text=text, at=int(time() * 1000)))
        if a in ("begin", "end", "report", "ride", "gps", "stopdone"):
            group = riders(d, i)
            if a == "begin":
                require(
                    d["published"] and group and d["trips"][i] == "Ready",
                    "Publish a route with passengers first.",
                )
                d["trips"][i] = "Active"
                d["status"][i] = "On route"
                d["done"][i] = []
                for child in group:
                    log(child, "Bus trip started")
            else:
                require(d["trips"][i] == "Active", "Trip is not active.")
            if a == "end":
                require(
                    all(p["status"] in ("Absent", "Arrived at school") for p in group),
                    "Account for all students before ending the trip.",
                )
                d["trips"][i] = "Completed"
                d["status"][i] = "Completed"
                d["gps"].pop(i, None)
                for child in group:
                    log(child, "Trip completed · GPS stopped")
            if a == "report":
                require(cmd.note)
                d["delays"][i] = cmd.delay
                for child in group:
                    log(child, f"{cmd.note} · {cmd.delay} min delay")
                d["audit"].insert(
                    0,
                    dict(
                        text=f"Bus {i+1}: {cmd.note} · {cmd.delay} min",
                        at=int(time() * 1000),
                    ),
                )
        if a == "stopdone":
            stop = next((s for s in route_stops(d, i) if s["id"] == cmd.stop), None)
            require(stop, "Stop is not on this bus route.")
            done = d["done"][i]
            if cmd.status == "Completed":
                require(cmd.stop not in done, "Stop already completed.")
                done.append(cmd.stop)
                for child in group:
                    if child["stop"] == cmd.stop:
                        log(child, f"Bus {i + 1:02} reached {stop['name']}")
            else:
                require(cmd.stop in done, "Stop is already awaiting.")
                done.remove(cmd.stop)
        if a in ["mark", "publish"]:
            require(
                cmd.version == d["version"],
                "Attendance changed. Refresh and solve again.",
            )
            require(
                all(t == "Ready" for t in d["trips"]),
                "Roster locked after boarding begins.",
            )
            if a == "mark":
                require(all(k in people for k in cmd.ids))
                for k in cmd.ids:
                    p = people[k]
                    if p["present"] != cmd.present:
                        p["present"] = cmd.present
                        p["status"] = "Waiting"
                        p.pop("cancelled", None)
                        log(p, "Present" if cmd.present else "Absent")
                d["published"] = False
            else:
                used = {p["stop"] for p in people.values() if routed(p)}
                changes = verified_stops(d, cmd.plan)
                require(
                    used and used == changes.keys(),
                    "Route must cover exactly the present pickups",
                )
                for bus in range(8):
                    require(
                        sum(
                            routed(p) and changes[p["stop"]]["bus"] == bus
                            for p in people.values()
                        )
                        <= d["seats"][bus],
                        "Bus over capacity",
                    )
                for k in used:
                    d["stops"][k] = changes[k]
                for p in people.values():
                    if routed(p):
                        s = assignment(d, p)
                        log(
                            p,
                            f"Bus {s['bus']+1:02} assigned · {s['time']} · {s['name']}",
                        )
                for bus, path in enumerate(cmd.plan):
                    group = riders(d, bus)
                    km = (
                        sum(roads["d"][a][b] for (a, _), (b, _) in zip(path, path[1:]))
                        / 1000
                    )
                    for rider in group:
                        rider["footprint"] = round(
                            km * 2.68 / d["mileage"][bus] / len(group), 3
                        )
                for bus, path in enumerate(cmd.plan):
                    if d["seats"][bus] and d["trips"][bus] == "Ready":
                        d["status"][bus] = "Scheduled" if len(path) > 2 else "Not needed today"
                    d["done"][bus] = []
                    d["planned"][bus] = [roads["ids"][n] for n, _ in path[1:-1]]
                d["published"] = True
            d["version"] += 1
        if a == "gps":
            require(cmd.lat is not None and cmd.lng is not None)
            for child in group:
                n = assignment(d, child)["id"]
                if (
                    n in roads["ids"]
                    and child["status"] == "Waiting"
                    and not child.get("near")
                ):
                    x, y = roads["points"][roads["ids"].index(n)]
                    if ((x - cmd.lng) * 98000) ** 2 + (
                        (y - cmd.lat) * 111000
                    ) ** 2 <= 500**2:
                        child["near"] = True
                        log(child, "Bus approaching pickup · within 500 m")
            d["gps"][i] = dict(lat=cmd.lat, lng=cmd.lng, at=int(time() * 1000))
        if a == "stop":
            d["gps"].pop(i, None)
        if a == "ride":
            p = people.get(cmd.id)
            require(
                d["published"] and p and bus_rider(p) and assignment(d, p)["bus"] == i
            )
            require(
                (p["status"], cmd.status)
                in [
                    ("Waiting", "Absent"),
                    ("Waiting", "Boarded"),
                    ("Boarded", "Arrived at school"),
                ]
            )
            p["status"] = cmd.status
            log(p, cmd.status + f" · Bus {i+1:02}")
        return view(d, role, i)
