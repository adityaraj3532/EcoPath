import httpx
from fastapi.testclient import TestClient
from backend.app import main, auth

client = TestClient(main.app)


def test_demo():
    assert client.get("/api/v1/demo").json()["synthetic"]
    assert client.get("/api/v1/auth/me").status_code == 401


def test_admin(monkeypatch):
    monkeypatch.setattr(main, "school_mode", lambda: True)
    monkeypatch.setattr(auth, "url", "https://example.invalid")
    monkeypatch.setattr(auth, "key", "test")
    role = "parent"

    async def get(self, url, **kwargs):
        assert self.headers["Authorization"] == "Bearer test"
        body = {"id": "one"} if url.endswith("user") else [
            {"school_id":"test-school","role": role, "schools": {"name": "A", "city": "B"}}]
        return httpx.Response(200, json=body, request=httpx.Request("GET", url))

    monkeypatch.setattr(httpx.AsyncClient, "get", get)
    headers = {"Authorization": "Bearer test"}
    assert client.get("/api/v1/auth/me", headers=headers).status_code == 403
    role = "admin"
    assert client.get("/api/v1/auth/me", headers=headers).json()["school"] == "A"
