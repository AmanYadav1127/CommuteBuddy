"""Student commute trips API (pickup, drop, departure time, days of week)."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import get_current_user
from config import COLLEGE
from database import get_db
from models import Area, Trip, User
from schemas import TripCreate, TripOut
from serializers import trip_to_out

router = APIRouter(prefix="/api/trips", tags=["trips"])


def _resolve_point(
    db: Session,
    area_name: str | None,
    lat: float | None,
    lng: float | None,
    default_college: bool = False,
) -> tuple[str, float, float]:
    if area_name:
        if area_name.strip().lower() in (
            COLLEGE["name"].lower(),
            COLLEGE["short_name"].lower(),
            "mvit",
            "sir mvit campus (nellukunte)",
        ):
            return (
                "Sir MVIT Campus (Nellukunte)",
                lat if lat is not None else float(COLLEGE["lat"]),
                lng if lng is not None else float(COLLEGE["lng"]),
            )
        area = db.query(Area).filter(Area.name == area_name).first()
        if area:
            return (
                area.name,
                lat if lat is not None else float(area.lat),
                lng if lng is not None else float(area.lng),
            )
        if lat is not None and lng is not None:
            return area_name.strip(), float(lat), float(lng)
        raise HTTPException(status_code=404, detail=f"Unknown area: {area_name}")

    if lat is not None and lng is not None:
        return "Custom Map Pin", float(lat), float(lng)

    if default_college:
        return "Sir MVIT Campus (Nellukunte)", float(COLLEGE["lat"]), float(COLLEGE["lng"])

    raise HTTPException(status_code=400, detail="Provide an area name or map pin coordinates")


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
    p_name, p_lat, p_lng = _resolve_point(
        db, payload.pickup_area, payload.pickup_lat, payload.pickup_lng, default_college=False
    )
    d_name, d_lat, d_lng = _resolve_point(
        db, payload.drop_area, payload.drop_lat, payload.drop_lng, default_college=True
    )

    days = [d.strip() for d in payload.days_of_week if d.strip()] or [
        "Mon",
        "Tue",
        "Wed",
        "Thu",
        "Fri",
    ]

    # Mark older active trips inactive so the user's latest trip drives matching
    db.query(Trip).filter(Trip.user_id == current_user.id, Trip.is_active == True).update(
        {"is_active": False}
    )

    trip = Trip(
        user_id=current_user.id,
        pickup_area=p_name,
        pickup_lat=p_lat,
        pickup_lng=p_lng,
        drop_area=d_name,
        drop_lat=d_lat,
        drop_lng=d_lng,
        departure_time=payload.departure_time,
        days_of_week=",".join(days),
        is_active=True,
    )
    db.add(trip)

    # Also keep user's profile departure synced if pickup is a known area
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
