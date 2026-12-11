"""Ride chat endpoints: 1-to-1 messaging created on accepted carpool requests."""

from __future__ import annotations

from datetime import date as date_cls, timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from auth import get_current_user
from config import CARPOOL_SEATS, CHAT_CONFIG, MODE_PARAMS, RIDE_LIMITS
from database import get_db
from distance import get_road_distance
from fare_utils import count_accepted_riders_for_trip, ride_fare_breakdown_for_trip
from models import (
    CarpoolRequest,
    Chat,
    ChatMessage,
    College,
    Trip,
    User,
    UserBlock,
    UserReport,
    UserStatus,
    utcnow_naive,
)
from moderation import BANNED_STATUSES, submit_user_report
from schedule_utils import csv_dates_set, next_occurrence_for_trip, parse_iso_date
from schemas import (
    ChatDetailOut,
    ChatListResponse,
    ChatMessageCreate,
    ChatMessageOut,
    ChatReportCreate,
    ChatSummaryOut,
)
from security import rate_limiter
from utils import display_name

router = APIRouter(prefix="/api/chats", tags=["chat"])


def _is_blocked_pair(db: Session, user_a: int, user_b: int) -> bool:
    return (
        db.query(UserBlock)
        .filter(
            ((UserBlock.blocker_id == user_a) & (UserBlock.blocked_user_id == user_b))
            | ((UserBlock.blocker_id == user_b) & (UserBlock.blocked_user_id == user_a))
        )
        .first()
        is not None
    )


def ensure_chat_for_request(
    req: CarpoolRequest,
    db: Session,
    allow_cross_college: bool = True,
) -> Optional[Chat]:
    """Create (or reuse for repeating series) a chat ONLY for an accepted request."""
    if req.status != "accepted":
        return None

    publisher = db.get(User, req.to_user_id)
    rider = db.get(User, req.from_user_id)
    if publisher is None or rider is None:
        return None

    same_college = (
        publisher.college_id == rider.college_id
        if (publisher.college_id is not None and rider.college_id is not None)
        else publisher.college == rider.college
    )
    if not same_college and not allow_cross_college:
        return None

    trip = db.get(Trip, req.trip_id) if req.trip_id else None
    if trip is None:
        trip = (
            db.query(Trip)
            .filter(Trip.user_id == req.to_user_id)
            .order_by(Trip.id.desc())
            .first()
        )
    ride_id = trip.id if trip else None
    is_rec = bool(getattr(trip, "is_recurring", False)) if trip else False
    r_date = req.ride_date or (
        next_occurrence_for_trip(trip) if trip else date_cls.today().isoformat()
    )

    q = db.query(Chat).filter(
        Chat.publisher_id == req.to_user_id,
        Chat.rider_id == req.from_user_id,
    )
    if ride_id is not None:
        q = q.filter(Chat.ride_id == ride_id)
    else:
        q = q.filter(Chat.ride_id == None)

    if not is_rec and r_date:
        q = q.filter(Chat.ride_date == r_date)

    chat = q.first()
    if chat is None:
        chat = Chat(
            ride_id=ride_id,
            publisher_id=req.to_user_id,
            rider_id=req.from_user_id,
            college_id=req.college_id or publisher.college_id,
            ride_date=r_date,
            accepted_dates=r_date or "",
            is_recurring=is_rec,
            status="active",
        )
        db.add(chat)
        db.flush()
    else:
        dates = csv_dates_set(chat.accepted_dates)
        if r_date:
            dates.add(r_date)
        chat.accepted_dates = ",".join(sorted(dates))
        if not chat.ride_date and r_date:
            chat.ride_date = r_date
        if chat.status not in ("blocked", "cancelled"):
            chat.status = "active"
            chat.readonly_reason = None
        chat.updated_at = utcnow_naive()

    return chat


