"""School dispatch with transactional state and separate synthetic demo access."""

from datetime import datetime, timezone, timedelta
from math import ceil
from .planner import roads, solve, Scenario, BUFFER
from threading import RLock
from secrets import token_urlsafe
from typing import Literal
from time import time
from .auth import authorized_school
from .store import database, digest, school_mode, school_owner
from fastapi import Depends, APIRouter, Header, HTTPException, Response
from pydantic import BaseModel, Field, ConfigDict

router = APIRouter(prefix="/api/v1/dispatch")
lock = RLock()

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
    bus: int = Field(ge=0, lt=10)


class Roster(Model):
    reserve: int = Field(default=0, ge=0, le=1)
    mileage: list[float] = Field(
        default_factory=lambda: [6.0] * 10, min_length=10, max_length=10
    )
    pupils: list[Child] = Field(max_length=800)
    stops: list[Stop] = Field(max_length=200)
    seats: list[int] = Field(min_length=10, max_length=10)
    drivers: list[str] = Field(min_length=10, max_length=10)
    phones: list[str] = Field(
        default_factory=lambda: [""] * 10, min_length=10, max_length=10
    )


class Command(Model):
    pickup_date: str = ""
    action: Literal[
        "invite",
        "attendance",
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
        "adopt",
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
    plan: list[list[tuple[int, int]]] = Field(default_factory=list, max_length=10)
    name: str = Field(default="", max_length=60)
    grade: str = Field(default="", max_length=12)
    note: str = Field(default="", max_length=120)
    stop: int = -1
    simulated: bool = False
    accuracy: float | None = Field(default=None, ge=0, allow_inf_nan=False)
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    status: Literal[
        "Boarded", "Arrived at school", "Absent", "Waiting", "Completed", "Awaiting"
    ] = "Boarded"
    # adopt: pupils moved to a combined stop, and buses taken out for maintenance.
    reset: bool = False
    moves: list[tuple[int, int]] = Field(default_factory=list, max_length=800)
    down: list[int] = Field(default_factory=list, max_length=10)
    bus_status: Literal["Scheduled", "On route", "Scheduled later"] = "Scheduled"
    departs: str | None = Field(default=None, pattern=r"^([01]\d|2[0-3]):[0-5]\d$")


def now_ist():
    return datetime.now(IST)


def service_day():
    now = now_ist()
    return (now.date() + timedelta(days=int(now.hour >= 22))).isoformat()


def tomorrow():
    return (now_ist().date() + timedelta(days=1)).isoformat()


def change_leave(p, day, source):
    try:
        parsed = datetime.strptime(day, "%Y-%m-%d").date()
    except ValueError:
        raise HTTPException(409, "Choose a valid pickup date.")
    require(parsed.isoformat() == day and day > service_day(),
            "Changes close at 10 PM IST the night before pickup.")
    leaves = p.setdefault("leaves", {})
    if source:
        leaves[day] = source
    else:
        leaves.pop(day, None)


def advance(d):
    # Carry forward single-day reports from older dispatch sessions.
    for p in d["pupils"].values():
        legacy = p.pop("absence_date", None)
        if legacy:
            p.setdefault("leaves", {})[legacy] = p.pop("absence_source", "Parent")
    day = service_day()
    if d["date"] >= day:
        return
    d.update(date=day, incidents={}, gps={}, trips=["Ready"] * 10, delays=[0] * 10,
             departs=[""] * 10, done=[[] for _ in range(10)],
             planned=[[] for _ in range(10)], published=False, plan=None,
             replanned=None, version=d["version"] + 1,
             status=["Scheduled" if n else "Not in service" for n in d["seats"]])
    for p in d["pupils"].values():
        p.update(present=True, status="Waiting", events=[])
        for field in ("near", "cancelled", "footprint"):
            p.pop(field, None)
        leaves = p.get("leaves", {})
        source = leaves.get(day)
        p["leaves"] = {date: origin for date, origin in leaves.items() if date > day}
        if source:
            p.update(status="Absent")
            if source == "Parent":
                p["cancelled"] = True
            log(p, f"{source} reported absence for {day}")
    replan(d, "10 PM schedule · " + day)
    at = int(time() * 1000)
    for bus in range(10):
        stops = route_stops(d, bus)
        details = (f"first pickup {stops[0]['time']} · {len(stops)} stops"
                   if stops else "No pickups")
        if not d["published"]:
            details = "Awaiting admin review"
        d["notices"][bus] = dict(at=at, text=f"{day} · Bus {bus+1:02} · {details}")
    for p in d["pupils"].values():
        if routed(p):
            stop = assignment(d, p)
            details = (f"Bus {stop['bus']+1:02} · {stop['time']} · {stop['name']}"
                       if d["published"] else "Awaiting admin review")
            log(p, f"New schedule from school · {day} · {details}")


def nightly_tick():
    with lock, database() as db:
        db.prune()
        due = db.execute("SELECT owner FROM dispatch WHERE service_day < ?", service_day()).fetchall()
    for (owner,) in due:
        with lock, database() as db:
            try:
                d = db.load(owner)
            except HTTPException:
                continue
            if d["date"] < service_day():
                advance(d)
                db.save(owner, d)


def require(test, message="Invalid dispatch operation", code=409):
    if not test:
        raise HTTPException(code, message)


def verified_stops(d, plan):
    """Recheck ordered stop coverage and drive time against the server matrix."""
    require(len(plan) == 10, "Expected ten vehicle slots")
    changes = {}
    for bus, path in enumerate(plan):
        require(2 <= len(path) <= 40 and path[0][0] == path[-1][0] == 0)
        require(
            0 <= path[0][1] <= path[-1][1] <= 5400 and path[-1][1] - path[0][1] <= 3600
        )
        require(
            path[-1][1] <= (SCHOOL - BUFFER - 405) * 60,
            "Bus would reach school less than 5 minutes before 08:00",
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
            h, m = map(int, d["usual"].get(k, stop["time"]).split(":"))
            require(
                end <= (SCHOOL - BUFFER - 405) * 60 and abs(end - (60 * h + m - 405) * 60) <= 1500,
                "Outside pickup window",
            )
            hour, minute = divmod(405 + end // 60, 60)
            changes[k] = dict(stop, bus=bus, time=f"{hour:02}:{minute:02}")
    return changes


def log(p, message):
    p["events"] = [{"at": int(time() * 1000), "text": message}] + p["events"][:49]


# Daily plans keep each pickup within this many minutes of its usual time.
WINDOW = 10
# School starts at 08:00 (minute of the day); every bus must arrive by then.
SCHOOL = 480
PER_BUS = 15000


def apply_plan(d, plan, changes):
    """Publish a verified plan: move stops, tell families whose bus or time changed."""
    before = {k: (s["bus"], s["time"]) for k, s in d["stops"].items()}
    for k, s in changes.items():
        d["stops"][k] = s
    for p in d["pupils"].values():
        if routed(p):
            s = assignment(d, p)
            if before[p["stop"]] != (s["bus"], s["time"]) or not d["plan"]:
                log(p, f"Bus {s['bus']+1:02} assigned · {s['time']} · {s['name']}")
    for bus, path in enumerate(plan):
        group = riders(d, bus)
        km = sum(roads["d"][a][b] for (a, _), (b, _) in zip(path, path[1:])) / 1000
        for rider in group:
            rider["footprint"] = round(km * 2.68 / d["mileage"][bus] / len(group), 3)
    for bus, path in enumerate(plan):
        if d["seats"][bus] and d["trips"][bus] == "Ready":
            d["status"][bus] = "Scheduled" if len(path) > 2 else "Not needed today"
        d["done"][bus] = []
        d["planned"][bus] = [roads["ids"][n] for n, _ in path[1:-1]]
    d["plan"] = [[list(x) for x in path] for path in plan]
    d["published"] = True


def adopt(d, cmd):
    """Adopt the schedule the admin applied on the Optimize page.

    Moves pupils to combined stops, parks buses in maintenance, publishes the
    routes and makes the new times the usual ones. Every family and every
    driver is told what changed for them.
    """
    require(
        cmd.version == d["version"],
        "A parent changed attendance. The plan was refreshed: apply again.",
    )
    require(all(t == "Ready" for t in d["trips"]), "Trips already started today.")
    people = d["pupils"]
    require(all(k in people and s in d["stops"] for k, s in cmd.moves))
    require(all(0 <= b < 10 for b in cmd.down))
    before = {k: (assignment(d, p)["bus"], assignment(d, p)["time"]) for k, p in people.items()}
    stops = {k: (people[k]["stop"], people[k]["drop"]) for k, _ in cmd.moves}
    for k, s in cmd.moves:
        if not people[k].get("custom_drop") and people[k]["drop"] == people[k]["stop"]:
            people[k]["drop"] = s
        people[k]["stop"] = s
    try:
        used = {p["stop"] for p in people.values() if routed(p)}
        changes = verified_stops(d, cmd.plan)
        require(used and used == changes.keys(), "Route must cover exactly the present pickups")
        seats = [0 if b in cmd.down else n for b, n in enumerate(planning_seats(d))]
        for bus in range(10):
            require(
                sum(routed(p) and changes[p["stop"]]["bus"] == bus for p in people.values())
                <= seats[bus],
                "Bus over capacity",
            )
    except HTTPException:
        for k, s in stops.items():
            people[k]["stop"], people[k]["drop"] = s
        raise
    for k, (previous, _) in stops.items():
        if cmd.reset:
            people[k].pop("beforeMerge", None)
        else:
            people[k].setdefault("beforeMerge", previous)
    for bus in cmd.down:
        d["seats"][bus] = 0
        d["status"][bus] = "In maintenance"
    d["plan"] = None  # Log the new assignment for every rider.
    apply_plan(d, cmd.plan, changes)
    for k, p in people.items():
        if not routed(p):
            continue
        s = assignment(d, p)
        was = before[k]
        if was != (s["bus"], s["time"]):
            note = f"was Bus {was[0] + 1:02} at {was[1]}"
        else:
            note = "no change to bus or time"
        p["events"][0]["text"] = (
            f"New schedule from school · Bus {s['bus'] + 1:02} · {s['time']} · {s['name']} · {note}"
        )
    at = int(time() * 1000)
    for bus, path in enumerate(cmd.plan):
        if bus in cmd.down:
            text = "Your bus is in maintenance. No route today."
        elif len(path) <= 2:
            text = "New schedule from school: your bus is not needed today."
        else:
            first = d["stops"][roads["ids"][path[1][0]]]["time"]
            count = sum(routed(p) for p in riders(d, bus))
            text = (
                f"New schedule from school · {len(path) - 2} stops · "
                f"{count} rider{'s' if count != 1 else ''} · first pickup {first}"
            )
        d["notices"][bus] = dict(at=at, text=text)
    for k, s in changes.items():
        d["usual"][k] = s["time"]
    d["version"] += 1
    buses = sum(len(r) > 2 for r in cmd.plan)
    d["replanned"] = dict(at=at, reason="optimization reset" if cmd.reset else "schedule applied by admin", buses=buses, window=WINDOW)
    d["audit"].insert(
        0, dict(text=f"Schedule applied by admin · {buses} buses · all portals updated", at=at)
    )


def planning_seats(d):
    return [max(0, n - d["reserve"]) for n in d["seats"]]


def replan(d, reason):
    """Re-plan today's routes for the fewest buses after attendance changes.

    Runs only before any trip starts. Pickups stay within WINDOW minutes of
    their usual time so families see a steady schedule.
    """
    if not all(t == "Ready" for t in d["trips"]):
        return
    if d.get("failed") == d["version"]:
        return
    demand = [0] * (len(roads["ids"]) - 1)
    for p in d["pupils"].values():
        if routed(p) and p["stop"] in roads["ids"][1:]:
            demand[roads["ids"].index(p["stop"]) - 1] += 1
    if sum(demand) != sum(routed(p) for p in d["pupils"].values()):
        d["audit"].insert(0, dict(text="Unmapped pickup needs admin review", at=int(time()*1000)))
        return
    if not any(demand):
        apply_plan(d, [[(0, 0), (0, 0)] for _ in range(10)], {})
        return
    times = []
    for k in roads["ids"][1:]:
        h, m = map(int, d["usual"].get(k, "07:20").split(":"))
        times.append(60 * h + m)
    window = WINDOW
    try:
        plan = solve(Scenario(
            demand=demand, seats=planning_seats(d), times=times, traffic=1, limit=60,
            vehicle_cost=PER_BUS, window=window, school=SCHOOL, mileage=d["mileage"],
        ))
        changes = verified_stops(d, plan)
    except HTTPException as e:
        error = e.detail
        d["failed"] = d["version"]
        d["audit"].insert(
            0,
            dict(text=f"Automatic re-plan failed: {error}", at=int(time() * 1000)),
        )
        return
    apply_plan(d, plan, changes)
    d["version"] += 1
    buses = sum(len(r) > 2 for r in plan)
    d["replanned"] = dict(
        at=int(time() * 1000), reason=reason, buses=buses, window=window
    )
    d["audit"].insert(
        0,
        dict(
            text=f"Routes re-planned automatically · {reason} · {buses} buses · pickups within {window} min",
            at=int(time() * 1000),
        ),
    )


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


def detect_arrival(d, bus, fix, group, demo_stop):
    """Require two consecutive accurate fixes at the next scheduled pickup."""
    stop = next((s for s in route_stops(d, bus) if s["id"] not in d["done"][bus]), None)
    if not stop or stop["id"] not in roads["ids"]:
        return
    x, y = roads["points"][roads["ids"].index(stop["id"])]

    def nearby(point):
        return (not point["simulated"] and point["accuracy"] is not None
                and point["accuracy"] <= 30
                and ((point["lng"] - x) * 105000) ** 2
                + ((point["lat"] - y) * 111000) ** 2 <= 50**2)

    if fix["simulated"]:
        if demo_stop != stop["id"] or (fix["lng"], fix["lat"]) != (x, y):
            return
    else:
        previous = d["gps"].get(bus)
        if not previous or not nearby(fix) or not nearby(previous):
            return
        if not 3000 <= fix["at"] - previous["at"] <= 15000:
            return
    d["done"][bus].append(stop["id"])
    for child in group:
        if child["stop"] == stop["id"]:
            log(child, f"Bus {bus + 1:02} reached {stop['name']} · {'Demo GPS' if fix['simulated'] else 'GPS'}")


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
        incident=d.get("incidents", {}).get(str(bus)) if d["trips"][bus] == "Active" else None,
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
        incident=d.get("incidents", {}).get(str(bus)) if d["trips"][bus] == "Active" else None,
        delay=d["delays"][bus],
        capacity=cap,
        available=cap - len(reserved),
        onboard=sum(p["status"] == "Boarded" for p in group),
        segments=segments,
    )


def view(d, role, i):
    d["gps"] = {k: v for k, v in d["gps"].items() if time() * 1000 - v["at"] < 60000}
    base = dict(
        nextDate=tomorrow(), cutoffClosed=now_ist().hour >= 22,
        schoolMode=school_mode(), date=d["date"], role=role, id=i, version=d["version"], published=d["published"]
    )
    if role == "admin":
        return dict(
            base,
            pupils=list(d["pupils"].values()),
            originalStops=d.get("originalStops"),
            stops=list(d["stops"].values()),
            gps=d["gps"],
            drivers=d["drivers"],
            trips=d["trips"],
            audit=d["audit"][:100],
            fleet=[bus_info(d, n) for n in range(10)],
            routes=[route(d, n) for n in range(10)],
            plan=d["plan"],
            usual=d["usual"],
            replanned=d.get("replanned"),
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
            notice=d["notices"][i],
        )
    p = d["pupils"][i]
    stop = assignment(d, p)
    bus = stop["bus"]
    availability = [metrics(d, n)["available"] for n in range(10)]
    choices = [dict(s, available=availability[s["bus"]]) for s in d["stops"].values()]
    return dict(
        base,
        child=p,
        drop=d["stops"][p["drop"]]["name"],
        metrics={**metrics(d, bus), "segments": []},
        choices=choices,
        stop=stop,
        driver=d["drivers"][bus],
        gps={bus: d["gps"][bus]} if routed(p) and bus in d["gps"] else {},
        bus=bus_info(d, bus),
        route=route(d, bus),
    )


@router.post("")
def start(body: Roster, school: dict | None = Depends(authorized_school)):
    if school:
        require(school["role"] == "admin", "Admin sign-in required", 403)
        require(body.pupils, "A roster is required")
        school = school["school_id"]
    with lock, database() as db:
        db.prune()
        if not school:
            count = db.execute("SELECT count(*) FROM dispatch WHERE school_id IS NULL").fetchone()[0]
            require(count < 100, "Demo capacity reached", 429)
        stops = {s.id: s.model_dump() for s in body.stops}
        pupils = {
            # Everyone rides unless a parent reports an absence.
            p.id: dict(p.model_dump(), present=True, status="Waiting", events=[])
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
        owner = school_owner(school) if school else digest(key)
        d = dict(
            date=service_day(),
            pupils=pupils,
            stops=stops,
            originalStops=list(stops.values()),
            seats=body.seats, reserve=body.reserve,
            mileage=body.mileage,
            drivers=body.drivers,
            phones=body.phones,
            status=["Scheduled" if n else "Not in service" for n in body.seats],
            departs=[""] * 10,
            done=[[] for _ in range(10)],
            planned=[[] for _ in range(10)],
            gps={},
            trips=["Ready"] * 10,
            delays=[0] * 10,
            audit=[],
            version=0,
            published=False,
            plan=None,
            usual={k: s["time"] for k, s in stops.items()},
            notices=[None] * 10,
        )
        replan(d, "daily plan")
        db.save(owner, d, school, create=True)
        return dict(view(d, "admin", 0), key="school" if school else key)


@router.get("")
def read(response: Response, x_dispatch: str = Header(), school: dict | None = Depends(authorized_school)):
    with lock, database() as db:
        owner, role, i = db.resolve(x_dispatch, school)
        d = db.load(owner)
        if role in ("student", "parent"):
            require(i in d["pupils"], "Student not in the active roster", 403)
        if role == "driver":
            require(0 <= i < len(d["seats"]) and d["seats"][i], "No active bus", 403)
        changed = d["date"] < service_day()
        advance(d)
        gps_count = len(d["gps"])
        result = view(d, role, i)
        if changed or len(d["gps"]) != gps_count:
            db.save(owner, d)
        return result


@router.post("/action")
def act(cmd: Command, x_dispatch: str = Header(), school: dict | None = Depends(authorized_school)):
    with lock, database() as db:
        owner, role, i = db.resolve(x_dispatch, school)
        d = db.load(owner)
        if role in ("student", "parent"):
            require(i in d["pupils"], "Student not in the active roster", 403)
        if role == "driver":
            require(0 <= i < len(d["seats"]) and d["seats"][i], "No active bus", 403)
        advance(d)
        if school_mode() and cmd.simulated:
            raise HTTPException(403, "Simulation disabled during school dispatch")
        a = cmd.action
        allowed = {
            "admin": ["invite", "attendance", "mark", "publish", "adopt", "review", "close", "busstatus"],
            "driver": ["gps", "stop", "ride", "begin", "end", "report"],
            "student": ["submit"],
            "parent": ["submit", "cancel"],
        }
        require(a in allowed[role], "Permission denied", 403)
        people = d["pupils"]
        if a == "close":
            db.execute("DELETE FROM dispatch WHERE owner=?", owner)
            return {}
        if a == "invite":
            require(not school_mode(), "Provision a verified school account", 403)
            require(
                0 <= cmd.id < 10 and d["seats"][cmd.id] > 0
                if cmd.role == "driver"
                else cmd.id in people
            )
            token = token_urlsafe(32)
            db.link(owner, token, cmd.role, cmd.id)
            db.save(owner, d)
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
                    require(cmd.note.strip(), "Provide a rejection reason.")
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
                        count < planning_seats(d)[bus], "No available seats for that stop."
                    )
                    p.update(name=req["name"], grade=req["grade"])
                    if field == "drop":
                        p["custom_drop"] = True
                    p[field] = req["stop"]
                    p[field + "Time"] = req["preferred"]
                    if field == "stop":
                        p.pop("beforeMerge", None)
                        d["published"] = False
                        d["version"] += 1
                        replan(d, "pickup changed")
                    text = f"School approved {req['target']} · {dest['name']}"
                    if req["preferred"]:
                        text += " · preferred " + req["preferred"]
                    del p["request"]
                p["last_review"] = dict(text=text, date=d["date"])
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
        if a == "attendance":
            require(cmd.id in people and cmd.version == d["version"], "Refresh attendance and retry.")
            p = people[cmd.id]
            if cmd.pickup_date == d["date"]:
                require(all(t == "Ready" for t in d["trips"]), "Roster locked after trips start.")
                p.update(present=True, status="Waiting" if cmd.present else "Absent")
                p.pop("cancelled", None)
                d["published"] = False
                d["version"] += 1
                replan(d, "attendance changed")
            else:
                change_leave(p, cmd.pickup_date, None if cmd.present else "Admin")
            text = f"Admin marked {'present' if cmd.present else 'absent'} for {cmd.pickup_date}"
            log(p, text)
            d["audit"].insert(0, dict(child=cmd.id, text=text, at=int(time()*1000)))
        if a == "cancel":
            require(cmd.status in ("Absent", "Waiting"))
            p = people[i]
            if cmd.status == "Waiting":
                require(cmd.pickup_date in p.get("leaves", {}))
            change_leave(p, cmd.pickup_date, "Parent" if cmd.status == "Absent" else None)
            verb = "reported" if cmd.status == "Absent" else "withdrew"
            text = f"Parent {verb} absence for {cmd.pickup_date}"
            log(p, text)
            d["audit"].insert(0, dict(child=i, text=text, at=int(time()*1000)))
        if a == "busstatus":
            require(0 <= cmd.id < 10 and d["seats"][cmd.id] > 0, "Bus not in service.")
            require(d["trips"][cmd.id] != "Completed", "Trip already completed.")
            d["status"][cmd.id] = cmd.bus_status
            d["departs"][cmd.id] = cmd.departs or ""
            text = f"Bus {cmd.id + 1:02} · {cmd.bus_status}"
            if cmd.departs:
                text += " · departs " + cmd.departs
            for child in riders(d, cmd.id):
                log(child, text)
            d["audit"].insert(0, dict(text=text, at=int(time() * 1000)))
        if a in ("begin", "end", "report", "ride", "gps"):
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
                require(cmd.note in ("Traffic delay", "Breakdown", "Emergency", "Service resumed"),
                        "Choose a trip update.")
                d["delays"][i] = cmd.delay
                d.setdefault("incidents", {})[str(i)] = dict(
                    text=f"Bus {i+1:02} · {cmd.note} · {cmd.delay} min delay",
                    at=int(time() * 1000),
                )
                for child in group:
                    log(child, f"{cmd.note} · {cmd.delay} min delay")
                d["audit"].insert(
                    0,
                    dict(
                        text=f"Bus {i+1}: {cmd.note} · {cmd.delay} min",
                        at=int(time() * 1000),
                    ),
                )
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
                for bus in range(10):
                    require(
                        sum(
                            routed(p) and changes[p["stop"]]["bus"] == bus
                            for p in people.values()
                        )
                        <= planning_seats(d)[bus],
                        "Bus over capacity",
                    )
                apply_plan(d, cmd.plan, changes)
            d["version"] += 1
            if a == "mark":
                replan(d, "attendance changed")
        if a == "adopt":
            adopt(d, cmd)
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
                    if ((x - cmd.lng) * 105000) ** 2 + (
                        (y - cmd.lat) * 111000
                    ) ** 2 <= 500**2:
                        child["near"] = True
                        log(child, ("Demo · " if cmd.simulated else "") + "Bus approaching pickup · within 500 m")
            fix = dict(lat=cmd.lat, lng=cmd.lng, at=int(time() * 1000),
                               simulated=cmd.simulated, accuracy=cmd.accuracy)
            detect_arrival(d, i, fix, group, cmd.stop)
            d["gps"][i] = fix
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
        result = view(d, role, i)
        db.save(owner, d)
        return result
