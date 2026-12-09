"""Carpool join requests: create, list and respond (college-scoped)."""

from datetime import datetime

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from ml.matching import find_matches
from models import CarpoolRequest, User, UserBlock
from schemas import (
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

    existing = (
        db.query(CarpoolRequest)
        .filter(
            CarpoolRequest.from_user_id == current_user.id,
            CarpoolRequest.to_user_id == target.id,
            CarpoolRequest.status == "pending",
        )
        .first()
    )
    if existing:
        raise HTTPException(status_code=400, detail="A pending request already exists")

    request = CarpoolRequest(
        college_id=current_user.college_id,
        from_user_id=current_user.id,
        to_user_id=target.id,
        trip_id=payload.trip_id,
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
    return RequestsList(
        incoming=[
            request_to_out(r, viewer_id=current_user.id, viewer_college_id=current_user.college_id)
            for r in incoming
        ],
        outgoing=[
            request_to_out(r, viewer_id=current_user.id, viewer_college_id=current_user.college_id)
            for r in outgoing
        ],
    )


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
    db.commit()
    db.refresh(request)
    return request_to_out(request, viewer_id=current_user.id, viewer_college_id=current_user.college_id)
