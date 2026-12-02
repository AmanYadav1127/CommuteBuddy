"""Student commute trips API (multi-college scoped; default drop is user's college)."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from models import Area, College, Trip, User
from schemas import TripCreate, TripOut
from serializers import trip_to_out

router = APIRouter(prefix="/api/trips", tags=["trips"])


def _user_college(current_user: User, db: Session) -> Optional[College]:
    if current_user.college_id is not None:
        c = db.get(College, current_user.college_id)
        if c:
            return c
    if current_user.college:
        c = db.query(College).filter(College.name == current_user.college).first()
        if c:
            return c
    return db.query(College).order_by(College.id.asc()).first()


def _resolve_point(
    db: Session,
    area_name: Optional[str],
    lat: Optional[float],
    lng: Optional[float],
    user_college: Optional[College] = None,
    default_college: bool = False,
) -> tuple[str, float, float]:
    if area_name:
        cleaned = area_name.strip()
        if user_college and cleaned.lower() in (
            user_college.name.lower(),
            user_college.short_name.lower(),
            "my college",
            "college",
        ):
            return (
                user_college.short_name,
                lat if lat is not None else float(user_college.lat),
                lng if lng is not None else float(user_college.lng),
            )

        matched_col = (
            db.query(College)
            .filter(
                (College.name.ilike(cleaned)) | (College.short_name.ilike(cleaned))
            )
            .first()
        )
        if matched_col:
            return (
                matched_col.short_name,
                lat if lat is not None else float(matched_col.lat),
                lng if lng is not None else float(matched_col.lng),
            )

        area = db.query(Area).filter(Area.name == cleaned).first()
        if area:
            return (
                area.name,
                lat if lat is not None else float(area.lat),
                lng if lng is not None else float(area.lng),
            )
        if lat is not None and lng is not None:
            return cleaned, float(lat), float(lng)
        raise HTTPException(status_code=404, detail=f"Unknown area: {area_name}")

    if lat is not None and lng is not None:
        return "Custom Map Pin", float(lat), float(lng)

    if default_college and user_college:
        return (
            user_college.short_name,
            float(user_college.lat),
            float(user_college.lng),
        )

    raise HTTPException(
        status_code=400, detail="Provide an area name or map pin coordinates"
    )


@router.get("", response_model=list[TripOut])
def list_my_trips(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Trip)
        .filter(Trip.user_id == current_user.id, Trip.is_active == True)
        .order_by(Trip.created_at.desc())
        .all()
    )
    return [trip_to_out(t) for t in rows]


@router.post("", response_model=TripOut, status_code=201)
def create_trip(
    payload: TripCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    user_col = _user_college(current_user, db)
    p_name, p_lat, p_lng = _resolve_point(
        db,
        payload.pickup_area,
        payload.pickup_lat,
        payload.pickup_lng,
        user_college=user_col,
        default_college=False,
    )
    d_name, d_lat, d_lng = _resolve_point(
        db,
        payload.drop_area,
        payload.drop_lat,
        payload.drop_lng,
        user_college=user_col,
        default_college=True,
    )

    days = [d.strip() for d in payload.days_of_week if d.strip()] or [
        "Mon",
        "Tue",
        "Wed",
        "Thu",
        "Fri",
    ]

    db.query(Trip).filter(Trip.user_id == current_user.id, Trip.is_active == True).update(
        {"is_active": False}
    )

    role = (payload.role or "rider").strip().lower()
    if role not in ("rider", "driver"):
        role = "rider"
    vehicle_type = payload.vehicle_type.strip().lower() if payload.vehicle_type else None
    seats_available = max(1, min(int(payload.seats_available or 1), 6))
    fuel_cost = float(payload.fuel_cost) if payload.fuel_cost is not None else None

    trip = Trip(
        user_id=current_user.id,
        college_id=current_user.college_id or (user_col.id if user_col else None),
        pickup_area=p_name,
        pickup_lat=p_lat,
        pickup_lng=p_lng,
        drop_area=d_name,
        drop_lat=d_lat,
        drop_lng=d_lng,
        departure_time=payload.departure_time,
        days_of_week=",".join(days),
        role=role,
        vehicle_type=vehicle_type,
        seats_available=seats_available,
        fuel_cost=fuel_cost,
        is_active=True,
    )
    db.add(trip)

    if db.query(Area).filter(Area.name == p_name).first():
        current_user.home_area = p_name
    current_user.usual_departure = payload.departure_time

    db.commit()
    db.refresh(trip)
    return trip_to_out(trip)


@router.delete("/{trip_id}")
def delete_trip(
    trip_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trip = db.get(Trip, trip_id)
    if trip is None or trip.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Trip not found")
    trip.is_active = False
    db.commit()
    return {"status": "deleted", "id": trip_id}
