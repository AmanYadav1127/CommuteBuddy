"""
Core moderation, reporting, warning, and banning logic for CommuteBuddy.

All thresholds (warning count, auto-ban count, report expiry days, daily limit,
allowed reasons, note length, admin contact) are read from
``backend/config/thresholds.json`` ("moderation" section).
"""

from __future__ import annotations

from collections import Counter
from datetime import timedelta
from typing import Optional

from fastapi import HTTPException, Request
from sqlalchemy.orm import Session

from config import get_moderation_config
from models import (
    AdminAction,
    CarpoolRequest,
    Chat,
    Trip,
    User,
    UserNotice,
    UserReport,
    UserSession,
    UserStatus,
    UserWarning,
)
from security import utcnow_naive, write_audit_log

BANNED_STATUSES = ("banned", "suspended")

REASON_ALIASES = {
    "no show": "no-show",
    "unsafe behavior": "unsafe behaviour",
}


def sanitize_text(value: Optional[str], max_len: int = 500) -> Optional[str]:
    """Strip control/NUL bytes and enforce max length."""
    if value is None:
        return None
    cleaned = value.replace("\x00", "").strip()
    if not cleaned:
        return None
    if len(cleaned) > max_len:
        raise HTTPException(
            status_code=400,
            detail=f"Text cannot exceed {max_len} characters.",
        )
    return cleaned


def get_or_create_user_status(db: Session, user_id: int) -> UserStatus:
    st = db.query(UserStatus).filter(UserStatus.user_id == user_id).first()
    if st is None:
        st = UserStatus(
            user_id=user_id,
            status="active",
            needs_admin_review=False,
            updated_at=utcnow_naive(),
        )
        db.add(st)
        db.flush()
    return st


def is_user_restricted(db: Session, user_id: int) -> tuple[bool, Optional[UserStatus]]:
    st = db.query(UserStatus).filter(UserStatus.user_id == user_id).first()
    if st is not None and st.status in BANNED_STATUSES:
        return True, st
    return False, st


def restricted_user_ids(db: Session) -> set[int]:
    """Return IDs of all currently banned or suspended users."""
    rows = (
        db.query(UserStatus.user_id)
        .filter(UserStatus.status.in_(BANNED_STATUSES))
        .all()
    )
    return {uid for (uid,) in rows}


def banned_login_message(st: UserStatus) -> str:
    cfg = get_moderation_config()
    label = "suspended" if st.status == "suspended" else "banned"
    category = st.ban_reason_category or "community guidelines violation"
    contact = cfg.get("admin_contact", "admin@commutebuddy.in")
    return (
        f"Your account has been {label} (Reason: {category}). "
        f"Contact the administrator at {contact} for assistance."
    )


def has_shared_interaction(db: Session, user_a: int, user_b: int) -> bool:
    """
    A user may only report someone they have shared a ride, request, or chat with:
    - Any CarpoolRequest between user_a and user_b (either direction)
    - Any Chat between user_a and user_b
    - Both confirmed/requested onto the same Trip
    """
    req_exists = (
        db.query(CarpoolRequest.id)
        .filter(
            ((CarpoolRequest.from_user_id == user_a) & (CarpoolRequest.to_user_id == user_b))
            | ((CarpoolRequest.from_user_id == user_b) & (CarpoolRequest.to_user_id == user_a))
        )
        .first()
    )
    if req_exists is not None:
        return True

    chat_exists = (
        db.query(Chat.id)
        .filter(
            ((Chat.publisher_id == user_a) & (Chat.rider_id == user_b))
            | ((Chat.publisher_id == user_b) & (Chat.rider_id == user_a))
        )
        .first()
    )
    if chat_exists is not None:
        return True

    a_trips = {
        tid
        for (tid,) in db.query(CarpoolRequest.trip_id)
        .filter(CarpoolRequest.from_user_id == user_a, CarpoolRequest.trip_id != None)
        .all()
    }
    if a_trips:
        shared_trip = (
            db.query(CarpoolRequest.id)
            .filter(
                CarpoolRequest.from_user_id == user_b,
                CarpoolRequest.trip_id.in_(a_trips),
            )
            .first()
        )
        if shared_trip is not None:
            return True

    return False


