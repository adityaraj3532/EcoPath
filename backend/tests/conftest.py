import pytest


@pytest.fixture(autouse=True)
def isolated_dispatch(tmp_path, monkeypatch):
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.setenv("ECOPATH_MODE", "demo")
    monkeypatch.setenv("ECOPATH_SQLITE", str(tmp_path / "dispatch.sqlite3"))
