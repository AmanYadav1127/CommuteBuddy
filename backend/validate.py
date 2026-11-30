"""
Validate CommuteBuddy travel-time and fare estimates against a ground-truth CSV.

Usage:
    cd backend
    ./venv/bin/python validate.py [path/to/validation.csv]

Default CSV: backend/data/validation_template.csv
Required columns:
    origin, destination, time, google_maps_minutes, actual_fare
Optional column:
    mode (bus | auto | cab | bike | metro; defaults to cab)
"""

from __future__ import annotations

import csv
import os
import sys

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

import models  # noqa: F401
from database import Base, SessionLocal, engine
from ml.predict import default_weekday
from services import build_route_options


def run_validation(csv_path: str) -> dict:
    if not os.path.exists(csv_path):
        raise FileNotFoundError(f"Validation CSV not found: {csv_path}")

    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    rows = []
    try:
        with open(csv_path, "r", encoding="utf-8") as handle:
            reader = csv.DictReader(handle)
            for idx, item in enumerate(reader, start=1):
                origin = (item.get("origin") or "").strip()
                destination = (item.get("destination") or "").strip() or None
                dep_time = (item.get("time") or "08:30").strip()
                mode = (item.get("mode") or "cab").strip().lower()
                actual_min = float(item["google_maps_minutes"])
                actual_fare = float(item["actual_fare"])

                res = build_route_options(
                    db,
                    home_area_name=origin,
                    departure_time=dep_time,
                    weekday=default_weekday(),
                    rain=False,
                    destination_area_name=destination,
                )
                option = next(
                    (o for o in res["options"] if o["mode"] == mode),
                    res["options"][0],
                )
                pred_min = float(option["time_minutes"])
                pred_fare = float(option["cost"])
                rows.append(
                    {
                        "row": idx,
                        "origin": origin,
                        "destination": res["destination_area"],
                        "time": dep_time,
                        "mode": option["mode"],
                        "actual_min": actual_min,
                        "pred_min": pred_min,
                        "err_min": abs(pred_min - actual_min),
                        "actual_fare": actual_fare,
                        "pred_fare": pred_fare,
                        "err_fare": abs(pred_fare - actual_fare),
                    }
                )
    finally:
        db.close()

    if not rows:
        print("[validate] CSV has no data rows.")
        return {"count": 0, "time_mae_min": 0.0, "fare_mae_inr": 0.0}

    time_mae = sum(r["err_min"] for r in rows) / len(rows)
    fare_mae = sum(r["err_fare"] for r in rows) / len(rows)

    print("\nCommuteBuddy Validation Report")
    print("=" * 84)
    print(f"CSV: {csv_path} ({len(rows)} rows)")
    print(
        f"{'#':>2s}  {'Origin':16s} {'Mode':6s} {'Time':5s} "
        f"{'GMaps':>6s} {'EstMin':>6s} {'|Err|':>6s} "
        f"{'Act₹':>6s} {'Est₹':>6s} {'|Err|':>6s}"
    )
    for r in rows:
        print(
            f"{r['row']:2d}  {r['origin'][:16]:16s} {r['mode']:6s} {r['time']:5s} "
            f"{r['actual_min']:6.1f} {r['pred_min']:6.1f} {r['err_min']:6.1f} "
            f"{r['actual_fare']:6.1f} {r['pred_fare']:6.1f} {r['err_fare']:6.1f}"
        )
    print("-" * 84)
    print(f"Time MAE : {time_mae:.2f} minutes")
    print(f"Fare MAE : ₹{fare_mae:.2f}")
    print("=" * 84 + "\n")

    return {
        "count": len(rows),
        "time_mae_min": round(time_mae, 2),
        "fare_mae_inr": round(fare_mae, 2),
    }


if __name__ == "__main__":
    default_csv = os.path.join(
        os.path.dirname(os.path.abspath(__file__)),
        "data",
        "validation_template.csv",
    )
    target = sys.argv[1] if len(sys.argv) > 1 else default_csv
    run_validation(target)
