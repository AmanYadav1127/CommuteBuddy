"""
Road distance and base duration helper using public OSRM + college-scoped SQLite cache.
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
_GEOM_CACHE: dict[tuple[str, str], dict] = {}


def _coord_key(lat: float, lng: float) -> str:
    return f"{lat:.5f},{lng:.5f}"


def get_road_geometry(lat1: float, lng1: float, lat2: float, lng2: float) -> dict:
    """Return actual road route polyline [[lat, lng], ...] via public OSRM (with straight fallback)."""
    global _LAST_CALL_TS

    if abs(lat1 - lat2) < 1e-5 and abs(lng1 - lng2) < 1e-5:
        return {
            "points": [[lat1, lng1], [lat2, lng2]],
            "distance_km": 0.5,
            "duration_min": 2.0,
            "source": "osrm",
        }

    key = (_coord_key(lat1, lng1), _coord_key(lat2, lng2))
    cached = _GEOM_CACHE.get(key)
    if cached is not None:
        return cached

    base_url = OSRM_CONFIG.get("base_url", "https://router.project-osrm.org").rstrip("/")
    min_interval = float(OSRM_CONFIG.get("min_interval_seconds", 0.5))
    timeout = float(OSRM_CONFIG.get("timeout_seconds", 5.0))

    with _RATE_LOCK:
        elapsed = time.monotonic() - _LAST_CALL_TS
        if elapsed < min_interval:
            time.sleep(min_interval - elapsed)
        _LAST_CALL_TS = time.monotonic()

        url = (
            f"{base_url}/route/v1/driving/"
            f"{lng1},{lat1};{lng2},{lat2}?overview=full&geometries=geojson"
        )
        req = urllib.request.Request(
            url,
            headers={"User-Agent": "CommuteBuddy-MultiCollege-Demo/1.0"},
        )
        data = None
        try:
            with urllib.request.urlopen(req, timeout=timeout) as resp:
                data = json.loads(resp.read().decode("utf-8"))
        except Exception:
            data = None

    if isinstance(data, dict) and data.get("code") == "Ok":
        routes = data.get("routes") or []
        if routes and isinstance(routes[0].get("geometry"), dict):
            coords = routes[0]["geometry"].get("coordinates") or []
            points = [
                [round(float(c[1]), 6), round(float(c[0]), 6)]
                for c in coords
                if isinstance(c, (list, tuple)) and len(c) >= 2
            ]
            if len(points) >= 2:
                dist_km = round(max(float(routes[0]["distance"]) / 1000.0, 0.2), 2)
                dur_min = round(max(float(routes[0]["duration"]) / 60.0, 1.0), 1)
                res = {
                    "points": points,
                    "distance_km": dist_km,
                    "duration_min": dur_min,
                    "source": "osrm",
                }
                _GEOM_CACHE[key] = res
                return res

    straight = haversine_km(lat1, lng1, lat2, lng2)
    dist_km = round(max(straight * ROAD_FACTOR, 0.5), 2)
    dur_min = round(max(dist_km / 25.0 * 60.0, 2.0), 1)
    return {
        "points": [[round(lat1, 6), round(lng1, 6)], [round(lat2, 6), round(lng2, 6)]],
        "distance_km": dist_km,
        "duration_min": dur_min,
        "source": "haversine_fallback",
    }


def _fetch_osrm(lat1: float, lng1: float, lat2: float, lng2: float) -> Optional[tuple[float, float]]:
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
            headers={"User-Agent": "CommuteBuddy-MultiCollege-Demo/1.0"},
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
    college_id: Optional[int] = None,
) -> dict:
    """Return {distance_km, duration_min, source} using college-scoped SQLite cache -> OSRM -> fallback."""
    if abs(lat1 - lat2) < 1e-5 and abs(lng1 - lng2) < 1e-5:
        return {"distance_km": 0.5, "duration_min": 2.0, "source": "osrm"}

    origin_key = _coord_key(lat1, lng1)
    dest_key = _coord_key(lat2, lng2)

    own_session = db is None
    if own_session:
        db = SessionLocal()

    try:
        q = db.query(DistanceCache).filter(
            DistanceCache.origin_key == origin_key,
            DistanceCache.dest_key == dest_key,
        )
        if college_id is not None:
            q = q.filter(DistanceCache.college_id == college_id)

        cached = q.order_by(DistanceCache.created_at.desc()).first()
        if cached is not None:
            if cached.source == "osrm" or (
                datetime.utcnow() - cached.created_at < timedelta(minutes=15)
            ):
                return {
                    "distance_km": round(float(cached.distance_km), 2),
                    "duration_min": round(float(cached.duration_min), 1),
                    "source": cached.source,
                }

        osrm_res = _fetch_osrm(lat1, lng1, lat2, lng2)
        if osrm_res is not None:
            dist_km, dur_min = osrm_res
            source = "osrm"
        else:
            straight = haversine_km(lat1, lng1, lat2, lng2)
            dist_km = round(max(straight * ROAD_FACTOR, 0.5), 2)
            dur_min = round(max(dist_km / 25.0 * 60.0, 2.0), 1)
            source = "haversine_fallback"

        row = DistanceCache(
            college_id=college_id,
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
