"""Map CommuteBuddy areas to the areas covered by the Kaggle dataset.

The Kaggle file only has 8 areas. App areas outside those 8 use the nearest
covered area (haversine distance) and are flagged as fallbacks so the API and
UI can say "estimated from nearby area".
"""

from __future__ import annotations

import json
import os
from functools import lru_cache
from typing import Dict, Optional

from config import AREA_MAPPING_PATH, COLLEGE, get_areas_config
from utils import haversine_km


@lru_cache(maxsize=1)
def load_mapping() -> dict:
    """Load and cache ml/area_mapping.json."""
    if not os.path.exists(AREA_MAPPING_PATH):
        raise FileNotFoundError(
            f"Area mapping not found: {AREA_MAPPING_PATH}. "
            "Run `python -m ml.train` to regenerate it."
        )
    with open(AREA_MAPPING_PATH, "r", encoding="utf-8") as handle:
        return json.load(handle)


def invalidate_mapping_cache() -> None:
    load_mapping.cache_clear()


def reference_speed_kmph() -> float:
    return float(load_mapping().get("reference_speed_kmph", 50.0))


def kaggle_area_info(name: str) -> dict:
    return load_mapping()["kaggle_areas"][name]


def kaggle_areas() -> Dict[str, dict]:
    return load_mapping()["kaggle_areas"]


def app_area_names() -> list[str]:
    return sorted(load_mapping()["app_areas"].keys())


def nearest_kaggle_area(lat: float, lng: float) -> tuple[str, float]:
    """Return (kaggle_area, distance_km) for the closest covered area."""
    best_name = None
    best_distance = float("inf")
    for name, info in kaggle_areas().items():
        distance = haversine_km(lat, lng, info["lat"], info["lng"])
        if distance < best_distance:
            best_name = name
            best_distance = distance
    assert best_name is not None
    return best_name, round(best_distance, 2)


def resolve_area(
    app_area: str,
    lat: Optional[float] = None,
    lng: Optional[float] = None,
) -> dict:
    """Resolve an app area to a Kaggle area + roads + fallback flag."""
    mapping = load_mapping()
    entry = mapping["app_areas"].get(app_area)

    if entry is None:
        # Look up in config/areas.json if coords not passed
        if lat is None or lng is None:
            for item in get_areas_config().get("areas", []):
                if item["name"].lower() == app_area.strip().lower():
                    lat, lng = float(item["lat"]), float(item["lng"])
                    break
        if lat is None or lng is None:
            # College fallback
            if app_area.strip().lower() in (COLLEGE["name"].lower(), COLLEGE["short_name"].lower(), COLLEGE["area"].lower()):
                lat, lng = float(COLLEGE["lat"]), float(COLLEGE["lng"])
            else:
                raise KeyError(f"Unknown app area: {app_area}")

        kaggle_name, distance = nearest_kaggle_area(lat, lng)
        entry = {
            "kaggle_area": kaggle_name,
            "fallback": kaggle_name.lower() != app_area.strip().lower(),
            "distance_km": 0.0 if kaggle_name.lower() == app_area.strip().lower() else distance,
        }

    kaggle_name = entry["kaggle_area"]
    info = mapping["kaggle_areas"][kaggle_name]
    return {
        "app_area": app_area,
        "kaggle_area": kaggle_name,
        "fallback": bool(entry["fallback"]),
        "distance_km": float(entry["distance_km"]),
        "roads": list(info["roads"]),
        "lat": float(info["lat"]),
        "lng": float(info["lng"]),
    }
