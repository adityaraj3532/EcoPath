import os

import httpx
from fastapi import Header, HTTPException
from dotenv import load_dotenv

from .store import school_mode

load_dotenv()
url = os.getenv("SUPABASE_URL", "").rstrip("/")
key = os.getenv("SUPABASE_PUBLISHABLE_KEY", "")


async def account(access_token):
    if not url or not key:
        raise HTTPException(503, "Authentication is not configured")
    headers = {"apikey": key, "Authorization": f"Bearer {access_token}"}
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
                    "select": "school_id,role,transport_subject,schools(name,city)",
                },
            )
            rows.raise_for_status()
            profiles = rows.json()
    except httpx.HTTPError:
        raise HTTPException(503, "School service unavailable")
    if not profiles or profiles[0]["role"] not in ("admin", "parent", "student", "driver"):
        raise HTTPException(403, "School membership required")
    profile = profiles[0]
    if profile["role"] != "admin" and not profile.get("transport_subject"):
        raise HTTPException(403, "The school has not assigned this account")
    return profile


async def authorized_school(authorization: str = Header(default="")):
    if not school_mode():
        return None
    scheme, _, token = authorization.partition(" ")
    if scheme.lower() != "bearer" or not token:
        raise HTTPException(401, "School sign-in required")
    return await account(token)
