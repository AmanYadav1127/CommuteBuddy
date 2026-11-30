"""
Road distance and base duration helper using public OSRM + SQLite cache.

- Queries https://router.project-osrm.org (free, no API key)
- Throttles outbound requests (>= 1 second apart)
- Caches every result in the SQLite `distance_cache` table
- Falls back to haversine * ROAD_FACTOR (1.3) if OSRM is unreachable
- Always labels the source ("osrm" or "haversine_fallback")
"""

from __future__ import annotations

import json
import threading
import time
import urllib.request
from datetime import datetime, timedelta
from typing import Optional

from sqlalchemy.orm import Session

from config import OSRM_CONFIG, ROAD_FACTOR
from database import SessionLocal
from models import DistanceCache
from utils import haversine_km

_RATE_LOCK = threading.Lock()
_LAST_CALL_TS = 0.0


def _coord_key(lat: float, lng: float) -> str:
    return f"{lat:.5f},{lng:.5f}"


def _fetch_osrm(lat1: float, lng1: float, lat2: float, lng2: float) -> Optional[tuple[float, float]]:
    """Call public OSRM server with throttling. Returns (distance_km, duration_min) or None."""
    global _LAST_CALL_TS

    base_url = OSRM_CONFIG.get("base_url", "https://router.project-osrm.org").rstrip("/")
    min_interval = float(OSRM_CONFIG.get("min_interval_seconds", 1.0))
    timeout = float(OSRM_CONFIG.get("timeout_seconds", 5.0))

    with _RATE_LOCK:
        elapsed = time.monotonic() - _LAST_CALL_TS
        if elapsed < min_interval:
            time.sleep(min_interval - elapsed)
        _LAST_CALL_TS = time.monotonic()

        url = f"{base_url}/route/v1/driving/{lng1},{lat1};{lng2},{lat2}?overview=false"
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "CommuteBuddy-SirMVIT-Demo/1.0"},
        )
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception:
            return None

    if not isinstance(data, dict) or data.get("code") != "Ok":
        return None
    routes = data.get("routes") or []
    if not routes:
        return None

    distance_km = float(routes[0]["distance"]) / 1000.0
    duration_min = float(routes[0]["duration"]) / 60.0
    return round(max(distance_km, 0.2), 2), round(max(duration_min, 1.0), 1)


def get_road_distance(
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
    db: Optional[Session] = None,
) -> dict:
    """Return {distance_km, duration_min, source} using SQLite cache -> OSRM -> fallback."""
    if abs(lat1 - lat2) < 1e-5 and abs(lng1 - lng2) < 1e-5:
        return {"distance_km": 0.5, "duration_min": 2.0, "source": "osrm"}

    origin_key = _coord_key(lat1, lng1)
    dest_key = _coord_key(lat2, lng2)

    own_session = db is None
    if own_session:
        db = SessionLocal()

    try:
        # 1. Check SQLite cache
        cached = (
            db.query(DistanceCache)
            .filter(
                DistanceCache.origin_key == origin_key,
                DistanceCache.dest_key == dest_key,
            )
            .order_by(DistanceCache.created_at.desc())
            .first()
        )
        if cached is not None:
            # Always trust cached OSRM; only re-try fallback after 15 minutes
            if cached.source == "osrm" or (
                datetime.utcnow() - cached.created_at < timedelta(minutes=15)
            ):
                return {
                    "distance_km": round(float(cached.distance_km), 2),
                    "duration_min": round(float(cached.duration_min), 1),
                    "source": cached.source,
                }

        # 2. Query OSRM
        osrm_res = _fetch_osrm(lat1, lng1, lat2, lng2)
        if osrm_res is not None:
            dist_km, dur_min = osrm_res
            source = "osrm"
        else:
            # 3. Fallback: haversine * 1.3
            straight = haversine_km(lat1, lng1, lat2, lng2)
            dist_km = round(max(straight * ROAD_FACTOR, 0.5), 2)
            dur_min = round(max(dist_km / 25.0 * 60.0, 2.0), 1)
            source = "haversine_fallback"

        # Save to SQLite cache
        row = DistanceCache(
            origin_key=origin_key,
            dest_key=dest_key,
            distance_km=dist_km,
            duration_min=dur_min,
            source=source,
        )
        db.add(row)
        db.commit()

        return {
            "distance_km": dist_km,
            "duration_min": dur_min,
            "source": source,
        }
    finally:
        if own_session:
            db.close()
