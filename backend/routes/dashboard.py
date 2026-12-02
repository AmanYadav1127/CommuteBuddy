"""Dashboard summary endpoint (scoped to the user's college)."""

from datetime import date

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from auth import get_current_user
from config import AVG_WORKING_DAYS, CO2_PER_KM
from database import get_db
from ml.hourly_profile import profile_source
from ml.matching import find_matches
from ml.predict import best_time_slots, default_weekday, peak_hours, predict_at_time
from models import Area, CarpoolRequest, CommuteLog, User
from schemas import DashboardResponse, DashboardSummary, PeakHour
from services import build_route_options, get_area, resolve_college

router = APIRouter(prefix="/api", tags=["dashboard"])


@router.get("/dashboard", response_model=DashboardResponse)
def get_dashboard(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    weekday = default_weekday()
    college = resolve_college(db, current_user.college_id)
    area = get_area(db, current_user.home_area) or db.query(Area).first()

    route = build_route_options(
        db,
        home_area_name=area.name,
        departure_time=current_user.usual_departure,
        weekday=weekday,
        rain=False,
        college_id=college.id,
    )

    trips_per_month = 2 * AVG_WORKING_DAYS
    cost_by_mode = {
        option["mode"]: option["cost"] * trips_per_month
        for option in route["options"]
        if option["mode"] != "own_car"
    }

    distance_km = float(route["distance_km"])
    distance_source = route.get("distance_source", "haversine_fallback")

    trip_date = date.today()
    origin_point = {"name": area.name, "lat": area.lat, "lng": area.lng, "is_college": False}
    destination_point = {
        "name": college.name,
        "lat": float(college.lat),
        "lng": float(college.lng),
        "is_college": True,
    }
    college_coords = (float(college.lat), float(college.lng))

    slots, _context = best_time_slots(
        origin_point,
        destination_point,
        trip_date,
        rain=False,
        db=db,
        college_id=college.id,
        college_coords=college_coords,
    )
    usual_min_of_day = int(current_user.usual_departure.split(":")[0]) * 60
    morning = usual_min_of_day < 12 * 60
    cand_slots = [s for s in slots if (s["minute"] <= 11 * 60) == morning] or slots
    best_slot = min(cand_slots, key=lambda s: s["predicted_minutes"])
    usual = predict_at_time(
        origin_point,
        destination_point,
        trip_date,
        False,
        current_user.usual_departure,
        db=db,
        college_id=college.id,
        college_coords=college_coords,
    )
    time_saved = max(usual["predicted_minutes"] - best_slot["predicted_minutes"], 0)

    matches = find_matches(current_user, db, window_min=20, cross_college=False)
    cab_monthly = cost_by_mode.get("cab", 0)
    carpool_monthly = matches["per_person_cost"] * trips_per_month
    cost_by_mode["carpool_share"] = int(carpool_monthly)
    money_saved = max(cab_monthly - carpool_monthly, 0) if matches["count"] > 0 else 0

    seats = max(matches["seats"], 1)
    co2_saved = (
        round(distance_km * CO2_PER_KM["cab"] * (1 - 1 / seats) * trips_per_month, 1)
        if seats > 1
        else 0.0
    )

    pending = (
        db.query(CarpoolRequest)
        .filter(
            CarpoolRequest.to_user_id == current_user.id,
            CarpoolRequest.status == "pending",
        )
        .count()
    )
    logs_count = db.query(CommuteLog).filter(CommuteLog.college_id == college.id).count()
    peak_rows = peak_hours(db)

    return DashboardResponse(
        summary=DashboardSummary(
            monthly_cost_by_mode=cost_by_mode,
            money_saved_by_carpool=int(money_saved),
            time_saved_min=int(time_saved),
            co2_saved_kg=float(co2_saved),
            total_matches=matches["count"],
            pending_requests=pending,
            usual_departure=current_user.usual_departure,
            best_departure=best_slot["time"],
            logged_commutes_count=logs_count,
            hourly_profile_source=profile_source(),
            distance_source=distance_source,
            college_name=college.name,
            college_short_name=college.short_name,
        ),
        recent_matches=matches["matches"][:3],
        peak_hours=[PeakHour(**row) for row in peak_rows],
    )
