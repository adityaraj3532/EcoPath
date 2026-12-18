"""Serve the committed offline build and live API together, without Node."""

from pathlib import Path

from fastapi.responses import FileResponse

from .main import app

bundle = Path(__file__).resolve().parents[2] / "EcoRoute.html"


@app.get("/", include_in_schema=False)
def website():
    return FileResponse(
        bundle, media_type="text/html", headers={"Cache-Control": "no-cache"}
    )
