"""Isolated synthetic return-trip sessions. No school records are exposed."""

from contextlib import closing
from pathlib import Path
from secrets import token_urlsafe, compare_digest
import sqlite3
from fastapi import APIRouter, Header, HTTPException
from pydantic import BaseModel, Field

router = APIRouter(prefix="/api/v1/returns")
database = Path(__file__).parents[2] / "returns.sqlite3"


class Booking(BaseModel):
    seats: int = Field(ge=1, le=8, strict=True)


class Clearance(BaseModel):
    expected: str
    empty: bool
    inspected: bool
    schedule_clear: bool


def connect():
    db = sqlite3.connect(database, timeout=5)
    db.row_factory = sqlite3.Row
    db.execute(
        "create table if not exists trips (id text primary key,operator text,mode text,capacity integer)"
    )
    db.execute(
        "create table if not exists tickets (id text primary key,trip text,seats integer)"
    )
    db.execute("create index if not exists tickets_trip on tickets(trip)")
    db.execute(
        "create table if not exists audit (trip text, mode text, changed default current_timestamp)"
    )
    db.execute("begin immediate")
    return db


def trip(db, id, operator=None):
    row = db.execute(
        "select *,capacity-coalesce((select sum(seats) from tickets where trip=?),0) available from trips where id=?",
        (id, id),
    ).fetchone()
    if not row:
        raise HTTPException(404, "Unknown trip")
    if operator is not None and not compare_digest(operator, row["operator"]):
        raise HTTPException(403, "Operator required")
    return {
        "id": id,
        "mode": row["mode"],
        "available": row["available"],
        "capacity": row["capacity"],
    }


@router.post("")
def create(capacity: int = 32):
    if not 1 <= capacity <= 100:
        raise HTTPException(422, "Invalid capacity")
    id, secret = token_urlsafe(16), token_urlsafe(24)
    with closing(connect()) as db, db:
        db.execute("insert into trips values(?,?,'School',?)", (id, secret, capacity))
        return dict(trip(db, id), operator=secret)


@router.get("/{id}")
def status(id: str):
    with closing(connect()) as db, db:
        return trip(db, id)


@router.post("/{id}/transition")
def transition(id: str, body: Clearance, x_operator: str = Header()):
    with closing(connect()) as db, db:
        state = trip(db, id, x_operator)
        if state["mode"] != body.expected or not all(body.model_dump().values()):
            raise HTTPException(409, "Safety checks incomplete")
        if state["mode"] == "School":
            mode = "Public"
        else:
            mode = "School"
            db.execute("delete from tickets where trip=?", (id,))
        db.execute("update trips set mode=? where id=?", (mode, id))
        db.execute("insert into audit(trip,mode) values(?,?)", (id, mode))
        return trip(db, id)


@router.post("/{id}/tickets")
def reserve(id: str, body: Booking):
    with closing(connect()) as db, db:
        state = trip(db, id)
        if state["mode"] != "Public" or body.seats > state["available"]:
            raise HTTPException(409, "Trip closed or insufficient seats")
        ticket = token_urlsafe(16)
        db.execute("insert into tickets values(?,?,?)", (ticket, id, body.seats))
        return dict(trip(db, id), ticket=ticket)


@router.delete("/{id}/tickets")
def cancel(id: str, x_ticket: str = Header()):
    with closing(connect()) as db, db:
        if not db.execute(
            "delete from tickets where id=? and trip=?", (x_ticket, id)
        ).rowcount:
            raise HTTPException(404, "Ticket no longer active")
        return trip(db, id)
