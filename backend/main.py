"""
CommuteBuddy FastAPI application.

Start the server:
    cd backend
    ./venv/bin/uvicorn main:app --reload --port 8000

Interactive API docs: http://localhost:8000/docs
"""

from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

import models  # noqa: F401  -- ensure all ORM models register before create_all
from config import COLLEGE
from database import Base, SessionLocal, engine
from ml.train import ensure_model
from models import User
from routes import areas, auth, dashboard, matches, ml, requests, route, safety, trips
from seed import seed


@asynccontextmanager
async def lifespan(app: FastAPI):
    Base.metadata.create_all(bind=engine)

    db = SessionLocal()
    try:
        is_empty = db.query(User).count() == 0
    finally:
        db.close()
    if is_empty:
        seed()

    ensure_model()
    yield


app = FastAPI(
    title="CommuteBuddy API",
    description=(
        "Traffic & commute assistant + carpool matcher for Sir MVIT (Bengaluru) "
        "students. Uses local Kaggle traffic data, public OSRM routing (with fallback), "
        "and zero paid APIs."
    ),
    version="2.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=False,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth.router)
app.include_router(auth.me_router)
app.include_router(areas.router)
app.include_router(route.router)
app.include_router(trips.router)
app.include_router(matches.router)
app.include_router(requests.router)
app.include_router(safety.router)
app.include_router(dashboard.router)
app.include_router(ml.router)


@app.get("/", tags=["meta"])
def root():
    return {
        "app": "CommuteBuddy API",
        "college": COLLEGE["name"],
        "short_name": COLLEGE["short_name"],
        "docs": "/docs",
        "status": "ok",
    }


@app.get("/api/health", tags=["meta"])
def health():
    return {"status": "healthy"}
