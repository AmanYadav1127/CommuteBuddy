"""Load the Kaggle-trained area model and expose prediction helpers.

The model predicts daily **average speed (km/h)** from strictly pre-trip features.
We convert speed to a traffic severity multiplier and scale across the day
with the hourly multiplier profile (traffic_real.csv -> user-logged -> assumed).
"""

from __future__ import annotations

import json
import os
from datetime import date as Date
from datetime import datetime
from typing import List, Optional, Tuple

import joblib
import pandas as pd

from config import (
    BEST_TIME_WINDOWS,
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
    multiplier_for_minute,
    profile_metadata,
    profile_source,
    profile_source_label,
)
from utils import minutes_since_midnight, minutes_to_hhmm

CATEGORICAL_FEATURES = ["area", "road", "weather", "roadwork"]
NUMERIC_FEATURES = ["weekday", "month", "is_weekend"]
FEATURES = CATEGORICAL_FEATURES + NUMERIC_FEATURES

_MODEL = None
_METADATA: Optional[dict] = None


def invalidate_model_cache() -> None:
    global _MODEL, _METADATA
    _MODEL = None
    _METADATA = None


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
        "n_features": len(metadata["features"]["all"]),
        "reference_speed_kmph": metadata.get(
            "reference_speed_kmph", FREE_FLOW_SPEED_KMPH
        ),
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

    frame = pd.DataFrame(rows)[FEATURES]
    predictions = get_model().predict(frame)
    speed = float(sum(float(v) for v in predictions) / len(predictions))
    speed = max(5.0, min(speed, 100.0))

    reference = reference_speed_kmph()
    severity = max(1.0, min(reference / speed, 3.0))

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
        origin["lat"], origin["lng"], destination["lat"], destination["lng"], db=db
    )
    distance_km = dist_info["distance_km"]
    reference = reference_speed_kmph()
    free_flow_minutes = max(distance_km / reference * 60.0, 1.0)

    severity = (origin_info["severity"] + destination_info["severity"]) / 2.0
    severity = max(1.0, min(severity, 3.0))
    base_minutes = free_flow_minutes * severity

    return {
        "origin": origin_info,
        "destination": destination_info,
        "distance_km": distance_km,
        "distance_source": dist_info["source"],
        "reference_speed_kmph": reference,
        "free_flow_minutes": round(free_flow_minutes, 1),
        "severity": round(severity, 3),
        "base_minutes": round(base_minutes, 1),
        "predicted_speed_kmph": round(reference / severity, 1),
        "assumptions": [
            "Weather is 'Rain' when the rain toggle is on, otherwise 'Clear'.",
            "Scheduled roadwork is assumed 'No' (not supplied in request).",
            "Strictly pre-trip features used (no contemporaneous leakage).",
        ],
    }


def _slot_minutes(windows=BEST_TIME_WINDOWS, step: int = SLOT_STEP_MINUTES) -> List[int]:
    minutes: List[int] = []
    for start, end in windows:
        minutes.extend(range(start, end + 1, step))
    return minutes


def best_time_slots(
    origin: dict,
    destination: dict,
    trip_date: Date,
    rain: bool,
    windows=BEST_TIME_WINDOWS,
    step: int = SLOT_STEP_MINUTES,
    db=None,
) -> Tuple[List[dict], dict]:
    """Return 15-minute slots for 06:00-11:00 and 16:00-21:00."""
    context = predict_trip(origin, destination, trip_date, rain, db=db)
    slots = []
    for minute in _slot_minutes(windows, step):
        multiplier = multiplier_for_minute(minute)
        predicted = context["base_minutes"] * multiplier
        slots.append(
            {
                "minute": minute,
                "time": minutes_to_hhmm(minute),
                "hour": round(minute / 60.0, 2),
                "predicted_minutes": int(round(predicted)),
                "hourly_multiplier": round(multiplier, 3),
                "severity": context["severity"],
                "predicted_speed_kmph": context["predicted_speed_kmph"],
                "is_best": False,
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
) -> dict:
    context = predict_trip(origin, destination, trip_date, rain, db=db)
    minute = minutes_since_midnight(departure_time)
    multiplier = multiplier_for_minute(minute)
    return {
        "minute": minute,
        "time": minutes_to_hhmm(minute),
        "hourly_multiplier": round(multiplier, 3),
        "predicted_minutes": int(round(context["base_minutes"] * multiplier)),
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
) -> float:
    context = predict_trip(origin, destination, trip_date, rain, db=db)
    minute = int(round(hour * 60))
    multiplier = context["severity"] * multiplier_for_minute(minute)
    return float(round(min(3.0, max(1.0, multiplier)), 2))


def peak_hours(db=None) -> List[dict]:
    results = []
    for hour in range(6, 22):
        multiplier = hourly_average_multiplier(hour)
        label = datetime(2024, 1, 1, hour).strftime("%-I %p")
        results.append(
            {
                "hour": hour,
                "label": label,
                "avg_minutes": round(multiplier * 30.0, 1),
                "avg_multiplier": round(multiplier, 3),
                "is_peak": multiplier >= 1.15,
            }
        )
    return results


def peak_windows(peak_rows: List[dict]) -> List[str]:
    windows: List[str] = []
    start: Optional[int] = None
    previous: Optional[int] = None

    def label(hour: int) -> str:
        return datetime(2024, 1, 1, hour).strftime("%-I:%M %p")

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
