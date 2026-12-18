import os
import asyncio
import logging
from contextlib import asynccontextmanager
from fastapi import Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from .dispatch import nightly_tick, router as dispatch_router
from .auth import account, authorized_school, url, key
from .store import database, school_mode, school_owner
from .planner import Scenario, solve


async def run_dispatch_clock():
    while True:
        try:
            await asyncio.to_thread(nightly_tick)
        except Exception:
            logging.exception("Overnight dispatch failed")
        await asyncio.sleep(10)


@asynccontextmanager
async def lifespan(app):
    if os.getenv("ECOPATH_MODE", "demo") not in ("school", "demo"):
        raise RuntimeError("Invalid ECOPATH_MODE")
    if school_mode() and (not url.startswith("https://") or not key):
        raise RuntimeError("School mode requires Supabase Auth configuration")
    if os.getenv("ECOPATH_RENDER_DEMO") == "1":
        from .render_demo import initialize
        await asyncio.to_thread(initialize)
    await asyncio.to_thread(health)
    task = asyncio.create_task(run_dispatch_clock())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


app = FastAPI(lifespan=lifespan, title="EcoRoute", version="0.1.0")


@app.middleware("http")
async def private_responses(request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Referrer-Policy"] = "no-referrer"
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    return response


@app.get("/api/v1/config")
def config():
    return {"url": url, "publishableKey": key} if school_mode() and url and key else {}


@app.get("/api/v1/demo")
def demo():
    return {
        "school": "B. K. Birla College",
        "city": "Kalyan",
        "synthetic": True,
        "students": 160,
        "buses": 10,
        "seats": 230,
    }


@app.get("/api/v1/auth/me")
async def profile(credentials: HTTPAuthorizationCredentials = Depends(HTTPBearer())):
    if not school_mode():
        raise HTTPException(503, "School mode is disabled")
    row = await account(credentials.credentials)
    school = row["schools"]
    sid = row["school_id"]
    active = await asyncio.to_thread(has_dispatch, sid)
    return {"school": school["name"], "id": sid, "active": bool(active), "role": row["role"],
            "city": school["city"], "synthetic": False}


def has_dispatch(sid):
    with database() as db:
        return bool(db.execute("SELECT 1 FROM dispatch WHERE owner=?", school_owner(sid)).fetchone())


@app.get("/api/v1/health")
def health():
    with database() as db:
        db.execute("SELECT 1 FROM dispatch LIMIT 1")
        db.execute("SELECT 1 FROM access_links LIMIT 1")
    return {"status":"ok"}


@app.post("/api/v1/optimize")
def optimize(body: Scenario, school: dict | None = Depends(authorized_school)):
    if school and school["role"] != "admin":
        raise HTTPException(403, "Admin sign-in required")
    return solve(body)


app.include_router(dispatch_router)
