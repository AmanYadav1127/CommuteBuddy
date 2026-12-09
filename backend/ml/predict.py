"""Load the Kaggle-trained area model and expose prediction helpers (multi-college aware)."""

from __future__ import annotations

import json
import math
import os
from datetime import date as Date
from datetime import datetime
from typing import List, Optional, Tuple

import joblib
import pandas as pd

from config import (
    BEST_TIME_FACTORS,
    BEST_TIME_WINDOWS,
    FEATURE_LIST_PATH,
    FREE_FLOW_SPEED_KMPH,
    METADATA_PATH,
    MODEL_PATH,
    SLOT_STEP_MINUTES,
)
from distance import get_road_distance
from ml.area_mapping import reference_speed_kmph, resolve_area
from ml.hourly_profile import (
    hourly_average_multiplier,
    load_profile,
    multiplier_for_slot,
    profile_metadata,
    profile_source,
    profile_source_label,
)
from utils import minutes_since_midnight, minutes_to_hhmm

_MODEL = None
_METADATA: Optional[dict] = None
_FEATURE_LIST: Optional[List[str]] = None


def invalidate_model_cache() -> None:
    global _MODEL, _METADATA, _FEATURE_LIST
    _MODEL = None
    _METADATA = None
    _FEATURE_LIST = None


def get_model():
    global _MODEL
    if _MODEL is None:
        if not os.path.exists(MODEL_PATH):
            from ml.train import train_model

            train_model()
        _MODEL = joblib.load(MODEL_PATH)
    return _MODEL


def get_metadata() -> dict:
    global _METADATA
    if _METADATA is None:
        if not os.path.exists(METADATA_PATH):
            from ml.train import train_model

            train_model()
        with open(METADATA_PATH, "r", encoding="utf-8") as handle:
            _METADATA = json.load(handle)
    return _METADATA


def get_feature_list() -> List[str]:
    global _FEATURE_LIST
    if _FEATURE_LIST is None:
        if os.path.exists(FEATURE_LIST_PATH):
            with open(FEATURE_LIST_PATH, "r", encoding="utf-8") as handle:
                data = json.load(handle)
                _FEATURE_LIST = list(data["all"])
        else:
            _FEATURE_LIST = list(get_metadata()["features"]["all"])
    return _FEATURE_LIST


def model_metrics() -> dict:
    metadata = get_metadata()
    best = metadata["best_model"]
    return {
        "model": best["name"],
        "target": "Average Speed",
        "target_unit": "km/h",
        "mae_kmph": best["test_mae"],
        "rmse_kmph": best["rmse"],
        "r2": best["r2"],
        "cv_mae_kmph": best["cv_mae"],
        "n_samples": metadata["dataset"]["rows"],
        "n_features": len(get_feature_list()),
        "reference_speed_kmph": FREE_FLOW_SPEED_KMPH,
        "hourly_profile_source": profile_source(),
    }


def model_report() -> dict:
    metadata = get_metadata()
    charts = metadata.get("charts", [])
    return {
        **metadata,
        "hourly_profile": profile_metadata(),
        "data_sources": {
            "area_model": "real Kaggle data (pre-trip features)",
            "hourly_profile": profile_source(),
            "hourly_profile_label": profile_source_label(),
        },
        "chart_urls": {name: f"/api/ml/reports/{name}" for name in charts},
    }


def _is_college_point(point: dict, college_coords: Optional[tuple[float, float]] = None) -> bool:
    if point.get("is_college"):
        return True
    name = (point.get("name") or "").lower()
    if any(tok in name for tok in ("mvit", "rvce", "bmsce", "pes", "dsce", "msrit", "bnmit", "campus", "college", "university", "institute")):
        return True
    if college_coords is not None:
        dist = math.hypot(
            float(point["lat"]) - float(college_coords[0]),
            float(point["lng"]) - float(college_coords[1]),
        )
        return dist < 0.015
    return False


def detect_direction(
    origin: dict,
    destination: dict,
    college_coords: Optional[tuple[float, float]] = None,
) -> str:
    dest_is_college = _is_college_point(destination, college_coords)
    orig_is_college = _is_college_point(origin, college_coords)
    if dest_is_college and not orig_is_college:
        return "to_college"
    if orig_is_college and not dest_is_college:
        return "from_college"
    return "general"


