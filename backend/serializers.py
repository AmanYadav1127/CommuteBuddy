"""Convert database objects into API response models."""

import json
from typing import List, Optional

from hyperverge_service import evaluate_driver_authorization
from models import CarpoolRequest, College, CommuteLog, Trip, User
from schemas import CollegeOut, CommuteLogOut, RequestOut, TripOut, UserOut
from utils import mask_phone


def college_to_out(
    col: College,
    student_count: int = 0,
    common_areas: Optional[List[str]] = None,
) -> CollegeOut:
    try:
        domains = json.loads(col.email_domains or "[]")
    except Exception:
        domains = []
    return CollegeOut(
        id=col.id,
        name=col.name,
        short_name=col.short_name,
        city=col.city,
        area=col.area,
        lat=float(col.lat),
        lng=float(col.lng),
        email_domains=list(domains),
        usn_code=col.usn_code,
        usn_pattern=col.usn_pattern,
        logo_url=col.logo_url,
        is_active=bool(col.is_active),
        source=col.source,
        last_verified=col.last_verified,
        student_count=student_count,
        common_areas=common_areas or [],
    )


def user_to_out(
    user: User,
    is_self: bool = False,
    has_accepted_request: bool = False,
) -> UserOut:
    show_phone = is_self or has_accepted_request
    phone = user.phone if show_phone else mask_phone(user.phone, False)
    short_name = user.college_obj.short_name if getattr(user, "college_obj", None) else None
    can_publish, dl_status, _ = evaluate_driver_authorization(user)
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        college_id=user.college_id,
        college=user.college,
        college_short_name=short_name,
        usn=user.usn,
        admission_year=user.admission_year,
        branch=user.branch,
        semester=user.semester,
        home_area=user.home_area,
        usual_departure=user.usual_departure,
        preferred_gender=user.preferred_gender,
        phone=phone,
        phone_visible=user.phone_visible,
        emergency_contact=user.emergency_contact if is_self else None,
        verified=bool(user.verified),
        verification_status=user.verification_status or (
            "verified_college" if user.verified else "unverified"
        ),
        is_admin=bool(user.is_admin),
        role=getattr(user, "role", None) or ("admin" if user.is_admin else "user"),
        is_demo=bool(user.is_demo),
        has_vehicle=bool(getattr(user, "has_vehicle", False)),
        dl_verified=bool(getattr(user, "dl_verified", False)) and can_publish,
        dl_verification_status=dl_status,
        dl_masked=getattr(user, "dl_masked", None) if is_self else None,
        dl_expiry_date=getattr(user, "dl_expiry_date", None) if is_self else None,
        can_publish_rides=can_publish,
    )


def request_to_out(
    req: CarpoolRequest,
    viewer_id: Optional[int] = None,
    viewer_college_id: Optional[int] = None,
    chat_id: Optional[int] = None,
) -> RequestOut:
    partner_phone = None
    if req.status == "accepted" and viewer_id is not None:
        partner = req.to_user if req.from_user_id == viewer_id else req.from_user
        if partner and partner.phone and bool(partner.phone_visible):
            partner_phone = partner.phone

    from_cid = req.from_user.college_id if req.from_user else None
    to_cid = req.to_user.college_id if req.to_user else None
    is_other = False
    if viewer_college_id is not None and from_cid is not None and to_cid is not None:
        is_other = from_cid != to_cid

    # Resolve the actual commute route (pickup -> drop + departure time) from requester's trip
    from_area = req.from_user.home_area if req.from_user else ""
    to_area = (
        (req.to_user.college_obj.short_name if getattr(req.to_user, "college_obj", None) else req.to_user.college)
        if req.to_user
        else ""
    )
    departure_time = req.from_user.usual_departure if req.from_user else None

    route_trip = getattr(req, "trip", None)
    if route_trip is None and req.from_user and getattr(req.from_user, "trips", None):
        active_trips = [t for t in req.from_user.trips if t.is_active]
        pool = active_trips or req.from_user.trips
        route_trip = max(pool, key=lambda t: t.id)
    if route_trip is not None:
        from_area = route_trip.pickup_area or from_area
        to_area = route_trip.drop_area or to_area
        departure_time = route_trip.departure_time or departure_time

    req_ride_date = getattr(req, "ride_date", None)
    if not req_ride_date and route_trip is not None:
        req_ride_date = getattr(route_trip, "ride_date", None)
    if not req_ride_date and req.created_at is not None:
        req_ride_date = req.created_at.strftime("%Y-%m-%d")

    return RequestOut(
        id=req.id,
        college_id=req.college_id,
        from_user_id=req.from_user_id,
        to_user_id=req.to_user_id,
        trip_id=req.trip_id,
        from_name=req.from_user.name if req.from_user else "Unknown",
        to_name=req.to_user.name if req.to_user else "Unknown",
        from_area=from_area,
        to_area=to_area,
        departure_time=departure_time,
        ride_date=req_ride_date,
        from_college=req.from_user.college if req.from_user else None,
        to_college=req.to_user.college if req.to_user else None,
        is_other_college=is_other,
        from_verified=bool(req.from_user.verified) if req.from_user else False,
        to_verified=bool(req.to_user.verified) if req.to_user else False,
        partner_phone=partner_phone,
        status=req.status,
        message=req.message,
        chat_id=chat_id,
        created_at=req.created_at,
    )


def trip_to_out(trip: Trip) -> TripOut:
    days = [d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()]
    excluded = [d.strip() for d in (getattr(trip, "excluded_dates", None) or "").split(",") if d.strip()]
    return TripOut(
        id=trip.id,
        user_id=trip.user_id,
        college_id=trip.college_id,
        pickup_area=trip.pickup_area,
        pickup_lat=trip.pickup_lat,
        pickup_lng=trip.pickup_lng,
        drop_area=trip.drop_area,
        drop_lat=trip.drop_lat,
        drop_lng=trip.drop_lng,
        departure_time=trip.departure_time,
        days_of_week=days,
        is_recurring=bool(getattr(trip, "is_recurring", False)),
        ride_date=getattr(trip, "ride_date", None),
        start_date=getattr(trip, "start_date", None),
        end_date=getattr(trip, "end_date", None),
        excluded_dates=excluded,
        role=getattr(trip, "role", None) or "rider",
        vehicle_type=getattr(trip, "vehicle_type", None),
        seats_available=int(getattr(trip, "seats_available", None) or 1),
        fuel_cost=getattr(trip, "fuel_cost", None),
        is_active=bool(trip.is_active),
        created_at=trip.created_at,
    )


def commute_log_to_out(log: CommuteLog) -> CommuteLogOut:
    return CommuteLogOut(
        id=log.id,
        college_id=log.college_id,
        origin_area=log.origin_area,
        destination_area=log.destination_area,
        departure_time=log.departure_time,
        arrival_time=log.arrival_time,
        travel_minutes=log.travel_minutes,
        mode=log.mode or "bus",
        cost=float(log.cost or 0.0),
        created_at=log.created_at,
    )
