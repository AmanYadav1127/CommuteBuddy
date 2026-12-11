"""Student commute trips API (multi-college scoped; default drop is user's college)."""

from datetime import date as date_cls, datetime, timedelta
import math
from typing import Optional
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from auth import get_current_user
from config import CARPOOL_SEATS, MODE_PARAMS, RIDE_LIMITS
from database import get_db
from distance import get_road_distance
from fare_utils import count_accepted_riders_for_trip, ride_fare_breakdown_for_trip
from hyperverge_service import evaluate_driver_authorization
from models import Area, CarpoolRequest, Chat, College, Trip, User, UserBlock
from moderation import restricted_user_ids
from routes.chat import find_chat_id_for, sync_chat_state
from schedule_utils import (
    ALL_WEEKDAYS,
    csv_dates_set,
    next_occurrence_for_trip,
    parse_iso_date,
    trip_occurs_on,
)
from schemas import (
    PublishedRideOut,
    PublishedRidesResponse,
    RouteGroupOut,
    TripCreate,
    TripOut,
    TripUpdate,
)
from serializers import trip_to_out
from utils import display_name, haversine_km, mask_phone

router = APIRouter(prefix="/api/trips", tags=["trips"])

VEHICLE_MAX_SEATS = {
    "bike": 1,
    "auto": 3,
    "cab": 4,
    "car": 4,
    "bus": 6,
    "metro": 6,
}