def _predict_area_speed(
    app_area: str,
    lat: float,
    lng: float,
    trip_date: Date,
    rain: bool,
) -> dict:
    mapping = resolve_area(app_area, lat=lat, lng=lng)
    weekday = trip_date.weekday()
    month = trip_date.month
    weather = "Rain" if rain else "Clear"
    features = get_feature_list()

    rows = [
        {
            "area": mapping["kaggle_area"],
            "road": road,
            "weather": weather,
            "roadwork": "No",
            "weekday": weekday,
            "month": month,
            "is_weekend": 1 if weekday >= 5 else 0,
        }
        for road in mapping["roads"]
    ]

    frame = pd.DataFrame(rows)[features]
    predictions = get_model().predict(frame)
    speed = float(sum(float(v) for v in predictions) / len(predictions))
    if not math.isfinite(speed):
        speed = 38.0
    speed = max(8.0, min(speed, 100.0))

    kaggle_ref = reference_speed_kmph()
    sev_min = float(BEST_TIME_FACTORS.get("severity_min", 1.0))
    sev_max = float(BEST_TIME_FACTORS.get("severity_max", 4.0))
    severity = max(sev_min, min(kaggle_ref / speed, sev_max))

    return {
        "app_area": app_area,
        "kaggle_area": mapping["kaggle_area"],
        "fallback": mapping["fallback"],
        "fallback_distance_km": mapping["distance_km"],
        "roads": mapping["roads"],
        "predicted_speed_kmph": round(speed, 1),
        "severity": round(severity, 3),
    }


def predict_trip(
    origin: dict,
    destination: dict,
    trip_date: Date,
    rain: bool,
    db=None,
    college_id: Optional[int] = None,
    college_coords: Optional[tuple[float, float]] = None,
) -> dict:
    origin_info = _predict_area_speed(
        origin["name"], origin["lat"], origin["lng"], trip_date, rain
    )
    destination_info = _predict_area_speed(
        destination["name"],
        destination["lat"],
        destination["lng"],
        trip_date,
        rain,
    )

    dist_info = get_road_distance(
        origin["lat"],
        origin["lng"],
        destination["lat"],
        destination["lng"],
        db=db,
        college_id=college_id,
    )
    distance_km = float(dist_info["distance_km"])
    free_flow_speed = float(FREE_FLOW_SPEED_KMPH)
    free_flow_minutes = max(distance_km / free_flow_speed * 60.0, 2.0)

    direction = detect_direction(origin, destination, college_coords=college_coords)
    is_weekend = trip_date.weekday() >= 5

    severity = 0.6 * origin_info["severity"] + 0.4 * destination_info["severity"]
    if rain:
        severity *= float(BEST_TIME_FACTORS.get("rain_multiplier", 1.18))
    if is_weekend:
        severity = 1.0 + (severity - 1.0) * 0.75

    sev_min = float(BEST_TIME_FACTORS.get("severity_min", 1.0))
    sev_max = float(BEST_TIME_FACTORS.get("severity_max", 4.0))
    severity = max(sev_min, min(severity, sev_max))
    base_minutes = free_flow_minutes * severity

    return {
        "origin": origin_info,
        "destination": destination_info,
        "direction": direction,
        "is_weekend": is_weekend,
        "distance_km": distance_km,
        "distance_source": dist_info["source"],
        "reference_speed_kmph": free_flow_speed,
        "free_flow_minutes": round(free_flow_minutes, 1),
        "severity": round(severity, 3),
        "base_minutes": round(base_minutes, 1),
        "predicted_speed_kmph": round(free_flow_speed / severity, 1),
        "assumptions": [
            f"Free-flow baseline speed: {free_flow_speed} km/h (Bengaluru arterial estimate).",
            "Rain toggle applies a 1.18x congestion slowdown on top of the Kaggle weather feature.",
            f"Direction detected: {direction} (AM peak stronger inbound, PM peak stronger outbound).",
            "Weekends apply reduced peak congestion compared to Mon-Fri.",
        ],
    }


def _slot_minutes(windows=BEST_TIME_WINDOWS, step: int = SLOT_STEP_MINUTES) -> List[int]:
    minutes: List[int] = []
    for start, end in windows:
        minutes.extend(range(start, end + 1, step))
    return minutes


def _clamp_minutes(raw_minutes: float, free_flow_minutes: float) -> int:
    max_cap = int(BEST_TIME_FACTORS.get("max_minutes_cap", 300))
    floor_min = int(math.ceil(free_flow_minutes))
    val = int(round(raw_minutes))
    return max(floor_min, min(val, max_cap))


