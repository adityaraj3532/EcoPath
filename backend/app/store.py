"""Transactional dispatch storage. The local SQLite adapter is for synthetic demos."""
import hashlib
import json
import os
import sqlite3
from contextlib import contextmanager
from threading import Lock
from time import time

from fastapi import HTTPException


def digest(token):
    return hashlib.sha256(token.encode()).hexdigest()


def school_owner(school):
    return "school:" + school


class Store:
    def __init__(self, conn, postgres):
        self.conn = conn
        self.postgres = postgres

    def execute(self, sql, *args):
        if self.postgres:
            sql = sql.replace("?", "%s")
        return self.conn.execute(sql, args)

    def load(self, owner):
        suffix = " FOR UPDATE" if self.postgres else ""
        row = self.execute("SELECT state FROM dispatch WHERE owner=?" + suffix, owner).fetchone()
        if not row:
            raise HTTPException(403, "Dispatch unavailable. Start attendance or request a new invitation.")
        state = row[0] if self.postgres else json.loads(row[0])
        for field in ("stops", "pupils", "gps", "usual"):
            state[field] = {int(k): v for k, v in state[field].items()}
        return state

    def save(self, owner, state, school=None, create=False):
        state["audit"] = state["audit"][:500]
        payload = json.dumps(state, allow_nan=False, separators=(",", ":"))
        if self.postgres:
            from psycopg.types.json import Jsonb
            payload = Jsonb(state)
        if create:
            result = self.execute(
                "INSERT INTO dispatch(owner, school_id, service_day, touched, state) "
                "VALUES(?,?,?,?,?) ON CONFLICT DO NOTHING",
                owner, school, state["date"], time(), payload)
            if not result.rowcount:
                raise HTTPException(409, "An active dispatch already exists. Sign in again to resume it.")
        else:
            self.execute("UPDATE dispatch SET state=?, service_day=?, touched=? WHERE owner=?",
                         payload, state["date"], time(), owner)

    def link(self, owner, token, role, subject):
        self.execute("DELETE FROM access_links WHERE owner=? AND role=? AND subject=?",
                     owner, role, subject)
        self.execute("INSERT INTO access_links(digest,owner,role,subject,expires) VALUES(?,?,?,?,?)",
                     digest(token), owner, role, subject, time() + 7 * 86400)

    def resolve(self, token, school):
        if school:
            role = school["role"]
            subject = school.get("transport_subject") or 0
            if role == "driver":
                subject -= 1
            return school_owner(school["school_id"]), role, subject
        key = digest(token)
        if not school_mode() and self.execute(
            "SELECT 1 FROM dispatch WHERE owner=? AND school_id IS NULL AND touched>?",
            key, time()-36*3600
        ).fetchone():
            return key, "admin", 0
        row = self.execute(
            "SELECT a.owner,a.role,a.subject FROM access_links a JOIN dispatch d ON d.owner=a.owner "
            "WHERE a.digest=? AND a.expires>? AND (d.school_id IS NOT NULL OR d.touched>?)",
            key, time(), time()-36*3600).fetchone()
        if not row:
            raise HTTPException(403, "Invitation expired or revoked. Ask the administrator for a new link.")
        return row

    def prune(self):
        self.execute("DELETE FROM access_links WHERE expires<=?", time())
        self.execute("DELETE FROM dispatch WHERE school_id IS NULL AND touched<=?", time()-36*3600)


def school_mode():
    return os.getenv("ECOPATH_MODE", "demo") == "school"


# Idle PostgreSQL connections kept for reuse. Opening one costs a network
# round trip and TLS handshake, which made every portal request slow on a
# hosted database. Each request still runs in its own transaction.
idle: list = []
idle_lock = Lock()
KEEP, FRESH = 4, 240  # connections kept, seconds a connection may sit idle


def connect(url):
    import psycopg
    with idle_lock:
        while idle:
            conn, since = idle.pop()
            if not conn.closed and time() - since < FRESH:
                return conn
            conn.close()
    return psycopg.connect(url, connect_timeout=6, prepare_threshold=None)


def release(conn):
    from psycopg.pq import TransactionStatus
    reusable = not conn.closed and conn.info.transaction_status == TransactionStatus.IDLE
    with idle_lock:
        if reusable and len(idle) < KEEP:
            idle.append((conn, time()))
            return
    conn.close()


@contextmanager
def database():
    url = os.getenv("DATABASE_URL")
    if school_mode() and not url:
        raise RuntimeError("School mode requires PostgreSQL")
    if url:
        conn = connect(url)
        try:
            conn.execute("SET LOCAL search_path TO ecopath_private, pg_catalog")
        except Exception:
            # The server dropped this idle connection: start a fresh one.
            conn.close()
            import psycopg
            conn = psycopg.connect(url, connect_timeout=6, prepare_threshold=None)
            conn.execute("SET LOCAL search_path TO ecopath_private, pg_catalog")
    else:
        conn = sqlite3.connect(os.getenv("ECOPATH_SQLITE", "ecopath.sqlite3"), timeout=30)
    try:
        if not url:
            conn.execute("PRAGMA foreign_keys=ON")
            conn.execute("BEGIN IMMEDIATE")
            conn.execute("CREATE TABLE IF NOT EXISTS dispatch(owner TEXT PRIMARY KEY,school_id TEXT UNIQUE,"
                         "service_day TEXT NOT NULL,touched REAL NOT NULL,state TEXT NOT NULL)")
            conn.execute("CREATE TABLE IF NOT EXISTS access_links(digest TEXT PRIMARY KEY,"
                         "owner TEXT REFERENCES dispatch ON DELETE CASCADE,role TEXT,subject INTEGER,"
                         "expires REAL,UNIQUE(owner,role,subject))")
        yield Store(conn, bool(url))
        conn.commit()
    except Exception:
        try:
            conn.rollback()
        except Exception:
            conn.close()
        raise
    finally:
        if url:
            release(conn)
        else:
            conn.close()