def sync_chat_state(chat: Chat, db: Session) -> tuple[str, Optional[str], list[str]]:
    """Evaluate dynamic safety/cancellation/expiration status for a chat."""
    trip = db.get(Trip, chat.ride_id) if chat.ride_id else None
    excluded = csv_dates_set(getattr(trip, "excluded_dates", None)) if trip else set()

    # Gather accepted & cancelled request dates linking this rider and publisher on this ride
    req_q = db.query(CarpoolRequest).filter(
        CarpoolRequest.from_user_id == chat.rider_id,
        CarpoolRequest.to_user_id == chat.publisher_id,
    )
    if chat.ride_id is not None:
        req_q = req_q.filter(
            (CarpoolRequest.trip_id == chat.ride_id) | (CarpoolRequest.trip_id == None)
        )
    all_reqs = req_q.all()

    accepted_dates = csv_dates_set(chat.accepted_dates)
    for r in all_reqs:
        if r.status == "accepted" and r.ride_date:
            accepted_dates.add(r.ride_date)

    cancelled_dates = {r.ride_date for r in all_reqs if r.status == "cancelled" and r.ride_date}
    active_dates = sorted(d for d in accepted_dates if d not in excluded and d not in cancelled_dates)
    if not active_dates and not chat.is_recurring and chat.ride_date:
        if chat.ride_date not in excluded and chat.ride_date not in cancelled_dates:
            # Check if there is still an accepted request (e.g. without ride_date)
            has_cancelled_single = any(
                r.status == "cancelled" and (r.ride_date in (chat.ride_date, None))
                for r in all_reqs
            )
            has_accepted_single = any(
                r.status == "accepted" and (r.ride_date in (chat.ride_date, None))
                for r in all_reqs
            )
            if has_accepted_single and not has_cancelled_single:
                active_dates = [chat.ride_date]

    new_status = "active"
    reason: Optional[str] = None

    if _is_blocked_pair(db, chat.publisher_id, chat.rider_id):
        new_status = "blocked"
        reason = "Chat closed because a participant blocked the other."
        # Silence notifications on blocked chats
        (
            db.query(ChatMessage)
            .filter(ChatMessage.chat_id == chat.id, ChatMessage.is_read == False)
            .update({"is_read": True}, synchronize_session=False)
        )
    elif (
        db.query(UserStatus.id)
        .filter(
            UserStatus.user_id.in_((chat.publisher_id, chat.rider_id)),
            UserStatus.status.in_(BANNED_STATUSES),
        )
        .first()
        is not None
    ):
        new_status = "read_only"
        reason = "Chat is read-only because a participant account has been suspended or banned."
    elif trip is not None and not trip.is_active:
        new_status = "cancelled"
        reason = "This ride was cancelled — chat is read-only."
    elif (not chat.is_recurring and (chat.ride_date in excluded or not active_dates)) or (
        chat.is_recurring and not active_dates and (excluded or cancelled_dates)
    ):
        new_status = "cancelled"
        reason = "Ride or accepted date was cancelled — chat is read-only."
    else:
        grace_days = int(CHAT_CONFIG.get("read_only_grace_days", 2))
        ref_date = None
        if chat.is_recurring:
            parsed_active = [parse_iso_date(d) for d in active_dates]
            parsed_active = [d for d in parsed_active if d is not None]
            end_d = parse_iso_date(getattr(trip, "end_date", None)) if trip else None
            ref_date = max(parsed_active) if parsed_active else end_d
        else:
            ref_date = parse_iso_date(chat.ride_date)

        if ref_date is not None:
            today = date_cls.today()
            if today > ref_date + timedelta(days=grace_days):
                new_status = "archived"
                reason = f"Ride date passed over {grace_days} days ago — chat archived (read-only)."
            elif today > ref_date:
                new_status = "read_only"
                reason = "Ride date has passed — chat is read-only."

    if chat.status != new_status or chat.readonly_reason != reason:
        chat.status = new_status
        chat.readonly_reason = reason
        db.add(chat)

    return new_status, reason, active_dates


def find_chat_id_for(
    db: Session,
    ride_id: Optional[int],
    publisher_id: int,
    rider_id: int,
    ride_date: Optional[str] = None,
) -> Optional[int]:
    q = db.query(Chat).filter(
        Chat.publisher_id == publisher_id,
        Chat.rider_id == rider_id,
    )
    if ride_id is not None:
        q = q.filter((Chat.ride_id == ride_id) | (Chat.ride_id == None))
    rows = q.order_by(Chat.id.desc()).all()
    if not rows:
        return None
    if ride_date:
        for row in rows:
            if row.is_recurring or row.ride_date == ride_date:
                return row.id
    return rows[0].id


def _assert_participant(chat: Chat, current_user: User) -> None:
    if current_user.id not in (chat.publisher_id, chat.rider_id):
        raise HTTPException(
            status_code=403,
            detail="Only the ride publisher and rider can access this chat",
        )


