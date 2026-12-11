"""ML-powered endpoints: best time to leave, model report, retrain, commute logs (multi-college aware)."""

from __future__ import annotations

import os
from datetime import datetime
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from auth import get_current_user, get_optional_current_user, require_admin
from config import DATA_DIR, DEMO_MODE_OTP_BANNER, HOURLY_PROFILE_MIN_LOGS, REPORTS_DIR
from database import get_db
from ml.hourly_profile import (
    build_and_save as build_hourly_profile,
    invalidate_cache as invalidate_profile_cache,
    profile_source,
    profile_source_label,
)
from ml.matching import find_matches
from ml.predict import (
    best_time_slots,
    default_weekday,
    get_metadata,
    invalidate_model_cache,
    model_metrics,
    model_report,
    peak_hours,
    peak_windows,
    predict_at_time,
)
from models import College, CommuteLog, User
from schemas import (
    AreaMappingInfo,
    BestTimeRequest,
    BestTimeResponse,
    CommuteLogRequest,
    DataSources,
    MatchRequest,
    MatchResponse,
    PeakHour,
    PeakHoursResponse,
    RetrainResponse,
)
from serializers import commute_log_to_out
from services import get_area, resolve_college
from utils import minutes_since_midnight

router = APIRouter(prefix="/api/ml", tags=["ml"])


def _area_or_college_point(db: Session, name: Optional[str], college: College) -> dict:
    if not name or name.strip().lower() in (
        college.name.lower(),
        college.short_name.lower(),
        "my college",
        "college",
    ):
        return {
            "name": college.name,
            "lat": float(college.lat),
            "lng": float(college.lng),
            "is_college": True,
        }

    matched_col = (
        db.query(College)
        .filter(
            (College.name.ilike(name.strip()))
            | (College.short_name.ilike(name.strip()))
        )
        .first()
    )
    if matched_col:
        return {
            "name": matched_col.name,
            "lat": float(matched_col.lat),
            "lng": float(matched_col.lng),
            "is_college": True,
        }

    area = get_area(db, name)
    if area is None:
        raise HTTPException(status_code=404, detail=f"Unknown area: {name}")
    return {"name": area.name, "lat": area.lat, "lng": area.lng, "is_college": False}


