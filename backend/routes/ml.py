"""ML-powered endpoints: best time to leave, model report, retrain, commute logs."""

from __future__ import annotations

import os

from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from auth import get_current_user
from config import COLLEGE, HOURLY_PROFILE_MIN_LOGS, REPORTS_DIR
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
from models import CommuteLog, User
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
from services import get_area
from utils import minutes_since_midnight

router = APIRouter(prefix="/api/ml", tags=["ml"])


def _area_point(db: Session, name: str | None) -> dict:
    if not name or name.strip().lower() in (
        COLLEGE["name"].lower(),
        COLLEGE["short_name"].lower(),
        "mvit",
        "college",
    ):
        return {
            "name": "Sir MVIT Campus (Nellukunte)",
            "lat": float(COLLEGE["lat"]),
            "lng": float(COLLEGE["lng"]),
        }
    area = get_area(db, name)
    if area is None:
        raise HTTPException(status_code=404, detail=f"Unknown area: {name}")
    return {"name": area.name, "lat": area.lat, "lng": area.lng}


@router.post("/best-time", response_model=BestTimeResponse)
def best_time(payload: BestTimeRequest, db: Session = Depends(get_db)):
    origin = _area_point(db, payload.origin_area)
    destination = _area_point(db, payload.destination_area)

    slots, context = best_time_slots(
        origin,
        destination,
        trip_date=payload.date,
        rain=payload.rain,
        db=db,
    )
    if not slots:
        raise HTTPException(status_code=500, detail="Model produced no slots")

    usual_minute = minutes_since_midnight(payload.usual_departure)
    morning = usual_minute < 12 * 60
    candidate_slots = [
        slot
        for slot in slots
        if (slot["minute"] <= 11 * 60) == morning
    ] or slots
    best = min(candidate_slots, key=lambda slot: slot["predicted_minutes"])
    worst = max(candidate_slots, key=lambda slot: slot["predicted_minutes"])
    for slot in slots:
        slot["is_best"] = slot["minute"] == best["minute"]

    usual = predict_at_time(
        origin,
        destination,
        trip_date=payload.date,
        rain=payload.rain,
        departure_time=payload.usual_departure,
        db=db,
    )
    savings = max(usual["predicted_minutes"] - best["predicted_minutes"], 0)

    hourly_label = profile_source_label()
    if savings > 0:
        explanation = (
            f"Leave at {best['time']} instead of {payload.usual_departure} "
            f"to save about {savings} min. Area severity uses the Kaggle daily model; "
            f"hourly shape is {hourly_label}."
        )
    else:
        explanation = (
            f"Your usual departure {payload.usual_departure} is already close "
            f"to the best slot ({best['time']}). Hourly shape is {hourly_label}."
        )

    return BestTimeResponse(
        origin_area=origin["name"],
        destination_area=destination["name"],
        date=payload.date,
        weekday=payload.date.weekday(),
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
    return find_matches(current_user, db, window_min=window, rain=payload.rain)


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
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Retrain the Kaggle model and rebuild the hourly profile (including logs)."""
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
    """Serve the PNG charts saved by ml/train.py."""
    safe_name = os.path.basename(filename)
    path = os.path.join(REPORTS_DIR, safe_name)
    if not os.path.exists(path):
        raise HTTPException(status_code=404, detail="Report chart not found")
    return FileResponse(path)


@router.get("/logs")
def list_commute_logs(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return logged commutes and the 'Data collected so far' counter."""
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
    """Store a real trip and rebuild the hourly profile when enough logs exist."""
    origin = _area_point(db, payload.origin_area)
    destination = _area_point(db, payload.destination_area)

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

    # Rebuild hourly profile automatically so user-logged data takes effect once >= min logs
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