def active_report_stats(db: Session, target_user_id: int) -> dict:
    """
    Count active (non-dismissed, non-expired, non-unban-reset) reports and
    distinct reporters for `target_user_id`.
    """
    cfg = get_moderation_config()
    expiry_days = int(cfg.get("report_expiry_days", 90))
    now = utcnow_naive()
    cutoff = now - timedelta(days=expiry_days)

    all_reports = (
        db.query(UserReport)
        .filter(UserReport.reported_user_id == target_user_id)
        .all()
    )
    total_reports = len(all_reports)
    total_unique_reporters = len({r.reporter_id for r in all_reports})

    counting_reports = [
        r
        for r in all_reports
        if r.status != "dismissed"
        and r.reset_by_unban_at is None
        and r.created_at is not None
        and r.created_at >= cutoff
    ]
    counting_unique_reporters = len({r.reporter_id for r in counting_reports})

    top_reason = "community guidelines violation"
    if counting_reports:
        top_reason = Counter(r.reason for r in counting_reports).most_common(1)[0][0]

    return {
        "total_reports": total_reports,
        "total_unique_reporters": total_unique_reporters,
        "active_reports": len(counting_reports),
        "active_unique_reporters": counting_unique_reporters,
        "top_reason": top_reason,
    }


def apply_ban_side_effects(
    db: Session,
    target: User,
    status_kind: str,
    reason_category: str,
    note: str,
    admin: Optional[User] = None,
    ban_type: str = "manual",
) -> None:
    """
    Enforce every consequence of banning/suspending `target`:
    1. Revoke all active sessions immediately.
    2. Cancel all published rides and notify affected riders (without naming reporters).
    3. Cancel outgoing requests to join other rides.
    4. Lock all chats involving `target` to read-only.
    5. Create an in-app notice for `target` and print console notice without reporter names.
    """
    now = utcnow_naive()
    cfg = get_moderation_config()
    admin_contact = cfg.get("admin_contact", "admin@commutebuddy.in")

    # 1. End all active sessions immediately
    (
        db.query(UserSession)
        .filter(UserSession.user_id == target.id, UserSession.revoked_at == None)
        .update({"revoked_at": now}, synchronize_session=False)
    )

    # 2. Cancel target's published rides and notify pending/accepted riders
    target_trips = db.query(Trip).filter(Trip.user_id == target.id).all()
    trip_map = {t.id: t for t in target_trips}
    for t in target_trips:
        if t.is_active:
            t.is_active = False

    incoming_reqs = (
        db.query(CarpoolRequest)
        .filter(
            CarpoolRequest.to_user_id == target.id,
            CarpoolRequest.status.in_(("pending", "accepted")),
        )
        .all()
    )
    notified_rider_keys: set[tuple[int, Optional[int], Optional[str]]] = set()
    for req in incoming_reqs:
        req.status = "cancelled"
        req.responded_at = now
        key = (req.from_user_id, req.trip_id, req.ride_date)
        if key in notified_rider_keys:
            continue
        notified_rider_keys.add(key)
        trip_obj = trip_map.get(req.trip_id) if req.trip_id else None
        route_label = (
            f"{trip_obj.pickup_area} -> {trip_obj.drop_area}"
            if trip_obj
            else "your upcoming carpool"
        )
        date_label = f" on {req.ride_date}" if req.ride_date else ""
        db.add(
            UserNotice(
                user_id=req.from_user_id,
                kind="ride_cancelled",
                title="Ride cancelled",
                message=(
                    f"The ride ({route_label}{date_label}) was cancelled because the ride host "
                    "is no longer available."
                ),
                is_read=False,
                created_at=now,
            )
        )

    # 3. Cancel target's requests to join other rides
    (
        db.query(CarpoolRequest)
        .filter(
            CarpoolRequest.from_user_id == target.id,
            CarpoolRequest.status.in_(("pending", "accepted")),
        )
        .update({"status": "cancelled", "responded_at": now}, synchronize_session=False)
    )

    # 4. Put all chats involving target into read-only mode
    chats = (
        db.query(Chat)
        .filter((Chat.publisher_id == target.id) | (Chat.rider_id == target.id))
        .all()
    )
    for chat in chats:
        if chat.status != "blocked":
            chat.status = "read_only"
            chat.readonly_reason = (
                "Chat is read-only because a participant account has been suspended or banned."
            )
            chat.updated_at = now

    # 5. In-app notice + console notice to banned user (never naming reporters)
    label = "suspended" if status_kind == "suspended" else "banned"
    notice_msg = (
        f"Your account has been {label} (Reason: {reason_category}). "
        f"Contact the administrator at {admin_contact} for assistance."
    )
    db.add(
        UserNotice(
            user_id=target.id,
            kind="account_ban",
            title=f"Account {label}",
            message=notice_msg,
            is_read=False,
            created_at=now,
        )
    )
    print(
        f"[BAN NOTICE] User: {target.email} | Status: {label} ({ban_type}) | "
        f"Reason category: {reason_category} | Contact: {admin_contact}"
    )


