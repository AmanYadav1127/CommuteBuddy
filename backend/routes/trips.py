"""Student commute trips API (multi-college scoped; default drop is user's college)."""

from datetime import datetime
import math
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from auth import get_current_user
from config import CARPOOL_SEATS, MODE_PARAMS
from database import get_db
from distance import get_road_distance
from models import Area, CarpoolRequest, College, Trip, User, UserBlock
from schemas import (
    PublishedRideOut,
    PublishedRidesResponse,
    RouteGroupOut,
    TripCreate,
    TripOut,
)
from serializers import trip_to_out
from utils import display_name, haversine_km, mask_phone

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

        area = db.query(Area).filter(Area.name.ilike(cleaned)).first()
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


@router.get("/published", response_model=PublishedRidesResponse)
def list_published_rides(
    destination: Optional[str] = Query(default=None),
    origin: Optional[str] = Query(default=None),
    today_only: bool = False,
    cross_college: bool = False,
    include_unverified: bool = False,
    role: Optional[str] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """
    List active rides published by commuters.
    - When `destination` is passed (or resolved from active trip), filters to rides heading
      to the same destination so every commuter bound for that destination sees them.
    - When `today_only=True`, filters to rides running on today's weekday and groups by route.
    """
    user_col = _user_college(current_user, db)
    today_day = datetime.now().strftime("%a")

    dest_label = ""
    dest_lat: Optional[float] = None
    dest_lng: Optional[float] = None
    if destination and destination.strip():
        d_name, d_lat, d_lng = _resolve_point(
            db, destination.strip(), None, None, user_college=user_col, default_college=False
        )
        dest_label, dest_lat, dest_lng = d_name, d_lat, d_lng
    elif not today_only:
        my_trip = (
            db.query(Trip)
            .filter(Trip.user_id == current_user.id, Trip.is_active == True)
            .order_by(Trip.id.desc())
            .first()
        )
        if my_trip is not None:
            dest_label = my_trip.drop_area
            dest_lat = float(my_trip.drop_lat)
            dest_lng = float(my_trip.drop_lng)
        elif user_col is not None:
            dest_label = user_col.short_name
            dest_lat = float(user_col.lat)
            dest_lng = float(user_col.lng)

    orig_lat: Optional[float] = None
    orig_lng: Optional[float] = None
    orig_label = (origin or current_user.home_area or "").strip()
    if orig_label:
        o_area = db.query(Area).filter(Area.name.ilike(orig_label)).first()
        if o_area:
            orig_lat = float(o_area.lat)
            orig_lng = float(o_area.lng)

    blocks = (
        db.query(UserBlock)
        .filter(
            (UserBlock.blocker_id == current_user.id)
            | (UserBlock.blocked_user_id == current_user.id)
        )
        .all()
    )
    blocked_ids = {
        b.blocked_user_id if b.blocker_id == current_user.id else b.blocker_id
        for b in blocks
    }

    colleges_by_id = {c.id: c for c in db.query(College).all()}

    req_rows = (
        db.query(CarpoolRequest)
        .filter(
            (CarpoolRequest.from_user_id == current_user.id)
            | (CarpoolRequest.to_user_id == current_user.id)
        )
        .order_by(CarpoolRequest.created_at.desc())
        .all()
    )
    partner_status: dict[int, str] = {}
    for r in req_rows:
        pid = r.to_user_id if r.from_user_id == current_user.id else r.from_user_id
        prev = partner_status.get(pid)
        if prev == "accepted":
            continue
        if r.status == "accepted" or prev is None:
            partner_status[pid] = r.status

    trips_q = (
        db.query(Trip, User)
        .join(User, Trip.user_id == User.id)
        .filter(
            Trip.is_active == True,
            Trip.user_id != current_user.id,
            User.is_admin == False,
            ~User.email.ilike("admin@%"),
            ~User.name.ilike("%admin%"),
        )
    )
    if not cross_college:
        if current_user.college_id is not None:
            trips_q = trips_q.filter(User.college_id == current_user.college_id)
        else:
            trips_q = trips_q.filter(User.college == current_user.college)

    if current_user.verified and not include_unverified:
        trips_q = trips_q.filter(User.verified == True)

    if role in ("driver", "rider"):
        trips_q = trips_q.filter(Trip.role == role)

    rows = trips_q.order_by(Trip.id.desc()).all()

    rides_out: list[tuple[tuple, PublishedRideOut]] = []
    cab_cfg = MODE_PARAMS["cab"]

    for trip, owner in rows:
        if owner.id in blocked_ids:
            continue

        days = [d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()] or [
            "Mon",
            "Tue",
            "Wed",
            "Thu",
            "Fri",
        ]
        is_today = today_day in days
        if today_only and not is_today:
            continue

        # Destination filter: exact/short name match or within 3 km of target destination pin
        if dest_lat is not None and dest_lng is not None:
            drop_km = haversine_km(dest_lat, dest_lng, float(trip.drop_lat), float(trip.drop_lng))
            same_label = dest_label.lower() == (trip.drop_area or "").strip().lower()
            if not same_label and drop_km > 3.0:
                continue

        origin_match = False
        if orig_label and orig_label.lower() == (trip.pickup_area or "").strip().lower():
            origin_match = True
        elif orig_lat is not None and orig_lng is not None:
            origin_match = (
                haversine_km(orig_lat, orig_lng, float(trip.pickup_lat), float(trip.pickup_lng))
                <= 2.5
            )

        req_status = partner_status.get(owner.id, "none")
        phone_val = owner.phone if req_status == "accepted" else mask_phone(owner.phone, False)

        seats = max(int(trip.seats_available or 1), 1)
        if trip.role == "driver" and trip.fuel_cost and trip.fuel_cost > 0:
            cost_split = int(math.ceil(float(trip.fuel_cost) / max(seats + 1, 2)))
        else:
            dist = get_road_distance(
                float(trip.pickup_lat),
                float(trip.pickup_lng),
                float(trip.drop_lat),
                float(trip.drop_lng),
                db=db,
                college_id=owner.college_id,
            )
            dist_km = max(float(dist["distance_km"]), 1.0)
            if "min_km" in cab_cfg and "min_fare" in cab_cfg:
                raw_cab = float(cab_cfg["min_fare"]) + max(0.0, dist_km - float(cab_cfg["min_km"])) * float(cab_cfg["per_km"])
            else:
                raw_cab = float(cab_cfg["base"]) + float(cab_cfg["per_km"]) * dist_km
            cab_total = int(round(raw_cab / 10.0) * 10)
            cost_split = int(math.ceil(cab_total / min(CARPOOL_SEATS, max(seats + 1, 2))))

        col_obj = colleges_by_id.get(owner.college_id) if owner.college_id else None
        is_other_col = (
            current_user.college_id is not None
            and owner.college_id is not None
            and owner.college_id != current_user.college_id
        )
        route_key = f"{trip.pickup_area} → {trip.drop_area}"

        item = PublishedRideOut(
            trip_id=trip.id,
            user_id=owner.id,
            publisher_name=display_name(owner.name),
            college_id=owner.college_id,
            college=owner.college,
            college_short_name=col_obj.short_name if col_obj else None,
            is_other_college=is_other_col,
            branch=owner.branch,
            semester=owner.semester,
            verified=bool(owner.verified),
            pickup_area=trip.pickup_area,
            drop_area=trip.drop_area,
            route_key=route_key,
            departure_time=trip.departure_time,
            days_of_week=days,
            is_today=is_today,
            role=trip.role or "rider",
            vehicle_type=trip.vehicle_type,
            seats_available=seats,
            fuel_cost=trip.fuel_cost,
            cost_split=cost_split,
            request_status=req_status,
            partner_phone=phone_val,
            matches_user_origin=origin_match,
            created_at=trip.created_at,
        )
        sort_key = (
            0 if not owner.is_demo else 1,
            0 if origin_match else 1,
            0 if (trip.role or "rider") == "driver" else 1,
            trip.departure_time,
            -trip.id,
        )
        rides_out.append((sort_key, item))

    rides_out.sort(key=lambda pair: pair[0])
    flat_rides = [item for _, item in rides_out]

    groups_map: dict[str, list[PublishedRideOut]] = {}
    for r in flat_rides:
        groups_map.setdefault(r.route_key, []).append(r)

    grouped_routes = [
        RouteGroupOut(
            route_key=k,
            pickup_area=grp[0].pickup_area,
            drop_area=grp[0].drop_area,
            count=len(grp),
            rides=grp,
        )
        for k, grp in groups_map.items()
    ]
    grouped_routes.sort(
        key=lambda g: (0 if any(r.matches_user_origin for r in g.rides) else 1, -g.count, g.route_key)
    )

    return PublishedRidesResponse(
        destination=dest_label or "All destinations",
        today_day=today_day,
        total_rides=len(flat_rides),
        rides=flat_rides,
        grouped_routes=grouped_routes,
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
