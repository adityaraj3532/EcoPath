import os
import asyncio
import logging
from contextlib import asynccontextmanager
from .dispatch import nightly_tick


async def run_dispatch_clock():
    while True:
        try:
            await asyncio.to_thread(nightly_tick)
        except Exception:
            logging.exception("Overnight dispatch failed")
        await asyncio.sleep(10)


@asynccontextmanager
async def lifespan(app):
    task = asyncio.create_task(run_dispatch_clock())
    try:
        yield
    finally:
        task.cancel()
        await asyncio.gather(task, return_exceptions=True)


import httpx
from dotenv import load_dotenv
from fastapi import Depends, FastAPI, HTTPException
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

load_dotenv()
url = os.getenv("SUPABASE_URL", "").rstrip("/")
key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")
app = FastAPI(lifespan=lifespan, title="EcoRoute", version="0.1.0")


@app.get("/api/v1/config")
def config():
    return {"url": url, "publishableKey": key} if url and key else {}


@app.get("/api/v1/demo")
def demo():
    return {
        "school": "B. K. Birla College",
        "city": "Kalyan",
        "synthetic": True,
        "students": 160,
        "buses": 10,
        "seats": 320,
    }


@app.get("/api/v1/auth/me")
async def profile(credentials: HTTPAuthorizationCredentials = Depends(HTTPBearer())):
    if not config():
        raise HTTPException(503, "Authentication is not configured")
    headers = {"apikey": key, "Authorization": f"Bearer {credentials.credentials}"}
    try:
        async with httpx.AsyncClient(timeout=8, headers=headers) as client:
            user = await client.get(f"{url}/auth/v1/user")
            if user.status_code in (401, 403):
                raise HTTPException(401, "Invalid session")
            user.raise_for_status()
            rows = await client.get(
                f"{url}/rest/v1/profiles",
                params={
                    "id": f"eq.{user.json()['id']}",
                    "select": "role,schools(name,city)",
                },
            )
            rows.raise_for_status()
            profiles = rows.json()
    except httpx.HTTPError:
        raise HTTPException(503, "School service unavailable")
    if not profiles or profiles[0]["role"] != "admin":
        raise HTTPException(403, "School admin access required")
    school = profiles[0]["schools"]
    return {"school": school["name"], "city": school["city"], "synthetic": False}


from .planner import solve

app.post("/api/v1/optimize")(solve)
from .dispatch import router as dispatch_router

app.include_router(dispatch_router)
