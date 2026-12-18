"""Bootstrap a dedicated, empty Render demo database before serving requests."""
import os

import psycopg


def initialize():
    if os.getenv("ECOPATH_MODE") != "demo":
        raise RuntimeError("The Render demo requires demo mode")
    with psycopg.connect(os.environ["DATABASE_URL"], connect_timeout=10) as db:
        db.execute("SELECT pg_advisory_xact_lock(479201)")
        db.execute("CREATE SCHEMA IF NOT EXISTS ecopath_private")
        db.execute("REVOKE ALL ON SCHEMA ecopath_private FROM PUBLIC")
        db.execute("SET LOCAL search_path TO ecopath_private, pg_catalog")
        db.execute("""
            CREATE TABLE IF NOT EXISTS dispatch (
                owner text PRIMARY KEY,
                school_id uuid UNIQUE CHECK (school_id IS NULL),
                service_day text NOT NULL,
                touched double precision NOT NULL,
                state jsonb NOT NULL CHECK (jsonb_typeof(state) = 'object')
            )
        """)
        db.execute("""
            CREATE TABLE IF NOT EXISTS access_links (
                digest text PRIMARY KEY,
                owner text NOT NULL REFERENCES dispatch ON DELETE CASCADE,
                role text NOT NULL CHECK (role IN ('parent','student','driver')),
                subject integer NOT NULL,
                expires double precision NOT NULL,
                UNIQUE(owner, role, subject)
            )
        """)