def _serialize_chat(
    chat: Chat,
    current_user: User,
    db: Session,
    status: str,
    reason: Optional[str],
    active_dates: list[str],
) -> ChatSummaryOut:
    other_id = chat.rider_id if chat.publisher_id == current_user.id else chat.publisher_id
    other = db.get(User, other_id)
    trip = db.get(Trip, chat.ride_id) if chat.ride_id else None

    viewer_col_id = current_user.college_id
    other_col_id = other.college_id if other else None
    is_other_col = (
        viewer_col_id is not None
        and other_col_id is not None
        and viewer_col_id != other_col_id
    )
    col_obj = db.get(College, other_col_id) if other_col_id else None

    pickup = trip.pickup_area if trip else (other.home_area if other else "Pickup")
    drop = trip.drop_area if trip else (col_obj.short_name if col_obj else (other.college if other else "Campus"))
    dep_time = trip.departure_time if trip else (other.usual_departure if other else "08:30")
    days = [d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()] if trip else []

    last_msg = (
        db.query(ChatMessage)
        .filter(ChatMessage.chat_id == chat.id)
        .order_by(ChatMessage.id.desc())
        .first()
    )
    unread_count = (
        0
        if status == "blocked"
        else db.query(ChatMessage)
        .filter(
            ChatMessage.chat_id == chat.id,
            ChatMessage.sender_id != current_user.id,
            ChatMessage.is_read == False,
        )
        .count()
    )

    shown_date = (
        active_dates[0]
        if chat.is_recurring and active_dates
        else (chat.ride_date or (active_dates[0] if active_dates else None))
    )

    chat_total_fare = 0
    chat_fare_badge = "Estimate"
    chat_fare_breakdown = None
    if trip is not None:
        dist = get_road_distance(
            float(trip.pickup_lat),
            float(trip.pickup_lng),
            float(trip.drop_lat),
            float(trip.drop_lng),
            db=db,
            college_id=trip.college_id,
        )
        accepted_count = count_accepted_riders_for_trip(db, trip.id, chat.publisher_id, shown_date)
        chat_fare_breakdown, chat_fare_badge, _ = ride_fare_breakdown_for_trip(
            trip,
            distance_km=float(dist["distance_km"]),
            accepted_riders=accepted_count,
            mode_params=MODE_PARAMS,
            carpool_seats=CARPOOL_SEATS,
            auto_max_riders=int(RIDE_LIMITS.get("auto_max_riders", 3)),
        )
        chat_total_fare = int(chat_fare_breakdown["total_fare"])

    return ChatSummaryOut(
        id=chat.id,
        ride_id=chat.ride_id,
        publisher_id=chat.publisher_id,
        rider_id=chat.rider_id,
        other_user_id=other_id,
        other_name=display_name(other.name) if other else "Student",
        other_verified=bool(other.verified) if other else False,
        is_other_college=is_other_col,
        college_short_name=col_obj.short_name if col_obj else None,
        pickup_area=pickup,
        drop_area=drop,
        route_key=f"{pickup} → {drop}",
        ride_date=shown_date,
        accepted_dates=active_dates,
        departure_time=dep_time,
        is_recurring=bool(chat.is_recurring),
        days_of_week=days,
        status=status,
        readonly_reason=reason,
        is_writable=(status == "active"),
        last_message=last_msg.body if last_msg else None,
        last_message_at=last_msg.created_at if last_msg else None,
        last_message_id=last_msg.id if last_msg else None,
        last_sender_id=last_msg.sender_id if last_msg else None,
        unread_count=unread_count,
        total_fare=chat_total_fare,
        fare_badge=chat_fare_badge,
        fare_breakdown=chat_fare_breakdown,
        created_at=chat.created_at or utcnow_naive(),
    )


@router.get("", response_model=ChatListResponse)
def list_chats(
    include_archived: bool = False,
    cross_college: bool = True,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(Chat)
        .filter(
            (Chat.publisher_id == current_user.id) | (Chat.rider_id == current_user.id)
        )
        .order_by(Chat.updated_at.desc(), Chat.id.desc())
        .all()
    )

    summaries: list[ChatSummaryOut] = []
    total_unread = 0
    for c in rows:
        st, reason, active_dates = sync_chat_state(c, db)
        if st == "archived" and not include_archived:
            continue
        item = _serialize_chat(c, current_user, db, st, reason, active_dates)
        if not cross_college and item.is_other_college:
            continue
        summaries.append(item)
        total_unread += item.unread_count

    db.commit()
    summaries.sort(
        key=lambda x: (x.last_message_at or x.created_at, x.id),
        reverse=True,
    )
    return ChatListResponse(chats=summaries, total_unread=total_unread)


