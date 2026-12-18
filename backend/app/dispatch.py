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
    pupils: list[Child] = Field(max_length=800)
    stops: list[Stop] = Field(max_length=200)
    seats: list[int] = Field(min_length=8, max_length=8)
    drivers: list[str] = Field(min_length=8, max_length=8)


class Command(Model):
    action: Literal[
        "invite", "mark", "publish", "submit", "gps", "stop", "ride", "review", "close"
    ]
    role: Literal["student", "parent", "driver"] = "parent"
    id: int = 0
    ids: list[int] = Field(default_factory=list, max_length=800)
    present: bool = False
    version: int = -1
    plan: list[list[tuple[int, int]]] = Field(default_factory=list, max_length=8)
    name: str = Field(default="", max_length=60)
    grade: str = Field(default="", max_length=12)
    note: str = Field(default="", max_length=120)
    stop: int = -1
    lat: float | None = Field(default=None, ge=-90, le=90)
    lng: float | None = Field(default=None, ge=-180, le=180)
    status: Literal["Boarded", "Arrived at school"] = "Boarded"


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
        )
    if role == "driver":
        pupils = [
            {k: p[k] for k in ("id", "name", "stop", "status")}
            for p in d["pupils"].values()
            if p["present"] and assignment(d, p)["bus"] == i
        ]
        return dict(
            base,
            pupils=pupils,
            stops=[
                s
                for s in d["stops"].values()
                if s["bus"] == i and any(p["stop"] == s["id"] for p in pupils)
            ],
            gps={i: d["gps"][i]} if i in d["gps"] else {},
        )
    p = d["pupils"][i]
    stop = assignment(d, p)
    bus = stop["bus"]
    choices = (
        [{"id": s["id"], "name": s["name"]} for s in d["stops"].values()]
        if role == "student"
        else []
    )
    return dict(
        base,
        child=p,
        choices=choices,
        stop=stop,
        driver=d["drivers"][bus],
        gps={bus: d["gps"][bus]} if p["present"] and bus in d["gps"] else {},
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
        require(all(0 <= s <= 100 for s in body.seats))
        key = token_urlsafe(32)
        sessions[key] = dict(
            date=today(),
            pupils=pupils,
            stops=stops,
            seats=body.seats,
            drivers=body.drivers,
            gps={},
            links={},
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
            "admin": ["invite", "mark", "publish", "review", "close"],
            "driver": ["gps", "stop", "ride"],
            "student": ["submit"],
            "parent": [],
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
        if a == "submit":
            require(cmd.name and cmd.grade and cmd.stop in d["stops"])
            p = people[i]
            p["request"] = dict(
                name=cmd.name, grade=cmd.grade, note=cmd.note, stop=cmd.stop
            )
            log(p, "Profile submitted for school review")
        if a == "review":
            require(cmd.id in people and "request" in people[cmd.id])
            p = people[cmd.id]
            p.pop("request")
            log(p, "Profile reviewed. Roster changes take effect next session.")
        if a in ["mark", "publish"]:
            require(
                cmd.version == d["version"],
                "Attendance changed. Refresh and solve again.",
            )
            require(
                all(p["status"] == "Waiting" for p in people.values()),
                "Roster locked after boarding begins.",
            )
            if a == "mark":
                require(all(k in people for k in cmd.ids))
                for k in cmd.ids:
                    p = people[k]
                    if p["present"] != cmd.present:
                        p["present"] = cmd.present
                        log(p, "Present" if cmd.present else "Absent")
                d["published"] = False
            else:
                used = {p["stop"] for p in people.values() if p["present"]}
                changes = verified_stops(d, cmd.plan)
                require(
                    used and used == changes.keys(),
                    "Route must cover exactly the present pickups",
                )
                for bus in range(8):
                    require(
                        sum(
                            p["present"] and changes[p["stop"]]["bus"] == bus
                            for p in people.values()
                        )
                        <= d["seats"][bus],
                        "Bus over capacity",
                    )
                for k in used:
                    d["stops"][k] = changes[k]
                for p in people.values():
                    if p["present"]:
                        s = assignment(d, p)
                        log(
                            p,
                            f"Bus {s['bus']+1:02} assigned · {s['time']} · {s['name']}",
                        )
                d["published"] = True
            d["version"] += 1
        if a == "gps":
            require(cmd.lat is not None and cmd.lng is not None)
            d["gps"][i] = dict(lat=cmd.lat, lng=cmd.lng, at=int(time() * 1000))
        if a == "stop":
            d["gps"].pop(i, None)
        if a == "ride":
            p = people.get(cmd.id)
            require(
                d["published"] and p and p["present"] and assignment(d, p)["bus"] == i
            )
            require(
                (p["status"], cmd.status)
                in [("Waiting", "Boarded"), ("Boarded", "Arrived at school")]
            )
            p["status"] = cmd.status
            log(p, cmd.status + f" · Bus {i+1:02}")
        return view(d, role, i)