def best_time_slots(
    origin: dict,
    destination: dict,
    trip_date: Date,
    rain: bool,
    windows=BEST_TIME_WINDOWS,
    step: int = SLOT_STEP_MINUTES,
    db=None,
    college_id: Optional[int] = None,
    college_coords: Optional[tuple[float, float]] = None,
) -> Tuple[List[dict], dict]:
    context = predict_trip(
        origin,
        destination,
        trip_date,
        rain,
        db=db,
        college_id=college_id,
        college_coords=college_coords,
    )
    slots = []
    for minute in _slot_minutes(windows, step):
        multiplier = multiplier_for_slot(
            minute,
            is_weekend=context["is_weekend"],
            direction=context["direction"],
        )
        predicted = _clamp_minutes(
            context["base_minutes"] * multiplier, context["free_flow_minutes"]
        )
        slots.append(
            {
                "minute": minute,
                "time": minutes_to_hhmm(minute),
                "hour": round(minute / 60.0, 2),
                "predicted_minutes": predicted,
                "hourly_multiplier": round(multiplier, 3),
                "severity": context["severity"],
                "predicted_speed_kmph": round(
                    context["distance_km"] / max(predicted / 60.0, 0.02), 1
                ),
                "is_best": False,
                "is_usual": False,
            }
        )

    if slots:
        best = min(slots, key=lambda slot: slot["predicted_minutes"])
        for slot in slots:
            slot["is_best"] = slot["minute"] == best["minute"]

    return slots, context


def predict_at_time(
    origin: dict,
    destination: dict,
    trip_date: Date,
    rain: bool,
    departure_time: str,
    db=None,
    college_id: Optional[int] = None,
    college_coords: Optional[tuple[float, float]] = None,
) -> dict:
    context = predict_trip(
        origin,
        destination,
        trip_date,
        rain,
        db=db,
        college_id=college_id,
        college_coords=college_coords,
    )
    minute = minutes_since_midnight(departure_time)
    multiplier = multiplier_for_slot(
        minute,
        is_weekend=context["is_weekend"],
        direction=context["direction"],
    )
    predicted = _clamp_minutes(
        context["base_minutes"] * multiplier, context["free_flow_minutes"]
    )
    return {
        "minute": minute,
        "time": minutes_to_hhmm(minute),
        "hourly_multiplier": round(multiplier, 3),
        "predicted_minutes": predicted,
        "context": context,
    }


def traffic_multiplier(
    origin: dict,
    destination: dict,
    hour: float,
    trip_date: Date,
    rain: bool,
    distance_km: float,
    db=None,
    college_id: Optional[int] = None,
    college_coords: Optional[tuple[float, float]] = None,
) -> float:
    context = predict_trip(
        origin,
        destination,
        trip_date,
        rain,
        db=db,
        college_id=college_id,
        college_coords=college_coords,
    )
    minute = int(round(hour * 60))
    hourly_m = multiplier_for_slot(
        minute,
        is_weekend=context["is_weekend"],
        direction=context["direction"],
    )
    multiplier = context["severity"] * hourly_m
    return float(round(min(4.0, max(1.0, multiplier)), 2))


def peak_hours(db=None) -> List[dict]:
    results = []
    for hour in range(6, 22):
        multiplier = hourly_average_multiplier(hour)
        label = datetime(2024, 1, 1, hour).strftime("%I %p").lstrip("0")
        results.append(
            {
                "hour": hour,
                "label": label,
                "avg_minutes": round(multiplier * 25.0, 1),
                "avg_multiplier": round(multiplier, 3),
                "is_peak": multiplier >= 1.28,
            }
        )
    return results


def peak_windows(peak_rows: List[dict]) -> List[str]:
    windows: List[str] = []
    start: Optional[int] = None
    previous: Optional[int] = None

    def label(hour: int) -> str:
        return datetime(2024, 1, 1, hour).strftime("%I:%M %p").lstrip("0")

    for row in peak_rows:
        if row["is_peak"]:
            if start is None:
                start = row["hour"]
            previous = row["hour"]
        else:
            if start is not None and previous is not None:
                windows.append(f"{label(start)} - {label(previous + 1)}")
            start = previous = None
    if start is not None and previous is not None:
        windows.append(f"{label(start)} - {label(previous + 1)}")
    return windows


def hourly_profile_details() -> dict:
    return {
        **profile_metadata(),
        "label": profile_source_label(),
        "rows": load_profile(),
    }


def default_weekday() -> int:
    return datetime.now().weekday()


def default_date() -> Date:
    return Date.today()
