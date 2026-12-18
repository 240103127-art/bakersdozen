"""Entry point for Vercel: it loads the FastAPI app that lives in backend/app.py.

Running locally is unchanged: `cd backend && uvicorn app:app --reload`.
"""
import sys
from pathlib import Path

# backend/ modules import each other by plain name (`import club`, `from db import ...`)
sys.path.insert(0, str(Path(__file__).resolve().parent / "backend"))

from app import app  # noqa: E402,F401
