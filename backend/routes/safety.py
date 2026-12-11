"""Safety endpoints: block, report, warnings, notices, and admin Reports/moderation APIs."""

from __future__ import annotations

from datetime import datetime, time as time_cls
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from sqlalchemy.orm import Session

from auth import get_current_user, require_admin
from config import get_moderation_config
from database import get_db
from models import (
    AdminAction,
    Chat,
    Trip,
    User,
    UserBlock,
    UserNotice,
    UserReport,
    UserStatus,
    UserWarning,
)
from moderation import (
    active_report_stats,
    apply_ban_side_effects,
    get_or_create_user_status,
    sanitize_text,
    submit_user_report,
)
from routes.chat import sync_chat_state
from schemas import (
    AdminActionHistoryOut,
    AdminActionNotePayload,
    AdminBanPayload,
    AdminReportedUserGroupOut,
    AdminReportRowOut,
    AdminReportsResponse,
    AdminWarnPayload,
    BlockRequest,
    ReportRequest,
    UserNoticeOut,
    UserWarningOut,
)
from security import utcnow_naive, write_audit_log
from utils import display_name

router = APIRouter(tags=["safety"])


@router.get("/api/safety/config")
def safety_config():
    cfg = get_moderation_config()
    return {
        "reasons": cfg.get("reasons", []),
        "max_note_length": int(cfg.get("max_note_length", 500)),
        "warning_threshold": int(cfg.get("warning_threshold_unique_reporters", 5)),
        "auto_ban_threshold": int(cfg.get("auto_ban_threshold_unique_reporters", 15)),
        "report_expiry_days": int(cfg.get("report_expiry_days", 90)),
        "max_reports_per_day": int(cfg.get("max_reports_per_day", 10)),
        "admin_contact": cfg.get("admin_contact", "admin@commutebuddy.in"),
    }


