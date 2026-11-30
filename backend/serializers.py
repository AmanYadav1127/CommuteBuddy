"""Convert database objects into API response models."""

from typing import Optional

from models import CarpoolRequest, CommuteLog, Trip, User
from schemas import CommuteLogOut, RequestOut, TripOut, UserOut
from utils import mask_phone


def user_to_out(
    user: User,
    is_self: bool = False,
    has_accepted_request: bool = False,
) -> UserOut:
    # Phone stays hidden until a carpool request is accepted (or self).
    show_phone = is_self or has_accepted_request
    phone = user.phone if show_phone else mask_phone(user.phone, False)
    return UserOut(
        id=user.id,
        name=user.name,
        email=user.email,
        college=user.college,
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
        is_demo=bool(user.is_demo),
    )


def request_to_out(
    req: CarpoolRequest,
    viewer_id: Optional[int] = None,
) -> RequestOut:
    partner_phone = None
    if req.status == "accepted" and viewer_id is not None:
        partner = req.to_user if req.from_user_id == viewer_id else req.from_user
        if partner and partner.phone:
            partner_phone = partner.phone

    return RequestOut(
        id=req.id,
        from_user_id=req.from_user_id,
        to_user_id=req.to_user_id,
        trip_id=req.trip_id,
        from_name=req.from_user.name if req.from_user else "Unknown",
        to_name=req.to_user.name if req.to_user else "Unknown",
        from_area=req.from_user.home_area if req.from_user else "",
        to_area=req.to_user.home_area if req.to_user else "",
        from_verified=bool(req.from_user.verified) if req.from_user else False,
        to_verified=bool(req.to_user.verified) if req.to_user else False,
        partner_phone=partner_phone,
        status=req.status,
        message=req.message,
        created_at=req.created_at,
    )


def trip_to_out(trip: Trip) -> TripOut:
    days = [d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()]
    return TripOut(
        id=trip.id,
        user_id=trip.user_id,
        pickup_area=trip.pickup_area,
        pickup_lat=trip.pickup_lat,
        pickup_lng=trip.pickup_lng,
        drop_area=trip.drop_area,
        drop_lat=trip.drop_lat,
        drop_lng=trip.drop_lng,
        departure_time=trip.departure_time,
        days_of_week=days,
        is_active=bool(trip.is_active),
        created_at=trip.created_at,
    )


def commute_log_to_out(log: CommuteLog) -> CommuteLogOut:
    return CommuteLogOut(
        id=log.id,
        origin_area=log.origin_area,
        destination_area=log.destination_area,
        departure_time=log.departure_time,
        arrival_time=log.arrival_time,
        travel_minutes=log.travel_minutes,
        mode=log.mode or "bus",
        cost=float(log.cost or 0.0),
        created_at=log.created_at,
    )
