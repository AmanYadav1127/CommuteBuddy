"""
Central configuration loader for CommuteBuddy.

All college, area, fare, transit, threshold and email-domain rules live in
JSON files under ``backend/config/*.json``. Every config section carries
``source``, ``data_badge`` ("Real data", "Estimate", or "Assumed"), and
``last_verified`` so the UI and docs remain transparent.
"""

from __future__ import annotations

import csv
import json
import os
import secrets
from typing import Any, Dict, List, Optional

from dotenv import load_dotenv
from sqlalchemy.engine import URL, make_url

CONFIG_DIR = os.path.dirname(os.path.abspath(__file__))
BASE_DIR = os.path.dirname(CONFIG_DIR)

# Load /backend/.env without overriding explicit process environment variables (used by tests)
load_dotenv(os.path.join(BASE_DIR, ".env"), override=False)

# ---------------------------------------------------------------------------
# Auth / security & environment settings
# ---------------------------------------------------------------------------
# Note: Never log or expose JWT_SECRET. If missing, generate a strong ephemeral key.
JWT_SECRET = (
    os.getenv("JWT_SECRET")
    or os.getenv("COMMUTEBUDDY_SECRET")
    or secrets.token_hex(32)
)
SECRET_KEY = JWT_SECRET  # backwards-compatible alias
ALGORITHM = "HS256"
ACCESS_TOKEN_MINUTES = int(os.getenv("ACCESS_TOKEN_MINUTES", "15"))
ACCESS_TOKEN_EXPIRE_MINUTES = ACCESS_TOKEN_MINUTES
REFRESH_TOKEN_DAYS = int(os.getenv("REFRESH_TOKEN_DAYS", "7"))
FRONTEND_ORIGIN = os.getenv("FRONTEND_ORIGIN", "http://localhost:3000").strip()
COOKIE_SECURE = os.getenv("COOKIE_SECURE", "false").lower() in ("1", "true", "yes")
DEMO_MODE = os.getenv("DEMO_MODE", "false").lower() in ("1", "true", "yes")
DEMO_MODE_OTP_BANNER = (
    os.getenv("COMMUTEBUDDY_DEV_OTP", str(DEMO_MODE)).lower() in ("1", "true", "yes")
)

# ---------------------------------------------------------------------------
# HyperVerge Driving Licence Verification API
# ---------------------------------------------------------------------------
HYPERVERGE_APP_ID = (os.getenv("HYPERVERGE_APP_ID") or "").strip()
HYPERVERGE_APP_KEY = (os.getenv("HYPERVERGE_APP_KEY") or "").strip()
HYPERVERGE_DL_URL = os.getenv(
    "HYPERVERGE_DL_URL", "https://ind-verify.hyperverge.co/api/checkDL"
).strip()

# ---------------------------------------------------------------------------
# Database & ML paths (PostgreSQL via DB_URL/DB_USERNAME/DB_PASSWORD or DATABASE_URL; SQLite fallback)
# ---------------------------------------------------------------------------
_explicit_db_path = os.getenv("COMMUTEBUDDY_DB_PATH")
DB_PATH = _explicit_db_path or os.path.join(BASE_DIR, "commutebuddy.db")


def _normalize_postgres_url(raw_url: str) -> str:
    cleaned = raw_url.strip()
    if cleaned.startswith("jdbc:"):
        cleaned = cleaned[len("jdbc:"):]
    if cleaned.startswith("postgres://"):
        cleaned = "postgresql+psycopg://" + cleaned[len("postgres://"):]
    elif cleaned.startswith("postgresql://"):
        cleaned = "postgresql+psycopg://" + cleaned[len("postgresql://"):]
    return cleaned


def _resolve_database_url() -> str:
    if _explicit_db_path:
        return f"sqlite:///{_explicit_db_path}"

    env_database_url = (os.getenv("DATABASE_URL") or "").strip()
    env_db_url = (os.getenv("DB_URL") or "").strip()
    db_user = (os.getenv("DB_USERNAME") or os.getenv("PGUSER") or "").strip() or None
    db_password = os.getenv("DB_PASSWORD") or os.getenv("PGPASSWORD") or None
    db_host = (os.getenv("DB_HOST") or os.getenv("PGHOST") or "").strip()
    db_port = (os.getenv("DB_PORT") or os.getenv("PGPORT") or "5432").strip()
    db_name = (os.getenv("DB_NAME") or os.getenv("PGDATABASE") or "commute_buddy").strip()

    # Prefer DB_URL whenever it is provided and DATABASE_URL is absent or still SQLite.
    candidate = env_db_url if (env_db_url and (not env_database_url or env_database_url.startswith("sqlite"))) else (env_database_url or env_db_url)

    if candidate:
        if candidate.startswith("sqlite:///./"):
            rel = candidate[len("sqlite:///./"):]
            return f"sqlite:///{os.path.join(BASE_DIR, rel)}"
        if candidate.startswith("sqlite"):
            return candidate

        normalized = _normalize_postgres_url(candidate)
        parsed = make_url(normalized)
        if parsed.drivername.startswith("postgresql"):
            if db_user and not parsed.username:
                parsed = parsed.set(username=db_user)
            elif db_user:
                parsed = parsed.set(username=db_user)
            if db_password is not None:
                parsed = parsed.set(password=db_password)
        return parsed.render_as_string(hide_password=False)

    if db_user or db_password is not None or db_host:
        url = URL.create(
            drivername="postgresql+psycopg",
            username=db_user or "root",
            password=db_password,
            host=db_host or "localhost",
            port=int(db_port or 5432),
            database=db_name,
        )
        return url.render_as_string(hide_password=False)

    return f"sqlite:///{DB_PATH}"


