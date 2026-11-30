"""Tests for Part A: Best Time to Leave ML pipeline and endpoint."""

import math
import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from main import app
from ml.area_mapping import resolve_area

client = TestClient(app)


def _best_time(payload: dict) -> dict:
    res = client.post("/api/ml/best-time", json=payload)
    assert res.status_code == 200, res.text
    return res.json()


def test_output_shape_and_no_nan_or_negative():
    data = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    slots = data["slots"]
    # 06:00-11:00 (21 slots) + 16:00-21:00 (21 slots) = 42 slots
    assert len(slots) == 42
    assert any(s["is_best"] for s in slots)
    assert any(s["is_usual"] for s in slots)
    assert data["savings_minutes"] >= 0
    assert data["best_minutes"] >= math.ceil(data["free_flow_minutes"])

    for s in slots:
        assert s["predicted_minutes"] > 0
        assert not math.isnan(s["predicted_minutes"])
        assert not math.isnan(s["severity"])
        assert not math.isnan(s["hourly_multiplier"])
        assert 1.0 <= s["severity"] <= 4.0
        assert s["hourly_multiplier"] >= 1.0


def test_monotonic_sanity_peak_slower_than_6am():
    data = _best_time(
        {
            "origin_area": "Hebbal",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    by_time = {s["time"]: s["predicted_minutes"] for s in data["slots"]}
    assert by_time["08:30"] > by_time["06:00"]
    assert by_time["18:00"] > by_time["06:00"]


def test_rain_not_faster_than_dry():
    dry = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    rain = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": True,
            "usual_departure": "08:30",
        }
    )
    assert rain["usual_minutes"] > dry["usual_minutes"]
    assert rain["severity"] > dry["severity"]
    for r_s, d_s in zip(rain["slots"], dry["slots"]):
        assert r_s["predicted_minutes"] >= d_s["predicted_minutes"]


def test_longer_distance_not_faster():
    short_trip = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    longer_trip = _best_time(
        {
            "origin_area": "Whitefield",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    assert longer_trip["distance_km"] > short_trip["distance_km"]
    assert longer_trip["usual_minutes"] > short_trip["usual_minutes"]
    assert longer_trip["best_minutes"] > short_trip["best_minutes"]


def test_each_input_changes_output():
    base = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",  # Tuesday, Dec
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    diff_origin = _best_time(
        {
            "origin_area": "Majestic",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    diff_dest = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Indiranagar",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    diff_weekend = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-05",  # Saturday
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    diff_month = _best_time(
        {
            "origin_area": "Koramangala",
            "destination_area": "Whitefield",
            "date": "2026-05-05",  # May (Tuesday)
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    diff_month_dec = _best_time(
        {
            "origin_area": "Koramangala",
            "destination_area": "Whitefield",
            "date": "2026-12-01",  # Dec (Tuesday)
            "rain": False,
            "usual_departure": "08:30",
        }
    )
    diff_dir = _best_time(
        {
            "origin_area": "Sir MVIT Campus (Nellukunte)",
            "destination_area": "Yelahanka",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:30",
        }
    )

    assert diff_origin["usual_minutes"] != base["usual_minutes"]
    assert diff_dest["usual_minutes"] != base["usual_minutes"]
    assert diff_weekend["usual_minutes"] < base["usual_minutes"]
    assert diff_month["severity"] != diff_month_dec["severity"]
    assert diff_dir["direction"] != base["direction"]
    assert diff_dir["usual_minutes"] != base["usual_minutes"]


def test_unseen_area_fallback_and_already_best_message():
    mapped = resolve_area("Some Unseen Bengaluru Locality", lat=13.09, lng=77.59)
    assert mapped["fallback"] is True
    assert mapped["kaggle_area"] == "Hebbal"

    already_best = _best_time(
        {
            "origin_area": "Yelahanka",
            "destination_area": "Sir MVIT Campus (Nellukunte)",
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "06:00",
        }
    )
    assert already_best["savings_minutes"] == 0
    assert "already the best slot" in already_best["explanation"].lower()