@router.get("/{chat_id}", response_model=ChatDetailOut)
def get_chat_detail(
    chat_id: int,
    mark_read: bool = Query(default=True),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.get(Chat, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    _assert_participant(chat, current_user)

    st, reason, active_dates = sync_chat_state(chat, db)
    if mark_read and st != "blocked":
        (
            db.query(ChatMessage)
            .filter(
                ChatMessage.chat_id == chat.id,
                ChatMessage.sender_id != current_user.id,
                ChatMessage.is_read == False,
            )
            .update({"is_read": True}, synchronize_session=False)
        )
    db.commit()

    msgs = (
        db.query(ChatMessage)
        .filter(ChatMessage.chat_id == chat.id)
        .order_by(ChatMessage.created_at.asc(), ChatMessage.id.asc())
        .all()
    )
    sender_cache: dict[int, str] = {}
    msg_out: list[ChatMessageOut] = []
    for m in msgs:
        if m.sender_id not in sender_cache:
            u = db.get(User, m.sender_id)
            sender_cache[m.sender_id] = display_name(u.name) if u else "Student"
        msg_out.append(
            ChatMessageOut(
                id=m.id,
                chat_id=m.chat_id,
                sender_id=m.sender_id,
                sender_name=sender_cache[m.sender_id],
                is_mine=(m.sender_id == current_user.id),
                ride_date=m.ride_date,
                body=m.body,
                created_at=m.created_at or utcnow_naive(),
                is_read=bool(m.is_read),
            )
        )

    summary = _serialize_chat(chat, current_user, db, st, reason, active_dates)
    return ChatDetailOut(
        chat=summary,
        messages=msg_out,
        max_message_length=int(CHAT_CONFIG.get("max_message_length", 500)),
    )


@router.post("/{chat_id}/messages", response_model=ChatMessageOut, status_code=201)
def send_message(
    chat_id: int,
    payload: ChatMessageCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.get(Chat, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    _assert_participant(chat, current_user)

    st, reason, active_dates = sync_chat_state(chat, db)
    db.commit()
    if st != "active":
        raise HTTPException(
            status_code=400,
            detail=reason or "This chat is read-only",
        )

    max_len = int(CHAT_CONFIG.get("max_message_length", 500))
    clean_body = payload.body.replace("\x00", "").strip()
    if not clean_body:
        raise HTTPException(status_code=400, detail="Message cannot be empty")
    if len(clean_body) > max_len:
        raise HTTPException(
            status_code=400,
            detail=f"Message cannot exceed {max_len} characters",
        )

    rate_limiter.check(
        "chat_send",
        f"user:{current_user.id}",
        limit=int(CHAT_CONFIG.get("rate_limit_messages", 20)),
        window_seconds=int(CHAT_CONFIG.get("rate_limit_window_seconds", 60)),
    )

    msg_date = payload.ride_date or (
        active_dates[0] if active_dates else chat.ride_date
    )
    msg = ChatMessage(
        chat_id=chat.id,
        sender_id=current_user.id,
        ride_date=msg_date,
        body=clean_body,
        created_at=utcnow_naive(),
        is_read=False,
    )
    chat.updated_at = utcnow_naive()
    db.add(msg)
    db.commit()
    db.refresh(msg)

    return ChatMessageOut(
        id=msg.id,
        chat_id=msg.chat_id,
        sender_id=msg.sender_id,
        sender_name=display_name(current_user.name),
        is_mine=True,
        ride_date=msg.ride_date,
        body=msg.body,
        created_at=msg.created_at or utcnow_naive(),
        is_read=bool(msg.is_read),
    )


@router.post("/{chat_id}/read")
def mark_chat_read(
    chat_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.get(Chat, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    _assert_participant(chat, current_user)

    updated = (
        db.query(ChatMessage)
        .filter(
            ChatMessage.chat_id == chat.id,
            ChatMessage.sender_id != current_user.id,
            ChatMessage.is_read == False,
        )
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return {"status": "ok", "marked_read": int(updated)}


@router.post("/{chat_id}/block")
def block_from_chat(
    chat_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.get(Chat, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    _assert_participant(chat, current_user)

    other_id = chat.rider_id if chat.publisher_id == current_user.id else chat.publisher_id
    existing = (
        db.query(UserBlock)
        .filter(
            UserBlock.blocker_id == current_user.id,
            UserBlock.blocked_user_id == other_id,
        )
        .first()
    )
    if not existing:
        db.add(UserBlock(blocker_id=current_user.id, blocked_user_id=other_id))

    sync_chat_state(chat, db)
    db.commit()
    return {"status": "blocked", "chat_id": chat_id, "user_id": other_id}


@router.post("/{chat_id}/report", status_code=201)
def report_from_chat(
    chat_id: int,
    payload: ChatReportCreate,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    chat = db.get(Chat, chat_id)
    if chat is None:
        raise HTTPException(status_code=404, detail="Chat not found")
    _assert_participant(chat, current_user)

    other_id = chat.rider_id if chat.publisher_id == current_user.id else chat.publisher_id
    return submit_user_report(
        db=db,
        reporter=current_user,
        target_id=other_id,
        reason=payload.reason,
        details=payload.details,
        source_type="chat",
        chat_id=chat_id,
        trip_id=chat.ride_id,
        request=request,
    )
