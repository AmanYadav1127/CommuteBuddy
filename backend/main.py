"""
CommuteBuddy FastAPI application (multi-college + hardened cookie/session/CSRF auth).

Start the server:
    cd backend
    ./venv/bin/uvicorn main:app --reload --port 8000
"""

from contextlib import asynccontextmanager
import hmac

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import JSONResponse

import config
import models  # noqa: F401
from database import Base, SessionLocal, engine
from migrate_chat import run_chat_migration
from migrate_dl_verification import run_dl_verification_migration
from migrate_multi_college import run_migration
from migrate_reports import run_reports_migration
from migrate_ride_dates import run_ride_dates_migration
from ml.train import ensure_model
from models import User
from routes import (
    areas,
    auth,
    chat,
    colleges,
    dashboard,
    dl_verification,
    matches,
    ml,
    requests,
    route,
    safety,
    trips,
)
from security import (
    ACCESS_COOKIE_NAME,
    CSRF_COOKIE_NAME,
    CSRF_HEADER_NAME,
    REFRESH_COOKIE_NAME,
)
from seed import seed, seed_areas

SAFE_METHODS = {"GET", "HEAD", "OPTIONS"}
PREAUTH_PUBLIC_PATHS = {
    "/api/auth/login",
    "/api/auth/admin-login",
    "/api/auth/signup",
    "/api/auth/request-otp",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/ml/best-time",
    "/api/route/compare",
    "/api/areas/ensure",
    "/api/colleges/ensure",
    "/api/dl/verify",
    "/api/dl/submit-review",
}


@asynccontextmanager
async def lifespan(app: FastAPI):
    print(f"[startup] Database target: {config.safe_database_target()}")
    Base.metadata.create_all(bind=engine)
    run_migration()
    run_ride_dates_migration()
    run_dl_verification_migration()
    run_chat_migration()
    run_reports_migration()

    db = SessionLocal()
    try:
        is_empty = db.query(User).count() == 0
        if not is_empty:
            seed_areas(db)
    finally:
        db.close()
    if is_empty:
        seed()

    ensure_model()
    yield


app = FastAPI(
    title="CommuteBuddy API",
    description=(
        "Multi-college traffic & commute assistant + carpool matcher for Bengaluru "
        "college students. Uses local Kaggle traffic data, public OSRM routing (with fallback), "
        "and zero paid APIs."
    ),
    version="2.2.0",
    lifespan=lifespan,
)


@app.exception_handler(Exception)
async def unhandled_exception_handler(_request: Request, _exc: Exception):
    # Never expose raw stack traces or internal errors in production responses
    return JSONResponse(status_code=500, content={"detail": "Internal server error"})


@app.middleware("http")
async def csrf_and_security_headers_middleware(request: Request, call_next):
    # Double-submit CSRF check on mutating requests using cookie auth
    if request.method not in SAFE_METHODS:
        auth_header = request.headers.get("authorization") or ""
        has_bearer = auth_header.lower().startswith("bearer ")
        cookie_csrf = request.cookies.get(CSRF_COOKIE_NAME)
        header_csrf = request.headers.get(CSRF_HEADER_NAME)
        has_session_cookie = bool(
            request.cookies.get(ACCESS_COOKIE_NAME)
            or request.cookies.get(REFRESH_COOKIE_NAME)
        )
        path = request.url.path

        # Enforce CSRF when:
        # 1) Refreshing via cookie, or
        # 2) Any browser cookie-based mutation (no explicit Bearer override), or
        # 3) Any non-preauth route without Bearer header
        must_verify_csrf = (
            path == "/api/auth/refresh"
            or (
                path in ("/api/dl/verify", "/api/dl/submit-review")
                and has_session_cookie
                and not has_bearer
            )
            or (not has_bearer and path not in PREAUTH_PUBLIC_PATHS)
            or (bool(header_csrf) and bool(cookie_csrf))
        )

        if must_verify_csrf:
            if (
                not cookie_csrf
                or not header_csrf
                or not hmac.compare_digest(cookie_csrf, header_csrf)
            ):
                return JSONResponse(
                    status_code=403,
                    content={"detail": "CSRF validation failed"},
                )

    response = await call_next(request)

    # Hardened security response headers
    response.headers["X-Content-Type-Options"] = "nosniff"
    response.headers["X-Frame-Options"] = "DENY"
    response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
    response.headers["Permissions-Policy"] = (
        "geolocation=(self), camera=(), microphone=()"
    )
    response.headers["Content-Security-Policy"] = (
        "default-src 'self'; "
        "img-src 'self' data: https://*.tile.openstreetmap.org; "
        "style-src 'self' 'unsafe-inline'; "
        "script-src 'self'; "
        "font-src 'self' https://fonts.gstatic.com data:; "
        "frame-ancestors 'none'"
    )
    if config.COOKIE_SECURE:
        response.headers["Strict-Transport-Security"] = (
            "max-age=31536000; includeSubDomains"
        )
    return response


allowed_origins = [
    origin.strip()
    for origin in config.FRONTEND_ORIGIN.split(",")
    if origin.strip()
]

app.add_middleware(
    CORSMiddleware,
    allow_origins=allowed_origins,
    allow_credentials=True,
    allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
    allow_headers=["Content-Type", "Authorization", "X-CSRF-Token"],
    expose_headers=["X-CSRF-Token"],
)

app.include_router(auth.router)
app.include_router(auth.me_router)
app.include_router(colleges.router)
app.include_router(areas.router)
app.include_router(route.router)
app.include_router(trips.router)
app.include_router(matches.router)
app.include_router(requests.router)
app.include_router(safety.router)
app.include_router(chat.router)
app.include_router(dashboard.router)
app.include_router(dl_verification.router)
app.include_router(dl_verification.admin_router)
app.include_router(ml.router)


@app.get("/", tags=["meta"])
def root():
    return {
        "app": "CommuteBuddy API",
        "multi_college": True,
        "docs": "/docs",
        "status": "ok",
    }


@app.get("/api/health", tags=["meta"])
def health():
    return {"status": "healthy"}