DATABASE_URL = _resolve_database_url()


def safe_database_target() -> str:
    """Return DATABASE_URL with any password redacted for safe logging."""
    try:
        return make_url(DATABASE_URL).render_as_string(hide_password=True)
    except Exception:
        return "sqlite"

DATA_DIR = os.path.join(BASE_DIR, "data")
KAGGLE_DIR = os.path.join(DATA_DIR, "kaggle")
ML_DIR = os.path.join(BASE_DIR, "ml")
MODELS_DIR = os.path.join(ML_DIR, "models")
REPORTS_DIR = os.path.join(ML_DIR, "reports")

MODEL_PATH = os.path.join(MODELS_DIR, "best_model.joblib")
PREPROCESSOR_PATH = os.path.join(MODELS_DIR, "preprocessor.joblib")
FEATURE_LIST_PATH = os.path.join(MODELS_DIR, "feature_list.json")
METADATA_PATH = os.path.join(MODELS_DIR, "metadata.json")

AREA_MAPPING_PATH = os.path.join(ML_DIR, "area_mapping.json")
HOURLY_PROFILE_PATH = os.path.join(DATA_DIR, "hourly_profile.csv")
HOURLY_PROFILE_META_PATH = os.path.join(DATA_DIR, "hourly_profile_meta.json")
TRAFFIC_REAL_PATH = os.path.join(DATA_DIR, "traffic_real.csv")
TRANSIT_STOPS_CSV_PATH = os.path.join(DATA_DIR, "transit_stops.csv")

TRAIN_CUTOFF_DATE = "2024-01-01"
BEST_TIME_WINDOWS = ((6 * 60, 11 * 60), (16 * 60, 21 * 60))
SLOT_STEP_MINUTES = 15


def _load_json(filename: str) -> dict:
    path = os.path.join(CONFIG_DIR, filename)
    with open(path, "r", encoding="utf-8") as handle:
        return json.load(handle)


def get_colleges_config() -> dict:
    return _load_json("colleges.json")


def get_email_domains_config() -> dict:
    return _load_json("email_domains.json")


def get_areas_config() -> dict:
    return _load_json("areas.json")


def get_fares_config() -> dict:
    return _load_json("fares.json")


def get_transit_config() -> dict:
    """Load transit stations/stops from data/transit_stops.csv if present, else transit.json."""
    cfg = _load_json("transit.json")
    if os.path.exists(TRANSIT_STOPS_CSV_PATH):
        metro_stations: List[dict] = []
        bus_stops: List[dict] = []
        try:
            with open(TRANSIT_STOPS_CSV_PATH, "r", encoding="utf-8") as handle:
                reader = csv.DictReader(handle)
                for row in reader:
                    kind = (row.get("type") or row.get("mode") or "").strip().lower()
                    item = {
                        "name": (row.get("name") or "").strip(),
                        "lat": float(row["lat"]),
                        "lng": float(row["lng"]),
                        "corridor": (row.get("corridor") or "").strip(),
                        "line": (row.get("line") or "").strip(),
                        "source": (row.get("source") or "backend/data/transit_stops.csv").strip(),
                        "last_verified": row.get("last_verified") or None,
                    }
                    if kind == "metro":
                        metro_stations.append(item)
                    elif kind == "bus":
                        bus_stops.append(item)
            if metro_stations or bus_stops:
                cfg["metro_stations"] = metro_stations or cfg.get("metro_stations", [])
                cfg["bus_stops"] = bus_stops or cfg.get("bus_stops", [])
                cfg["source"] = "Loaded from backend/data/transit_stops.csv"
                cfg["data_badge"] = "Real data"
        except Exception:
            pass
    return cfg


def get_thresholds_config() -> dict:
    return _load_json("thresholds.json")


def get_moderation_config() -> dict:
    """Load reporting/warning/ban thresholds dynamically from thresholds.json."""
    thresholds = get_thresholds_config()
    return thresholds.get(
        "moderation",
        {
            "warning_threshold_unique_reporters": 5,
            "auto_ban_threshold_unique_reporters": 15,
            "report_expiry_days": 90,
            "max_reports_per_day": 10,
            "max_note_length": 500,
            "reasons": [
                "harassment",
                "unsafe behaviour",
                "fake profile",
                "no-show",
                "spam",
                "other",
            ],
            "admin_contact": "admin@commutebuddy.in",
        },
    )