def evaluate_user_moderation(
    db: Session,
    target: User,
    request: Optional[Request] = None,
) -> dict:
    """
    Evaluate warning & auto-ban thresholds for `target` after a report or report state change.
    """
    cfg = get_moderation_config()
    warn_thr = int(cfg.get("warning_threshold_unique_reporters", 5))
    ban_thr = int(cfg.get("auto_ban_threshold_unique_reporters", 15))
    now = utcnow_naive()

    stats = active_report_stats(db, target.id)
    active_unique = stats["active_unique_reporters"]
    top_reason = stats["top_reason"]
    st = get_or_create_user_status(db, target.id)

    auto_banned_now = False
    warned_now = False

    if active_unique >= ban_thr and not target.is_admin:
        if st.status not in BANNED_STATUSES:
            st.status = "banned"
            st.ban_type = "auto"
            st.ban_reason_category = top_reason
            st.ban_note = (
                f"Automatically banned at {active_unique} unique reporters "
                f"(threshold: {ban_thr}). Pending admin review."
            )
            st.banned_at = now
            st.banned_by_admin_id = None
            st.needs_admin_review = True
            st.confirmed_at = None
            st.unbanned_at = None
            st.updated_at = now

            apply_ban_side_effects(
                db,
                target,
                status_kind="banned",
                reason_category=top_reason,
                note=st.ban_note,
                admin=None,
                ban_type="auto",
            )
            db.add(
                AdminAction(
                    admin_id=None,
                    target_user_id=target.id,
                    report_id=None,
                    action="auto_ban",
                    note=st.ban_note,
                    created_at=now,
                )
            )
            write_audit_log(
                db,
                "auto_ban",
                user_id=target.id,
                request=request,
                details=(
                    f"Auto-banned user #{target.id} ({target.email}) after "
                    f"{active_unique} unique reporters (reason: {top_reason})"
                ),
            )
            auto_banned_now = True
    elif active_unique >= warn_thr and not target.is_admin and st.status not in BANNED_STATUSES:
        existing_auto_warn = (
            db.query(UserWarning)
            .filter(
                UserWarning.user_id == target.id,
                UserWarning.source == "auto",
                UserWarning.reset_by_unban_at == None,
            )
            .first()
        )
        if existing_auto_warn is None:
            if st.status == "active":
                st.status = "warned"
                st.updated_at = now
            msg = (
                f"Community safety warning: {active_unique} different users have submitted "
                f"reports regarding your account. Reaching {ban_thr} unique reports leads to "
                "an automatic ban."
            )
            db.add(
                UserWarning(
                    user_id=target.id,
                    source="auto",
                    reason=top_reason,
                    message=msg,
                    issued_by_admin_id=None,
                    report_count_snapshot=active_unique,
                    created_at=now,
                )
            )
            write_audit_log(
                db,
                "auto_warning",
                user_id=target.id,
                request=request,
                details=(
                    f"Auto-warning issued for user #{target.id} ({target.email}) at "
                    f"{active_unique} unique reporters"
                ),
            )
            warned_now = True

    return {
        **stats,
        "status": st.status,
        "auto_banned_now": auto_banned_now,
        "warned_now": warned_now,
    }


