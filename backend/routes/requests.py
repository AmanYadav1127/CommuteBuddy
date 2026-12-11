"""Carpool join requests: create, list and respond (college-scoped)."""

from datetime import date as date_cls, datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from ml.matching import find_matches
from models import CarpoolRequest, Chat, Trip, User, UserBlock
from moderation import is_user_restricted
from routes.chat import ensure_chat_for_request, find_chat_id_for, sync_chat_state
from schedule_utils import (
    csv_dates_set,
    next_occurrence_for_trip,
    parse_iso_date,
    trip_occurs_on,
)
from schemas import (
    PublishedTripInSentOut,
    RequestBroadcastCreate,
    RequestBroadcastResponse,
    RequestCreate,
    RequestOut,
    RequestRespond,
    RequestsList,
)
from serializers import request_to_out

router = APIRouter(prefix="/api/requests", tags=["requests"])


def _is_blocked(db: Session, user_a: int, user_b: int) -> bool:
    return (
        db.query(UserBlock)
        .filter(
            ((UserBlock.blocker_id == user_a) & (UserBlock.blocked_user_id == user_b))
            | ((UserBlock.blocker_id == user_b) & (UserBlock.blocked_user_id == user_a))
        )
        .first()
        is not None
    )


@router.post("", response_model=RequestOut, status_code=201)
def create_request(
    payload: RequestCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.to_user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot request yourself")

    target = db.get(User, payload.to_user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Student not found")
    target_restricted, _ = is_user_restricted(db, target.id)
    if target_restricted:
        raise HTTPException(status_code=400, detail="This user is not currently available for carpooling")

    same_college = (
        target.college_id == current_user.college_id
        if (target.college_id is not None and current_user.college_id is not None)
        else target.college == current_user.college
    )
    if not same_college and not payload.allow_cross_college:
        raise HTTPException(status_code=400, detail="Only same-college students can carpool")
    if current_user.verified and not target.verified and not payload.allow_unverified:
        raise HTTPException(status_code=400, detail="Verified students can only carpool with verified students")
    if _is_blocked(db, current_user.id, target.id):
        raise HTTPException(status_code=403, detail="Cannot send request to a blocked user")

    today_obj = date_cls.today()
    req_ride_date: str | None = payload.ride_date
    if req_ride_date:
        parsed_req = parse_iso_date(req_ride_date)
        if parsed_req is None:
            raise HTTPException(status_code=400, detail="Invalid ride date")
        if parsed_req < today_obj:
            raise HTTPException(status_code=400, detail="Past dates are not allowed for requests")
        req_ride_date = parsed_req.isoformat()

    if payload.trip_id is not None:
        target_trip = db.get(Trip, payload.trip_id)
        if target_trip is None or not target_trip.is_active:
            raise HTTPException(status_code=404, detail="Ride not found or no longer active")
        if req_ride_date is None:
            req_ride_date = next_occurrence_for_trip(target_trip, ref=today_obj)
        req_parsed = parse_iso_date(req_ride_date)
        if req_parsed is None or not trip_occurs_on(target_trip, req_parsed):
            raise HTTPException(
                status_code=400,
                detail=f"This ride does not run on {req_ride_date}",
            )
    elif req_ride_date is None:
        req_ride_date = today_obj.isoformat()

    dup_q = db.query(CarpoolRequest).filter(
        CarpoolRequest.from_user_id == current_user.id,
        CarpoolRequest.to_user_id == target.id,
        CarpoolRequest.status == "pending",
    )
    if payload.trip_id is not None:
        dup_q = dup_q.filter(
            CarpoolRequest.trip_id == payload.trip_id,
            CarpoolRequest.ride_date == req_ride_date,
        )
    else:
        dup_q = dup_q.filter(CarpoolRequest.ride_date == req_ride_date)

    if dup_q.first():
        raise HTTPException(
            status_code=400,
            detail=f"A pending request already exists for {req_ride_date}",
        )

    request = CarpoolRequest(
        college_id=current_user.college_id,
        from_user_id=current_user.id,
        to_user_id=target.id,
        trip_id=payload.trip_id,
        ride_date=req_ride_date,
        message=payload.message,
        status="pending",
    )
    db.add(request)
    db.commit()
    db.refresh(request)
    return request_to_out(request, viewer_id=current_user.id, viewer_college_id=current_user.college_id)


@router.post("/broadcast", response_model=RequestBroadcastResponse, status_code=201)
def broadcast_route_request(
    payload: RequestBroadcastCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Send a ride request to every matching classmate currently on the same route."""
    matched = find_matches(
        current_user,
        db,
        window_min=payload.window,
        cross_college=payload.cross_college,
        include_unverified=payload.include_unverified,
    )

    created: list[CarpoolRequest] = []
    skipped = 0
    for item in matched["matches"]:
        target_id = item["user_id"]
        if item.get("request_status") in ("pending", "accepted"):
            skipped += 1
            continue
        if _is_blocked(db, current_user.id, target_id):
            skipped += 1
            continue
        already = (
            db.query(CarpoolRequest)
            .filter(
                CarpoolRequest.from_user_id == current_user.id,
                CarpoolRequest.to_user_id == target_id,
                CarpoolRequest.status.in_(("pending", "accepted")),
            )
            .first()
        )
        if already:
            skipped += 1
            continue

        msg = payload.message or (
            f"Hi! I'm on the {item['home_area']} → {item['drop_area']} route "
            f"around {item['departure_time']}. Want to share this ride?"
        )
        req = CarpoolRequest(
            college_id=current_user.college_id,
            from_user_id=current_user.id,
            to_user_id=target_id,
            trip_id=item.get("trip_id"),
            ride_date=item.get("ride_date") or date_cls.today().isoformat(),
            message=msg,
            status="pending",
        )
        db.add(req)
        created.append(req)

    if created:
        db.commit()
        for req in created:
            db.refresh(req)

    return RequestBroadcastResponse(
        sent_count=len(created),
        skipped_count=skipped,
        requests=[
            request_to_out(r, viewer_id=current_user.id, viewer_college_id=current_user.college_id)
            for r in created
        ],
    )


@router.get("", response_model=RequestsList)
def list_requests(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    incoming = (
        db.query(CarpoolRequest)
        .filter(CarpoolRequest.to_user_id == current_user.id)
        .order_by(CarpoolRequest.created_at.desc())
        .all()
    )
    outgoing = (
        db.query(CarpoolRequest)
        .filter(CarpoolRequest.from_user_id == current_user.id)
        .order_by(CarpoolRequest.created_at.desc())
        .all()
    )
    my_trips = (
        db.query(Trip)
        .filter(Trip.user_id == current_user.id)
        .order_by(Trip.created_at.desc(), Trip.id.desc())
        .all()
    )

    latest_trip_id = my_trips[0].id if my_trips else None
    published_rides: list[PublishedTripInSentOut] = []
    for trip in my_trips:
        linked = [
            r
            for r in incoming
            if r.trip_id == trip.id or (r.trip_id is None and trip.id == latest_trip_id)
        ]
        acc_count = sum(1 for r in linked if r.status == "accepted")
        dec_count = sum(1 for r in linked if r.status == "declined")
        if not trip.is_active:
            trip_status = "cancelled"
        elif acc_count > 0:
            trip_status = "accepted"
        elif linked and dec_count == len(linked):
            trip_status = "rejected"
        else:
            trip_status = "open"

        days = [d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()]
        is_rec = bool(getattr(trip, "is_recurring", False))
        ride_date_str = (
            getattr(trip, "ride_date", None)
            if not is_rec and getattr(trip, "ride_date", None)
            else next_occurrence_for_trip(trip)
        )
        published_rides.append(
            PublishedTripInSentOut(
                trip_id=trip.id,
                pickup_area=trip.pickup_area,
                drop_area=trip.drop_area,
                route_key=f"{trip.pickup_area} → {trip.drop_area}",
                date=ride_date_str,
                ride_date=getattr(trip, "ride_date", None) or ride_date_str,
                is_recurring=is_rec,
                start_date=getattr(trip, "start_date", None),
                end_date=getattr(trip, "end_date", None),
                excluded_dates=sorted(csv_dates_set(getattr(trip, "excluded_dates", None))),
                departure_time=trip.departure_time,
                days_of_week=days,
                seats_available=int(getattr(trip, "seats_available", None) or 1),
                role=getattr(trip, "role", None) or "rider",
                vehicle_type=getattr(trip, "vehicle_type", None),
                fuel_cost=getattr(trip, "fuel_cost", None),
                status=trip_status,
                incoming_count=len(linked),
                accepted_count=acc_count,
                created_at=trip.created_at or datetime.utcnow(),
            )
        )

    return RequestsList(
        incoming=[
            request_to_out(
                r,
                viewer_id=current_user.id,
                viewer_college_id=current_user.college_id,
                chat_id=(
                    find_chat_id_for(db, r.trip_id, r.to_user_id, r.from_user_id, r.ride_date)
                    if r.status == "accepted"
                    else None
                ),
            )
            for r in incoming
        ],
        outgoing=[
            request_to_out(
                r,
                viewer_id=current_user.id,
                viewer_college_id=current_user.college_id,
                chat_id=(
                    find_chat_id_for(db, r.trip_id, r.to_user_id, r.from_user_id, r.ride_date)
                    if r.status == "accepted"
                    else None
                ),
            )
            for r in outgoing
        ],
        published_rides=published_rides,
    )


@router.delete("/{request_id}")
def cancel_sent_request(
    request_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    req = db.get(CarpoolRequest, request_id)
    if req is None or req.from_user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Request not found")
    req.status = "cancelled"
    linked_chats = (
        db.query(Chat)
        .filter(Chat.publisher_id == req.to_user_id, Chat.rider_id == req.from_user_id)
        .all()
    )
    for c in linked_chats:
        sync_chat_state(c, db)
    db.commit()
    return {"status": "cancelled", "id": request_id, "ride_date": req.ride_date}


@router.post("/{request_id}/respond", response_model=RequestOut)
def respond_request(
    request_id: int,
    payload: RequestRespond,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.status not in ("accepted", "declined"):
        raise HTTPException(status_code=400, detail="Status must be accepted or declined")

    request = db.get(CarpoolRequest, request_id)
    if request is None:
        raise HTTPException(status_code=404, detail="Request not found")
    if request.to_user_id != current_user.id:
        raise HTTPException(status_code=403, detail="Only the recipient can respond")
    if request.status != "pending":
        raise HTTPException(status_code=400, detail="Request already answered")

    request.status = payload.status
    request.responded_at = datetime.utcnow()
    chat_id = None
    if payload.status == "accepted":
        chat = ensure_chat_for_request(request, db, allow_cross_college=True)
        chat_id = chat.id if chat else None
    db.commit()
    db.refresh(request)
    return request_to_out(
        request,
        viewer_id=current_user.id,
        viewer_college_id=current_user.college_id,
        chat_id=chat_id,
    )