def get_college(college_id: Optional[str] = None) -> dict:
    cfg = get_colleges_config()
    target_id = college_id or cfg.get("default_college_id", "mvit")
    for item in cfg.get("colleges", []):
        if item.get("id") == target_id or item.get("name") == target_id:
            return item
    return cfg["colleges"][0]


def get_config_summary() -> Dict[str, Any]:
    """Return full transparency metadata (source, badge, last_verified) for the UI."""
    colleges = get_colleges_config()
    domains = get_email_domains_config()
    areas = get_areas_config()
    fares = get_fares_config()
    transit = get_transit_config()
    thresholds = get_thresholds_config()
    return {
        "college": get_college(),
        "colleges": colleges.get("colleges", []),
        "other_college_label": colleges.get("other_college_label", "Other"),
        "email_domains": domains,
        "areas_meta": {
            "count": len(areas.get("areas", [])),
            "source": areas.get("source"),
            "data_badge": areas.get("data_badge"),
            "last_verified": areas.get("last_verified"),
        },
        "fares_meta": {
            "source": fares.get("source"),
            "data_badge": fares.get("data_badge"),
            "last_verified": fares.get("last_verified"),
            "modes": fares.get("modes", {}),
        },
        "transit_meta": {
            "proximity_km": transit.get("proximity_km", 2.0),
            "metro_note": transit.get("metro_note"),
            "source": transit.get("source"),
            "data_badge": transit.get("data_badge"),
            "last_verified": transit.get("last_verified"),
            "corridors": transit.get("corridors", []),
        },
        "thresholds": thresholds,
    }


# ---------------------------------------------------------------------------
# Backwards-compatible module constants loaded from JSON configs
# ---------------------------------------------------------------------------
COLLEGE = get_college()
_THRESHOLDS = get_thresholds_config()
_FARES = get_fares_config()

FREE_FLOW_SPEED_KMPH = float(_THRESHOLDS["free_flow_speed_kmph"]["value"])
HOURLY_PROFILE_MIN_LOGS = int(_THRESHOLDS["hourly_profile_min_logs"]["value"])
ROAD_FACTOR = float(_THRESHOLDS["road_factor"]["value"])
AVG_WORKING_DAYS = int(_THRESHOLDS["avg_working_days"]["value"])
CAB_SEATS = int(_THRESHOLDS["carpool_seats"]["value"])
CARPOOL_SEATS = CAB_SEATS
RIDE_LIMITS = _THRESHOLDS.get(
    "ride_limits",
    {
        "auto_max_riders": 3,
        "cab_max_riders": 4,
        "own_car_default_seats": 3,
        "own_car_per_km": 8.5,
        "bike_pillion_max_riders": 2,
    },
)

MODE_PARAMS = _FARES["modes"]
BUS_SLABS = _FARES.get("bus_slabs", [])
METRO_SLABS = _FARES["metro_slabs"]
CO2_PER_KM = _THRESHOLDS["co2_per_km"]["values"]
MATCHING_CONFIG = _THRESHOLDS["matching"]
OSRM_CONFIG = _THRESHOLDS["osrm"]
BEST_TIME_FACTORS = _THRESHOLDS.get("best_time_factors", {})
CHAT_CONFIG = _THRESHOLDS.get(
    "chat",
    {
        "max_message_length": 500,
        "rate_limit_messages": 20,
        "rate_limit_window_seconds": 60,
        "read_only_grace_days": 2,
    },
)
MODERATION_CONFIG = get_moderation_config()


def _haversine_km_simple(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    import math
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlng / 2) ** 2
    )
    return 2 * 6371.0 * math.asin(math.sqrt(a))


def nearest_transit_stops(lat: float, lng: float) -> Dict[str, Any]:
    """Find nearest metro station and bus stop within transit proximity_km."""
    transit = get_transit_config()
    radius = float(transit.get("proximity_km", 2.0))

    def find_nearest(stops: List[dict]) -> Optional[dict]:
        best = None
        best_dist = float("inf")
        for s in stops:
            d = _haversine_km_simple(lat, lng, float(s["lat"]), float(s["lng"]))
            if d < best_dist:
                best_dist = d
                best = {**s, "distance_km": round(d, 2)}
        return best

    metro = find_nearest(transit.get("metro_stations", []))
    bus = find_nearest(transit.get("bus_stops", []))
    return {
        "proximity_km": radius,
        "nearest_metro": metro,
        "has_metro_nearby": bool(metro and metro["distance_km"] <= radius),
        "nearest_bus": bus,
        "has_bus_nearby": bool(bus and bus["distance_km"] <= radius),
        "metro_note": transit.get("metro_note"),
        "source": transit.get("source"),
        "data_badge": transit.get("data_badge"),
        "last_verified": transit.get("last_verified"),
    }


METRO_AREAS = {
    area["name"]
    for area in get_areas_config().get("areas", [])
    if nearest_transit_stops(area["lat"], area["lng"])["has_metro_nearby"]
}