def submit_user_report(
    db: Session,
    reporter: User,
    target_id: int,
    reason: str,
    details: Optional[str] = None,
    source_type: str = "profile",
    trip_id: Optional[int] = None,
    chat_id: Optional[int] = None,
    request: Optional[Request] = None,
) -> dict:
    """Validate and record a user report, then evaluate warning/auto-ban thresholds."""
    cfg = get_moderation_config()
    allowed_reasons = [str(r).strip().lower() for r in cfg.get("reasons", [])]
    max_note = int(cfg.get("max_note_length", 500))
    daily_limit = int(cfg.get("max_reports_per_day", 10))

    if target_id == reporter.id:
        raise HTTPException(status_code=400, detail="You cannot report yourself.")

    target = db.get(User, target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Student not found.")

    if target.is_admin or getattr(target, "role", "user") == "admin":
        raise HTTPException(
            status_code=403,
            detail="Administrators cannot be reported through this form.",
        )

    clean_reason = (reason or "").strip().lower()
    clean_reason = REASON_ALIASES.get(clean_reason, clean_reason)
    if clean_reason not in allowed_reasons:
        raise HTTPException(
            status_code=400,
            detail=f"Invalid reason. Choose one of: {', '.join(allowed_reasons)}",
        )

    clean_details = sanitize_text(details, max_len=max_note)
    src = (source_type or "profile").strip().lower()
    if src not in ("ride", "chat", "profile"):
        raise HTTPException(status_code=400, detail="Invalid report source type.")

    # Verify interaction context (chat or ride/request link)
    if chat_id is not None:
        chat = db.get(Chat, chat_id)
        if chat is None:
            raise HTTPException(status_code=404, detail="Chat not found.")
        if reporter.id not in (chat.publisher_id, chat.rider_id) or target.id not in (
            chat.publisher_id,
            chat.rider_id,
        ):
            raise HTTPException(
                status_code=403,
                detail="You can only report someone you have shared a ride, request, or chat with.",
            )
    elif not has_shared_interaction(db, reporter.id, target.id):
        raise HTTPException(
            status_code=403,
            detail="You can only report someone you have shared a ride, request, or chat with.",
        )

    if trip_id is not None and db.get(Trip, trip_id) is None:
        raise HTTPException(status_code=404, detail="Ride not found.")

    # Prevent duplicate report by same reporter for the same ride, chat, or profile case
    dup_q = db.query(UserReport).filter(
        UserReport.reporter_id == reporter.id,
        UserReport.reported_user_id == target.id,
        UserReport.source_type == src,
    )
    if src == "ride" and trip_id is not None:
        dup_q = dup_q.filter(UserReport.trip_id == trip_id)
        dup_msg = "You have already reported this user for this ride."
    elif src == "chat" and chat_id is not None:
        dup_q = dup_q.filter(UserReport.chat_id == chat_id)
        dup_msg = "You have already reported this user for this chat."
    else:
        dup_msg = "You have already reported this user for this case."

    if dup_q.first() is not None:
        raise HTTPException(status_code=400, detail=dup_msg)

    # Daily per-user rate limit
    day_cutoff = utcnow_naive() - timedelta(hours=24)
    recent_count = (
        db.query(UserReport)
        .filter(
            UserReport.reporter_id == reporter.id,
            UserReport.created_at >= day_cutoff,
        )
        .count()
    )
    if recent_count >= daily_limit:
        raise HTTPException(
            status_code=429,
            detail=f"Daily report limit ({daily_limit} reports per day) reached. Please try again tomorrow.",
        )

    report = UserReport(
        reporter_id=reporter.id,
        reported_user_id=target.id,
        reason=clean_reason,
        details=clean_details,
        source_type=src,
        trip_id=trip_id,
        chat_id=chat_id,
        status="new",
        created_at=utcnow_naive(),
    )
    db.add(report)
    db.flush()

    mod_res = evaluate_user_moderation(db, target, request=request)
    db.commit()
    db.refresh(report)

    print(
        f"[SAFETY REPORT] #{report.id}: source={src} user {reporter.id} reported user "
        f"{target.id} ({clean_reason}) | status={mod_res['status']}"
    )
    return {
        "status": "reported",
        "id": report.id,
        "report_status": report.status,
    }