@router.post("/api/safety/block")
def block_user(
    payload: BlockRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot block yourself")
    target = db.get(User, payload.user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Student not found")

    existing = (
        db.query(UserBlock)
        .filter(
            UserBlock.blocker_id == current_user.id,
            UserBlock.blocked_user_id == payload.user_id,
        )
        .first()
    )
    if not existing:
        db.add(
            UserBlock(
                blocker_id=current_user.id,
                blocked_user_id=payload.user_id,
            )
        )
    shared_chats = (
        db.query(Chat)
        .filter(
            ((Chat.publisher_id == current_user.id) & (Chat.rider_id == payload.user_id))
            | ((Chat.publisher_id == payload.user_id) & (Chat.rider_id == current_user.id))
        )
        .all()
    )
    for c in shared_chats:
        sync_chat_state(c, db)
    db.commit()
    return {"status": "blocked", "user_id": payload.user_id}


@router.delete("/api/safety/block/{user_id}")
def unblock_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(UserBlock).filter(
        UserBlock.blocker_id == current_user.id,
        UserBlock.blocked_user_id == user_id,
    ).delete()
    db.commit()
    return {"status": "unblocked", "user_id": user_id}


@router.get("/api/safety/blocked")
def list_blocked(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(UserBlock)
        .filter(UserBlock.blocker_id == current_user.id)
        .order_by(UserBlock.created_at.desc())
        .all()
    )
    items = []
    for row in rows:
        u = db.get(User, row.blocked_user_id)
        if u:
            items.append(
                {
                    "user_id": u.id,
                    "display_name": display_name(u.name),
                    "home_area": u.home_area,
                    "created_at": row.created_at,
                }
            )
    return {"blocked": items}


@router.post("/api/safety/report", status_code=201)
def report_user(
    payload: ReportRequest,
    request: Request,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return submit_user_report(
        db=db,
        reporter=current_user,
        target_id=payload.user_id,
        reason=payload.reason,
        details=payload.details,
        source_type=payload.source_type,
        trip_id=payload.trip_id,
        chat_id=payload.chat_id,
        request=request,
    )


@router.get("/api/safety/warnings/active", response_model=list[UserWarningOut])
def get_active_warnings(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Return unacknowledged warnings for the current user and record `seen_at`."""
    rows = (
        db.query(UserWarning)
        .filter(
            UserWarning.user_id == current_user.id,
            UserWarning.acknowledged_at == None,
            UserWarning.reset_by_unban_at == None,
        )
        .order_by(UserWarning.created_at.desc(), UserWarning.id.desc())
        .all()
    )
    now = utcnow_naive()
    dirty = False
    for w in rows:
        if w.seen_at is None:
            w.seen_at = now
            dirty = True
    if dirty:
        db.commit()
    return [
        UserWarningOut(
            id=w.id,
            source=w.source,
            reason=w.reason,
            message=w.message,
            report_count_snapshot=int(w.report_count_snapshot or 0),
            seen_at=w.seen_at,
            acknowledged_at=w.acknowledged_at,
            created_at=w.created_at,
        )
        for w in rows
    ]


@router.post("/api/safety/warnings/{warning_id}/acknowledge")
def acknowledge_warning(
    warning_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    w = db.get(UserWarning, warning_id)
    if w is None or w.user_id != current_user.id:
        raise HTTPException(status_code=404, detail="Warning not found")
    now = utcnow_naive()
    if w.seen_at is None:
        w.seen_at = now
    if w.acknowledged_at is None:
        w.acknowledged_at = now
    db.commit()
    return {"status": "acknowledged", "id": warning_id}


@router.get("/api/safety/notices", response_model=list[UserNoticeOut])
def list_user_notices(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(UserNotice)
        .filter(UserNotice.user_id == current_user.id)
        .order_by(UserNotice.created_at.desc(), UserNotice.id.desc())
        .limit(20)
        .all()
    )
    return [
        UserNoticeOut(
            id=n.id,
            kind=n.kind,
            title=n.title,
            message=n.message,
            is_read=bool(n.is_read),
            created_at=n.created_at,
        )
        for n in rows
    ]


@router.post("/api/safety/notices/read")
def mark_notices_read(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    updated = (
        db.query(UserNotice)
        .filter(UserNotice.user_id == current_user.id, UserNotice.is_read == False)
        .update({"is_read": True}, synchronize_session=False)
    )
    db.commit()
    return {"status": "ok", "marked_read": int(updated)}


# ---------------------------------------------------------------------------
# Admin Reports & Moderation Controls (strictly require_admin)
# ---------------------------------------------------------------------------
def _source_label_for(
    report: UserReport,
    trips_map: dict[int, Trip],
    chats_map: dict[int, Chat],
) -> str:
    if report.trip_id and report.trip_id in trips_map:
        t = trips_map[report.trip_id]
        return f"Ride #{t.id} ({t.pickup_area} -> {t.drop_area})"
    if report.trip_id:
        return f"Ride #{report.trip_id}"
    if report.chat_id and report.chat_id in chats_map:
        c = chats_map[report.chat_id]
        return f"Chat #{c.id}"
    if report.chat_id:
        return f"Chat #{report.chat_id}"
    return "Profile"


@router.get("/api/admin/reports", response_model=AdminReportsResponse)
def admin_list_reports(
    status: Optional[str] = Query(default=None),
    reason: Optional[str] = Query(default=None),
    date_from: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    date_to: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    q: Optional[str] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    cfg = get_moderation_config()
    warn_thr = int(cfg.get("warning_threshold_unique_reporters", 5))
    ban_thr = int(cfg.get("auto_ban_threshold_unique_reporters", 15))
    expiry_days = int(cfg.get("report_expiry_days", 90))

    users = {u.id: u for u in db.query(User).all()}
    statuses = {s.user_id: s for s in db.query(UserStatus).all()}
    trips_map = {t.id: t for t in db.query(Trip).all()}
    chats_map = {c.id: c for c in db.query(Chat).all()}

    report_q = db.query(UserReport)
    if status and status != "all":
        report_q = report_q.filter(UserReport.status == status.strip().lower())
    if reason and reason != "all":
        report_q = report_q.filter(UserReport.reason == reason.strip().lower())
    if date_from:
        dt_from = datetime.combine(datetime.strptime(date_from, "%Y-%m-%d").date(), time_cls.min)
        report_q = report_q.filter(UserReport.created_at >= dt_from)
    if date_to:
        dt_to = datetime.combine(datetime.strptime(date_to, "%Y-%m-%d").date(), time_cls.max)
        report_q = report_q.filter(UserReport.created_at <= dt_to)

    rows = report_q.order_by(UserReport.created_at.desc(), UserReport.id.desc()).all()

    needle = (q or "").strip().lower()
    if needle:
        filtered = []
        for r in rows:
            ru = users.get(r.reported_user_id)
            rp = users.get(r.reporter_id)
            hay = " ".join(
                [
                    ru.name if ru else "",
                    ru.email if ru else "",
                    ru.usn or "" if ru else "",
                    rp.name if rp else "",
                    rp.email if rp else "",
                    r.reason or "",
                    r.details or "",
                ]
            ).lower()
            if needle in hay:
                filtered.append(r)
        rows = filtered

    by_reported: dict[int, list[UserReport]] = {}
    for r in rows:
        by_reported.setdefault(r.reported_user_id, []).append(r)

    if not status and not reason and not date_from and not date_to:
        for uid, st in statuses.items():
            if st.status in ("banned", "suspended") and st.needs_admin_review and uid not in by_reported:
                ru = users.get(uid)
                if not needle or (
                    ru and (needle in ru.name.lower() or needle in ru.email.lower())
                ):
                    by_reported[uid] = []

    all_actions = (
        db.query(AdminAction)
        .order_by(AdminAction.created_at.desc(), AdminAction.id.desc())
        .all()
    )
    actions_by_target: dict[int, list[AdminAction]] = {}
    for act in all_actions:
        actions_by_target.setdefault(act.target_user_id, []).append(act)

    groups: list[AdminReportedUserGroupOut] = []
    for uid, r_list in by_reported.items():
        ru = users.get(uid)
        if ru is None:
            continue
        st = statuses.get(uid)
        stats = active_report_stats(db, uid)
        row_outs = []
        for r in r_list:
            rp = users.get(r.reporter_id)
            row_outs.append(
                AdminReportRowOut(
                    id=r.id,
                    reported_user_id=uid,
                    reported_user_name=ru.name,
                    reported_user_email=ru.email,
                    reporter_id=r.reporter_id,
                    reporter_name=rp.name if rp else f"User #{r.reporter_id}",
                    reporter_email=rp.email if rp else "",
                    reason=r.reason,
                    details=r.details,
                    source_type=r.source_type or "profile",
                    trip_id=r.trip_id,
                    chat_id=r.chat_id,
                    source_label=_source_label_for(r, trips_map, chats_map),
                    status=r.status or "new",
                    admin_note=r.admin_note,
                    reviewed_at=r.reviewed_at,
                    reset_by_unban_at=r.reset_by_unban_at,
                    created_at=r.created_at,
                )
            )

        act_outs = []
        for act in actions_by_target.get(uid, [])[:8]:
            adm = users.get(act.admin_id) if act.admin_id else None
            act_outs.append(
                AdminActionHistoryOut(
                    id=act.id,
                    admin_id=act.admin_id,
                    admin_name=adm.name if adm else "System Auto-Moderation",
                    target_user_id=act.target_user_id,
                    report_id=act.report_id,
                    action=act.action,
                    note=act.note,
                    created_at=act.created_at,
                )
            )

        is_auto_banned = bool(st and st.status == "banned" and st.ban_type == "auto")
        needs_review = bool(st and st.needs_admin_review and st.status in ("banned", "suspended"))
        latest_dt = (
            max(r.created_at for r in r_list)
            if r_list
            else (st.banned_at if st and st.banned_at else utcnow_naive())
        )
        new_cnt = sum(1 for r in r_list if (r.status or "new") == "new")

        groups.append(
            AdminReportedUserGroupOut(
                reported_user_id=uid,
                reported_user_name=ru.name,
                reported_user_email=ru.email,
                reported_user_college=ru.college,
                account_status=st.status if st else "active",
                ban_type=st.ban_type if st else None,
                ban_reason_category=st.ban_reason_category if st else None,
                ban_note=st.ban_note if st else None,
                needs_admin_review=needs_review,
                auto_banned=is_auto_banned,
                banned_at=st.banned_at if st else None,
                total_reports=stats["total_reports"],
                unique_reporters=stats["total_unique_reporters"],
                active_reports=stats["active_reports"],
                active_unique_reporters=stats["active_unique_reporters"],
                new_reports_count=new_cnt,
                latest_report_at=latest_dt,
                reports=row_outs,
                recent_actions=act_outs,
            )
        )

    groups.sort(
        key=lambda g: (
            0 if (g.auto_banned and g.needs_admin_review) else 1,
            0 if g.new_reports_count > 0 else 1,
            -g.active_unique_reporters,
            -g.latest_report_at.timestamp(),
        )
    )

    total_new = db.query(UserReport).filter(UserReport.status == "new").count()
    auto_review_count = (
        db.query(UserStatus)
        .filter(
            UserStatus.status.in_(("banned", "suspended")),
            UserStatus.needs_admin_review == True,
        )
        .count()
    )

    return AdminReportsResponse(
        warning_threshold=warn_thr,
        auto_ban_threshold=ban_thr,
        report_expiry_days=expiry_days,
        new_reports_count=total_new,
        auto_banned_review_count=auto_review_count,
        total_matching_reports=len(rows),
        groups=groups,
    )


def _require_note(note: str) -> str:
    clean = sanitize_text(note, max_len=500)
    if not clean or len(clean) < 2:
        raise HTTPException(status_code=400, detail="Please enter a short admin note.")
    return clean


@router.post("/api/admin/reports/{report_id}/review")
def admin_mark_report_reviewed(
    report_id: int,
    payload: AdminActionNotePayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    note = _require_note(payload.note)
    report = db.get(UserReport, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    now = utcnow_naive()
    report.status = "reviewed"
    report.reviewed_by_admin_id = admin.id
    report.reviewed_at = now
    report.admin_note = note
    db.add(
        AdminAction(
            admin_id=admin.id,
            target_user_id=report.reported_user_id,
            report_id=report.id,
            action="mark_reviewed",
            note=note,
            created_at=now,
        )
    )
    write_audit_log(
        db,
        "report_reviewed",
        user_id=admin.id,
        request=request,
        details=f"Admin {admin.name} marked report #{report.id} reviewed: {note}",
    )
    db.commit()
    return {"status": "reviewed", "id": report.id}


@router.post("/api/admin/reports/{report_id}/dismiss")
def admin_dismiss_report(
    report_id: int,
    payload: AdminActionNotePayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    note = _require_note(payload.note)
    report = db.get(UserReport, report_id)
    if report is None:
        raise HTTPException(status_code=404, detail="Report not found")
    now = utcnow_naive()
    report.status = "dismissed"
    report.reviewed_by_admin_id = admin.id
    report.reviewed_at = now
    report.admin_note = note
    db.flush()

    stats = active_report_stats(db, report.reported_user_id)
    db.add(
        AdminAction(
            admin_id=admin.id,
            target_user_id=report.reported_user_id,
            report_id=report.id,
            action="dismiss_report",
            note=note,
            created_at=now,
        )
    )
    write_audit_log(
        db,
        "report_dismissed",
        user_id=admin.id,
        request=request,
        details=f"Admin {admin.name} dismissed report #{report.id}: {note}",
    )
    db.commit()
    return {
        "status": "dismissed",
        "id": report.id,
        "active_unique_reporters": stats["active_unique_reporters"],
    }


@router.post("/api/admin/users/{user_id}/warn")
def admin_warn_user(
    user_id: int,
    payload: AdminWarnPayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    note = _require_note(payload.note)
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if target.is_admin or target.id == admin.id:
        raise HTTPException(status_code=403, detail="Cannot warn an admin account")

    now = utcnow_naive()
    stats = active_report_stats(db, target.id)
    st = get_or_create_user_status(db, target.id)
    if st.status == "active":
        st.status = "warned"
        st.updated_at = now

    reason_text = sanitize_text(payload.reason, max_len=64) or "admin warning"
    db.add(
        UserWarning(
            user_id=target.id,
            source="admin",
            reason=reason_text,
            message=note,
            issued_by_admin_id=admin.id,
            report_count_snapshot=stats["active_unique_reporters"],
            created_at=now,
        )
    )
    if payload.report_id is not None:
        rep = db.get(UserReport, payload.report_id)
        if rep and rep.reported_user_id == target.id:
            rep.status = "action_taken"
            rep.reviewed_by_admin_id = admin.id
            rep.reviewed_at = now
            rep.admin_note = note

    db.add(
        AdminAction(
            admin_id=admin.id,
            target_user_id=target.id,
            report_id=payload.report_id,
            action="warn_user",
            note=note,
            created_at=now,
        )
    )
    write_audit_log(
        db,
        "admin_warn_user",
        user_id=admin.id,
        request=request,
        details=f"Admin {admin.name} warned user #{target.id} ({target.email}): {note}",
    )
    db.commit()
    return {"status": "warned", "user_id": target.id}


def _apply_admin_restriction(
    db: Session,
    admin: User,
    target_id: int,
    status_kind: str,
    payload: AdminBanPayload,
    request: Request,
) -> dict:
    note = _require_note(payload.note)
    reason_cat = sanitize_text(payload.reason_category, max_len=64) or "policy violation"
    target = db.get(User, target_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if target.is_admin or target.id == admin.id:
        raise HTTPException(status_code=403, detail="Cannot restrict an admin account")

    now = utcnow_naive()
    st = get_or_create_user_status(db, target.id)
    st.status = status_kind
    st.ban_type = "manual"
    st.ban_reason_category = reason_cat
    st.ban_note = note
    st.banned_at = now
    st.banned_by_admin_id = admin.id
    st.needs_admin_review = False
    st.confirmed_at = now
    st.unbanned_at = None
    st.updated_at = now

    apply_ban_side_effects(
        db=db,
        target=target,
        status_kind=status_kind,
        reason_category=reason_cat,
        note=note,
        admin=admin,
        ban_type="manual",
    )

    if payload.report_id is not None:
        rep = db.get(UserReport, payload.report_id)
        if rep and rep.reported_user_id == target.id:
            rep.status = "action_taken"
            rep.reviewed_by_admin_id = admin.id
            rep.reviewed_at = now
            rep.admin_note = note
    else:
        (
            db.query(UserReport)
            .filter(
                UserReport.reported_user_id == target.id,
                UserReport.status.in_(("new", "reviewed")),
                UserReport.reset_by_unban_at == None,
            )
            .update(
                {
                    "status": "action_taken",
                    "reviewed_by_admin_id": admin.id,
                    "reviewed_at": now,
                    "admin_note": note,
                },
                synchronize_session=False,
            )
        )

    action_name = "suspend_user" if status_kind == "suspended" else "ban_user"
    db.add(
        AdminAction(
            admin_id=admin.id,
            target_user_id=target.id,
            report_id=payload.report_id,
            action=action_name,
            note=f"[{reason_cat}] {note}",
            created_at=now,
        )
    )
    write_audit_log(
        db,
        action_name,
        user_id=admin.id,
        request=request,
        details=f"Admin {admin.name} {status_kind} user #{target.id} ({target.email}) [{reason_cat}]: {note}",
    )
    db.commit()
    return {"status": status_kind, "user_id": target.id, "reason_category": reason_cat}


@router.post("/api/admin/users/{user_id}/suspend")
def admin_suspend_user(
    user_id: int,
    payload: AdminBanPayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return _apply_admin_restriction(db, admin, user_id, "suspended", payload, request)


@router.post("/api/admin/users/{user_id}/ban")
def admin_ban_user(
    user_id: int,
    payload: AdminBanPayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    return _apply_admin_restriction(db, admin, user_id, "banned", payload, request)


@router.post("/api/admin/users/{user_id}/confirm-ban")
def admin_confirm_auto_ban(
    user_id: int,
    payload: AdminActionNotePayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    note = _require_note(payload.note)
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    st = get_or_create_user_status(db, target.id)
    if st.status not in ("banned", "suspended"):
        raise HTTPException(status_code=400, detail="User is not currently banned or suspended")

    now = utcnow_naive()
    st.needs_admin_review = False
    st.confirmed_at = now
    st.banned_by_admin_id = admin.id
    st.ban_note = note
    st.updated_at = now

    (
        db.query(UserReport)
        .filter(
            UserReport.reported_user_id == target.id,
            UserReport.status.in_(("new", "reviewed")),
            UserReport.reset_by_unban_at == None,
        )
        .update(
            {
                "status": "action_taken",
                "reviewed_by_admin_id": admin.id,
                "reviewed_at": now,
                "admin_note": note,
            },
            synchronize_session=False,
        )
    )
    db.add(
        AdminAction(
            admin_id=admin.id,
            target_user_id=target.id,
            report_id=None,
            action="confirm_ban",
            note=note,
            created_at=now,
        )
    )
    write_audit_log(
        db,
        "confirm_ban",
        user_id=admin.id,
        request=request,
        details=f"Admin {admin.name} confirmed ban for user #{target.id} ({target.email}): {note}",
    )
    db.commit()
    return {"status": st.status, "user_id": target.id, "confirmed": True}


@router.post("/api/admin/users/{user_id}/unban")
def admin_reverse_ban(
    user_id: int,
    payload: AdminActionNotePayload,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Reverse a ban/suspension and reset the count for prior active reports."""
    note = _require_note(payload.note)
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    st = get_or_create_user_status(db, target.id)

    now = utcnow_naive()
    st.status = "active"
    st.ban_type = None
    st.ban_reason_category = None
    st.ban_note = None
    st.needs_admin_review = False
    st.unbanned_at = now
    st.unbanned_by_admin_id = admin.id
    st.updated_at = now

    (
        db.query(UserReport)
        .filter(
            UserReport.reported_user_id == target.id,
            UserReport.reset_by_unban_at == None,
        )
        .update({"reset_by_unban_at": now}, synchronize_session=False)
    )
    (
        db.query(UserWarning)
        .filter(
            UserWarning.user_id == target.id,
            UserWarning.reset_by_unban_at == None,
        )
        .update({"reset_by_unban_at": now, "acknowledged_at": now}, synchronize_session=False)
    )
    db.add(
        UserNotice(
            user_id=target.id,
            kind="account_restored",
            title="Account restored",
            message="Your account suspension/ban has been reversed by an administrator.",
            is_read=False,
            created_at=now,
        )
    )
    db.add(
        AdminAction(
            admin_id=admin.id,
            target_user_id=target.id,
            report_id=None,
            action="reverse_ban",
            note=note,
            created_at=now,
        )
    )
    write_audit_log(
        db,
        "reverse_ban",
        user_id=admin.id,
        request=request,
        details=f"Admin {admin.name} reversed ban for user #{target.id} ({target.email}): {note}",
    )
    db.commit()
    return {"status": "active", "user_id": target.id, "ban_reversed": True}