def _validate_trip_constraints(
    p_name: str,
    p_lat: float,
    p_lng: float,
    d_name: str,
    d_lat: float,
    d_lng: float,
    departure_time: str,
    ride_date_val: Optional[str],
    vehicle_type: Optional[str],
    seats_available: int,
) -> None:
    if p_name.strip().lower() == d_name.strip().lower() or haversine_km(p_lat, p_lng, d_lat, d_lng) < 0.05:
        raise HTTPException(
            status_code=400,
            detail="Origin and destination cannot be the same.",
        )

    now_ist = datetime.now(ZoneInfo("Asia/Kolkata"))
    if ride_date_val == now_ist.date().isoformat():
        now_hhmm = now_ist.strftime("%H:%M")
        if departure_time < now_hhmm:
            raise HTTPException(
                status_code=400,
                detail=f"Departure time ({departure_time}) cannot be earlier than the current time ({now_hhmm}).",
            )

    if vehicle_type and vehicle_type in VEHICLE_MAX_SEATS:
        max_seats = VEHICLE_MAX_SEATS[vehicle_type]
        if seats_available > max_seats:
            raise HTTPException(
                status_code=400,
                detail=f"Maximum passenger seats for {vehicle_type} is {max_seats}.",
            )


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
    date: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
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
    - When `today_only=True`, filters strictly to rides occurring on today's date (single-day
      rides on today, plus today's non-cancelled occurrence of repeating rides).
    - When `date=YYYY-MM-DD` is passed, filters to rides occurring on that date.
    """
    user_col = _user_college(current_user, db)
    today_date = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    today_day = today_date.strftime("%a")

    filter_date: Optional[date_cls] = None
    if today_only:
        filter_date = today_date
    elif date:
        filter_date = parse_iso_date(date)
        if filter_date is None:
            raise HTTPException(status_code=400, detail="Invalid date format (expected YYYY-MM-DD)")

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
            | (CarpoolRequest.to_user_id == current_user.id),
            CarpoolRequest.status != "cancelled",
        )
        .order_by(CarpoolRequest.created_at.desc())
        .all()
    )
    trip_date_status: dict[tuple[int, str], str] = {}
    legacy_partner_status: dict[int, str] = {}
    for r in req_rows:
        pid = r.to_user_id if r.from_user_id == current_user.id else r.from_user_id
        if r.trip_id is not None and getattr(r, "ride_date", None):
            key = (r.trip_id, r.ride_date)
            prev = trip_date_status.get(key)
            if prev != "accepted" and (r.status == "accepted" or prev is None):
                trip_date_status[key] = r.status
        else:
            prev_l = legacy_partner_status.get(pid)
            if prev_l != "accepted" and (r.status == "accepted" or prev_l is None):
                legacy_partner_status[pid] = r.status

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
    restricted_ids = restricted_user_ids(db)
    excluded_owner_ids = blocked_ids | restricted_ids

    rides_out: list[tuple[tuple, PublishedRideOut]] = []
    cab_cfg = MODE_PARAMS["cab"]

    for trip, owner in rows:
        if owner.id in excluded_owner_ids:
            continue

        days = [d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()] or [
            "Mon",
            "Tue",
            "Wed",
            "Thu",
            "Fri",
        ]
        is_today = trip_occurs_on(trip, today_date)
        if filter_date is not None and not trip_occurs_on(trip, filter_date):
            continue

        occurrence_date = (
            filter_date.isoformat()
            if filter_date is not None
            else next_occurrence_for_trip(trip, ref=today_date)
        )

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

        req_status = trip_date_status.get(
            (trip.id, occurrence_date),
            legacy_partner_status.get(owner.id, "none"),
        )
        phone_val = (
            owner.phone
            if (req_status == "accepted" and bool(owner.phone_visible))
            else mask_phone(owner.phone, False)
        )

        seats = max(int(trip.seats_available or 1), 1)
        dist = get_road_distance(
            float(trip.pickup_lat),
            float(trip.pickup_lng),
            float(trip.drop_lat),
            float(trip.drop_lng),
            db=db,
            college_id=owner.college_id,
        )
        accepted_count = count_accepted_riders_for_trip(
            db, trip.id, owner.id, occurrence_date
        )
        fare_breakdown, fare_badge, fare_source = ride_fare_breakdown_for_trip(
            trip,
            distance_km=float(dist["distance_km"]),
            accepted_riders=accepted_count,
            mode_params=MODE_PARAMS,
            carpool_seats=CARPOOL_SEATS,
            auto_max_riders=int(RIDE_LIMITS.get("auto_max_riders", 3)),
        )
        cost_split = int(fare_breakdown["best_case_per_person"])
        total_fare = int(fare_breakdown["total_fare"])
        max_people = int(fare_breakdown["max_people"])
        confirmed_people = int(fare_breakdown["confirmed_people"])

        col_obj = colleges_by_id.get(owner.college_id) if owner.college_id else None
        is_other_col = (
            current_user.college_id is not None
            and owner.college_id is not None
            and owner.college_id != current_user.college_id
        )
        route_key = f"{trip.pickup_area} → {trip.drop_area}"

        chat_id = (
            (
                find_chat_id_for(db, trip.id, owner.id, current_user.id, occurrence_date)
                or find_chat_id_for(db, trip.id, current_user.id, owner.id, occurrence_date)
            )
            if req_status == "accepted"
            else None
        )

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
            ride_date=occurrence_date,
            is_recurring=bool(getattr(trip, "is_recurring", False)),
            start_date=getattr(trip, "start_date", None),
            end_date=getattr(trip, "end_date", None),
            excluded_dates=sorted(csv_dates_set(getattr(trip, "excluded_dates", None))),
            role=trip.role or "rider",
            vehicle_type=trip.vehicle_type,
            seats_available=seats,
            fuel_cost=trip.fuel_cost,
            cost_split=cost_split,
            total_fare=total_fare,
            max_people=max_people,
            confirmed_people=confirmed_people,
            fare_badge=fare_badge,
            fare_source=fare_source,
            fare_breakdown=fare_breakdown,
            request_status=req_status,
            partner_phone=phone_val,
            matches_user_origin=origin_match,
            is_demo=bool(owner.is_demo),
            chat_id=chat_id,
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

    today_date = datetime.now(ZoneInfo("Asia/Kolkata")).date()
    today_iso = today_date.isoformat()

    fields_set = getattr(payload, "model_fields_set", set())
    repeat_mode = payload.repeat_mode
    if (
        "repeat_mode" not in fields_set
        and "ride_date" not in fields_set
        and "days_of_week" in fields_set
        and payload.days_of_week
    ):
        # Backwards compatibility for API callers providing weekday lists without repeat_mode
        repeat_mode = "weekdays"

    is_recurring = repeat_mode in ("daily", "weekdays")
    ride_date_val: Optional[str] = None
    start_date_val: Optional[str] = None
    end_date_val: Optional[str] = None

    if is_recurring:
        s_raw = payload.start_date or payload.ride_date or today_iso
        s_parsed = parse_iso_date(s_raw)
        if s_parsed is None:
            raise HTTPException(status_code=400, detail="Invalid start date")
        if s_parsed < today_date:
            raise HTTPException(status_code=400, detail="Past dates are not allowed for rides")

        e_raw = payload.end_date or (s_parsed + timedelta(days=30)).isoformat()
        e_parsed = parse_iso_date(e_raw)
        if e_parsed is None:
            raise HTTPException(status_code=400, detail="Invalid end date")
        if e_parsed < today_date:
            raise HTTPException(status_code=400, detail="Past dates are not allowed for rides")
        if e_parsed < s_parsed:
            raise HTTPException(status_code=400, detail="End date must be on or after start date")

        start_date_val = s_parsed.isoformat()
        end_date_val = e_parsed.isoformat()
        if repeat_mode == "daily":
            days = list(ALL_WEEKDAYS)
        else:
            days = [d.strip() for d in payload.days_of_week if d.strip()] or [
                "Mon",
                "Tue",
                "Wed",
                "Thu",
                "Fri",
            ]
    else:
        r_raw = payload.ride_date or today_iso
        r_parsed = parse_iso_date(r_raw)
        if r_parsed is None:
            raise HTTPException(status_code=400, detail="Invalid ride date")
        if r_parsed < today_date:
            raise HTTPException(status_code=400, detail="Past dates are not allowed for rides")
        ride_date_val = r_parsed.isoformat()
        days = [r_parsed.strftime("%a")]

    role = (payload.role or "rider").strip().lower()
    if role not in ("rider", "driver"):
        role = "rider"
    if role == "driver":
        can_publish, _, reason = evaluate_driver_authorization(current_user)
        if not can_publish:
            raise HTTPException(
                status_code=403,
                detail=reason or "Driver verification required to publish rides.",
            )
    vehicle_type = payload.vehicle_type.strip().lower() if payload.vehicle_type else None
    seats_available = max(1, min(int(payload.seats_available or 1), 6))
    fuel_cost = float(payload.fuel_cost) if payload.fuel_cost is not None else None

    _validate_trip_constraints(
        p_name=p_name,
        p_lat=p_lat,
        p_lng=p_lng,
        d_name=d_name,
        d_lat=d_lat,
        d_lng=d_lng,
        departure_time=payload.departure_time,
        ride_date_val=ride_date_val,
        vehicle_type=vehicle_type,
        seats_available=seats_available,
    )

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
        is_recurring=is_recurring,
        ride_date=ride_date_val,
        start_date=start_date_val,
        end_date=end_date_val,
        excluded_dates="",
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


@router.patch("/{trip_id}", response_model=TripOut)
def update_trip(
    trip_id: int,
    payload: TripUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trip = db.get(Trip, trip_id)
    if trip is None:
        raise HTTPException(status_code=404, detail="Ride not found")
    if trip.user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the ride publisher can update this ride")

    user_col = _user_college(current_user, db)
    p_name, p_lat, p_lng = (
        _resolve_point(db, payload.pickup_area, None, None, user_college=user_col, default_college=False)
        if payload.pickup_area is not None
        else (trip.pickup_area, float(trip.pickup_lat), float(trip.pickup_lng))
    )
    d_name, d_lat, d_lng = (
        _resolve_point(db, payload.drop_area, None, None, user_college=user_col, default_college=True)
        if payload.drop_area is not None
        else (trip.drop_area, float(trip.drop_lat), float(trip.drop_lng))
    )
    dep = payload.departure_time if payload.departure_time is not None else trip.departure_time
    vtype = (
        payload.vehicle_type.strip().lower()
        if payload.vehicle_type is not None
        else trip.vehicle_type
    )
    seats = (
        int(payload.seats_available)
        if payload.seats_available is not None
        else int(trip.seats_available or 1)
    )

    _validate_trip_constraints(
        p_name=p_name,
        p_lat=p_lat,
        p_lng=p_lng,
        d_name=d_name,
        d_lat=d_lat,
        d_lng=d_lng,
        departure_time=dep,
        ride_date_val=trip.ride_date if not trip.is_recurring else None,
        vehicle_type=vtype,
        seats_available=seats,
    )

    trip.pickup_area = p_name
    trip.pickup_lat = p_lat
    trip.pickup_lng = p_lng
    trip.drop_area = d_name
    trip.drop_lat = d_lat
    trip.drop_lng = d_lng
    trip.departure_time = dep
    trip.vehicle_type = vtype
    trip.seats_available = seats
    if payload.fuel_cost is not None:
        trip.fuel_cost = float(payload.fuel_cost)
    if payload.is_active is not None:
        trip.is_active = bool(payload.is_active)

    db.commit()
    db.refresh(trip)
    return trip_to_out(trip)


@router.delete("/{trip_id}")
def delete_trip(
    trip_id: int,
    ride_date: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    trip = db.get(Trip, trip_id)
    if trip is None or trip.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Trip not found")

    if getattr(trip, "is_recurring", False) and ride_date:
        target = parse_iso_date(ride_date)
        if target is None:
            raise HTTPException(status_code=400, detail="Invalid ride date")
        excluded = csv_dates_set(getattr(trip, "excluded_dates", None))
        excluded.add(target.isoformat())
        trip.excluded_dates = ",".join(sorted(excluded))
        # Cancel any pending requests specifically for that excluded occurrence date
        (
            db.query(CarpoolRequest)
            .filter(
                CarpoolRequest.trip_id == trip.id,
                CarpoolRequest.ride_date == target.isoformat(),
                CarpoolRequest.status == "pending",
            )
            .update({"status": "cancelled"}, synchronize_session=False)
        )
        for c in db.query(Chat).filter(Chat.ride_id == trip.id).all():
            sync_chat_state(c, db)
        db.commit()
        return {
            "status": "occurrence_cancelled",
            "id": trip_id,
            "ride_date": target.isoformat(),
        }

    trip.is_active = False
    for c in db.query(Chat).filter(Chat.ride_id == trip.id).all():
        sync_chat_state(c, db)
    db.commit()
    return {"status": "deleted", "id": trip_id}
