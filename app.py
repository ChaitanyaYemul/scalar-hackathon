"""Vercel entry point for the Nearby Help API and compiled marketplace frontend."""

from pathlib import Path

from fastapi.staticfiles import StaticFiles

from backend.marketplace.main import app

dist = Path(__file__).parent / "frontend" / "marketplace" / "dist"
app.mount("/", StaticFiles(directory=dist, html=True, check_dir=False), name="marketplace")