@router.post("/best-time", response_model=BestTimeResponse)
def best_time(
    payload: BestTimeRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    college_id = payload.college_id or (current_user.college_id if current_user else None)
    college = resolve_college(db, college_id)
    college_coords = (float(college.lat), float(college.lng))

    origin = _area_or_college_point(db, payload.origin_area, college)
    destination = _area_or_college_point(db, payload.destination_area, college)
    if (
        payload.destination_area
        and origin["name"].strip().lower() == destination["name"].strip().lower()
    ):
        raise HTTPException(
            status_code=400, detail="Origin and destination cannot be the same."
        )

    slots, context = best_time_slots(
        origin,
        destination,
        trip_date=payload.date,
        rain=payload.rain,
        db=db,
        college_id=college.id,
        college_coords=college_coords,
    )
    if not slots:
        raise HTTPException(status_code=500, detail="Model produced no slots")

    usual_minute = minutes_since_midnight(payload.usual_departure)
    snapped_usual = (int(round(usual_minute / 15.0)) * 15) % (24 * 60)
    window_start = max(0, usual_minute - 90)
    candidate_slots = [
        slot
        for slot in slots
        if window_start <= slot["minute"] <= usual_minute
    ] or [slot for slot in slots if slot["minute"] <= usual_minute] or slots
    now_ist = datetime.now(ZoneInfo("Asia/Kolkata"))
    if payload.date == now_ist.date():
        now_minutes = now_ist.hour * 60 + now_ist.minute
        upcoming = [slot for slot in candidate_slots if slot["minute"] >= now_minutes]
        if upcoming:
            candidate_slots = upcoming
    best = min(candidate_slots, key=lambda slot: slot["predicted_minutes"])
    worst = max(candidate_slots, key=lambda slot: slot["predicted_minutes"])
    for slot in slots:
        slot["is_best"] = slot["minute"] == best["minute"]
        slot["is_usual"] = slot["minute"] == snapped_usual

    usual = predict_at_time(
        origin,
        destination,
        trip_date=payload.date,
        rain=payload.rain,
        departure_time=payload.usual_departure,
        db=db,
        college_id=college.id,
        college_coords=college_coords,
    )
    savings = max(usual["predicted_minutes"] - best["predicted_minutes"], 0)

    hourly_label = profile_source_label()
    if savings > 0:
        explanation = (
            f"Leave at {best['time']} instead of {payload.usual_departure} "
            f"to save about {savings} min ({context['direction'].replace('_', ' ')}). "
            f"Area severity uses the Kaggle daily model; hourly shape is {hourly_label}."
        )
    else:
        explanation = (
            f"Your usual departure ({payload.usual_departure}) is already the best slot "
            f"in this window ({best['predicted_minutes']} min). Hourly shape is {hourly_label}."
        )

    return BestTimeResponse(
        origin_area=origin["name"],
        destination_area=destination["name"],
        college_id=college.id,
        date=payload.date,
        weekday=payload.date.weekday(),
        direction=context["direction"],
        rain=payload.rain,
        distance_km=context["distance_km"],
        distance_source=context.get("distance_source", "haversine_fallback"),
        free_flow_minutes=context["free_flow_minutes"],
        severity=context["severity"],
        predicted_speed_kmph=context["predicted_speed_kmph"],
        best_time=best["time"],
        worst_time=worst["time"],
        usual_departure=payload.usual_departure,
        usual_minutes=usual["predicted_minutes"],
        best_minutes=best["predicted_minutes"],
        savings_minutes=savings,
        slots=slots,
        model_metrics=model_metrics(),
        data_sources=DataSources(
            area_model="real Kaggle data (pre-trip features)",
            hourly_profile=profile_source(),
            hourly_profile_label=hourly_label,
            distance_source=context.get("distance_source", "haversine_fallback"),
        ),
        origin_mapping=AreaMappingInfo(**context["origin"]),
        destination_mapping=AreaMappingInfo(**context["destination"]),
        assumptions=context["assumptions"],
        explanation=explanation,
    )


@router.post("/matches", response_model=MatchResponse)
def ml_matches(
    payload: MatchRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    window = max(5, min(payload.window, 60))
    return find_matches(
        current_user,
        db,
        window_min=window,
        rain=payload.rain,
        cross_college=payload.cross_college,
    )


@router.get("/peak-hours", response_model=PeakHoursResponse)
def get_peak_hours(db: Session = Depends(get_db)):
    rows = peak_hours(db)
    return PeakHoursResponse(
        hours=[PeakHour(**row) for row in rows],
        peak_windows=peak_windows(rows),
        hourly_profile_source=profile_source(),
        hourly_profile_label=profile_source_label(),
    )


@router.get("/model-info")
def get_model_info():
    meta = get_metadata()
    return {
        "metrics": model_metrics(),
        "features": meta.get("features", {}).get("all", []),
    }


@router.get("/model-report")
def get_model_report():
    return model_report()


@router.post("/retrain", response_model=RetrainResponse)
def retrain(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    from ml.train import train_model

    metadata = train_model()
    invalidate_model_cache()
    invalidate_profile_cache()
    build_hourly_profile(db)
    logs_count = db.query(CommuteLog).count()
    return RetrainResponse(
        status="retrained",
        best_model=metadata["best_model"],
        hourly_profile_source=profile_source(),
        logs_count=logs_count,
    )


@router.get("/reports/{filename}")
def get_report_file(filename: str):
    safe_name = os.path.basename(filename)
    base_dir = os.path.realpath(REPORTS_DIR)
    path = os.path.realpath(os.path.join(base_dir, safe_name))
    if not path.startswith(base_dir + os.sep) or not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Report chart not found")
    return FileResponse(path)


@router.get("/logs")
def list_commute_logs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    total_logs = db.query(CommuteLog).count()
    my_logs = (
        db.query(CommuteLog)
        .filter(CommuteLog.user_id == current_user.id)
        .order_by(CommuteLog.created_at.desc())
        .limit(30)
        .all()
    )
    return {
        "total_logs": total_logs,
        "my_logs_count": db.query(CommuteLog).filter(CommuteLog.user_id == current_user.id).count(),
        "min_logs_for_profile": HOURLY_PROFILE_MIN_LOGS,
        "hourly_profile_source": profile_source(),
        "hourly_profile_label": profile_source_label(),
        "logs": [commute_log_to_out(log) for log in my_logs],
    }


@router.post("/log-commute")
def log_commute(
    payload: CommuteLogRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    college_id = payload.college_id or current_user.college_id
    college = resolve_college(db, college_id)
    origin = _area_or_college_point(db, payload.origin_area, college)
    destination = _area_or_college_point(db, payload.destination_area, college)
    if (
        payload.destination_area
        and origin["name"].strip().lower() == destination["name"].strip().lower()
    ):
        raise HTTPException(
            status_code=400, detail="Origin and destination cannot be the same."
        )

    travel_minutes = payload.travel_minutes
    if travel_minutes is None:
        if not payload.arrival_time:
            raise HTTPException(
                status_code=422,
                detail="Provide either travel_minutes or arrival_time",
            )
        dep_min = minutes_since_midnight(payload.departure_time)
        arr_min = minutes_since_midnight(payload.arrival_time)
        diff = arr_min - dep_min
        if diff <= 0:
            diff += 24 * 60
        if diff <= 0 or diff > 300:
            raise HTTPException(
                status_code=422,
                detail="Arrival time must be within 1 to 300 minutes after departure",
            )
        travel_minutes = float(diff)

    log = CommuteLog(
        user_id=current_user.id,
        college_id=college.id,
        origin_area=origin["name"],
        destination_area=destination["name"],
        departure_time=payload.departure_time,
        arrival_time=payload.arrival_time,
        travel_minutes=round(float(travel_minutes), 1),
        mode=payload.mode,
        cost=float(payload.cost),
    )
    db.add(log)
    db.commit()
    db.refresh(log)

    invalidate_profile_cache()
    build_hourly_profile(db)
    total_logs = db.query(CommuteLog).count()

    return {
        "status": "logged",
        "id": log.id,
        "total_logs": total_logs,
        "hourly_profile_source": profile_source(),
        "hourly_profile_label": profile_source_label(),
    }


@router.get("/defaults")
def defaults():
    return {"weekday": default_weekday()}


@router.get("/sanity-check")
def sanity_check(db: Session = Depends(get_db)):
    import csv
    from datetime import date as Date

    if not DEMO_MODE_OTP_BANNER:
        return {"enabled": False, "rows": []}

    csv_path = os.path.join(DATA_DIR, "validation_template.csv")
    if not os.path.exists(csv_path):
        return {"enabled": True, "csv_found": False, "rows": []}

    college = resolve_college(db, None)
    rows = []
    with open(csv_path, "r", encoding="utf-8") as handle:
        for item in csv.DictReader(handle):
            origin_name = (item.get("origin") or "").strip()
            dest_name = (item.get("destination") or "").strip() or None
            dep_time = (item.get("time") or "08:30").strip()
            gmaps = float(item["google_maps_minutes"])
            try:
                orig = _area_or_college_point(db, origin_name, college)
                dest = _area_or_college_point(db, dest_name, college)
                pred = predict_at_time(
                    orig,
                    dest,
                    Date.today(),
                    False,
                    dep_time,
                    db=db,
                    college_id=college.id,
                    college_coords=(float(college.lat), float(college.lng)),
                )
                pred_min = int(pred["predicted_minutes"])
            except Exception:
                continue
            rows.append(
                {
                    "origin": origin_name,
                    "destination": dest["name"],
                    "time": dep_time,
                    "google_maps_minutes": gmaps,
                    "predicted_minutes": pred_min,
                    "abs_error": round(abs(pred_min - gmaps), 1),
                }
            )

    mae = round(sum(r["abs_error"] for r in rows) / len(rows), 2) if rows else 0.0
    return {"enabled": True, "csv_found": True, "mae_minutes": mae, "rows": rows}
