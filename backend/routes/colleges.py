"""Public college directory, common pickup areas, and admin college management."""

import json
from collections import Counter
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from auth import get_current_user, require_admin
from database import get_db
from models import AuditLog, CarpoolRequest, College, CommuteLog, DistanceCache, Trip, User
from schemas import AdminCollegeUpdate, AdminMergePayload, AuditLogOut, CollegeOut, UserOut
from security import write_audit_log
from serializers import college_to_out, user_to_out

router = APIRouter(tags=["colleges"])


def _common_areas_for(db: Session, college_id: int, limit: int = 5) -> list[str]:
    rows = (
        db.query(User.home_area)
        .filter(User.college_id == college_id)
        .all()
    )
    if not rows:
        return []
    counts = Counter(r[0] for r in rows if r[0])
    return [area for area, _ in counts.most_common(limit)]


@router.get("/api/colleges", response_model=list[CollegeOut])
def list_colleges(
    q: Optional[str] = Query(default=None),
    include_inactive: bool = False,
    db: Session = Depends(get_db),
):
    query = db.query(College)
    if not include_inactive:
        query = query.filter(College.is_active == True)
    if q:
        like = f"%{q.strip()}%"
        query = query.filter(
            (College.name.ilike(like))
            | (College.short_name.ilike(like))
            | (College.area.ilike(like))
        )
    colleges = query.order_by(College.id.asc()).all()

    out = []
    for col in colleges:
        count = db.query(User).filter(User.college_id == col.id).count()
        common = _common_areas_for(db, col.id)
        out.append(college_to_out(col, student_count=count, common_areas=common))
    return out


@router.get("/api/colleges/{college_id}/common-areas")
def college_common_areas(college_id: int, db: Session = Depends(get_db)):
    col = db.get(College, college_id)
    if col is None:
        raise HTTPException(status_code=404, detail="College not found")
    return {
        "college_id": col.id,
        "college": col.name,
        "common_areas": _common_areas_for(db, col.id, limit=8),
    }


# ---------------------------------------------------------------------------
# Admin college management & switcher
# ---------------------------------------------------------------------------
@router.get("/api/admin/colleges", response_model=list[CollegeOut])
def admin_list_colleges(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    colleges = db.query(College).order_by(College.is_active.asc(), College.id.asc()).all()
    out = []
    for col in colleges:
        count = db.query(User).filter(User.college_id == col.id).count()
        out.append(
            college_to_out(
                col, student_count=count, common_areas=_common_areas_for(db, col.id)
            )
        )
    return out


@router.post("/api/admin/colleges/{college_id}/approve", response_model=CollegeOut)
def admin_approve_college(
    college_id: int,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    col = db.get(College, college_id)
    if col is None:
        raise HTTPException(status_code=404, detail="College not found")
    col.is_active = True
    if col.source == "user submitted - pending admin approval":
        col.source = "admin approved - verify"
    write_audit_log(
        db,
        "college_approve",
        user_id=_admin.id,
        details=f"Approved college {col.short_name} (#{col.id})",
    )
    db.commit()
    db.refresh(col)
    count = db.query(User).filter(User.college_id == col.id).count()
    return college_to_out(col, student_count=count)


@router.put("/api/admin/colleges/{college_id}", response_model=CollegeOut)
def admin_edit_college(
    college_id: int,
    payload: AdminCollegeUpdate,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    col = db.get(College, college_id)
    if col is None:
        raise HTTPException(status_code=404, detail="College not found")

    data = payload.model_dump(exclude_unset=True)
    for k, v in data.items():
        if k == "email_domains" and v is not None:
            col.email_domains = json.dumps([d.strip().lower() for d in v if d.strip()])
        elif v is not None:
            setattr(col, k, v)

    # Sync denormalized `User.college` name if college name changed
    if "name" in data and data["name"]:
        db.query(User).filter(User.college_id == col.id).update(
            {"college": col.name}, synchronize_session=False
        )

    db.commit()
    db.refresh(col)
    count = db.query(User).filter(User.college_id == col.id).count()
    return college_to_out(col, student_count=count)


@router.post("/api/admin/colleges/{college_id}/merge", response_model=CollegeOut)
def admin_merge_college(
    college_id: int,
    payload: AdminMergePayload,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    if college_id == payload.target_college_id:
        raise HTTPException(status_code=400, detail="Cannot merge a college into itself")
    source_col = db.get(College, college_id)
    target_col = db.get(College, payload.target_college_id)
    if source_col is None or target_col is None:
        raise HTTPException(status_code=404, detail="College not found")

    db.query(User).filter(User.college_id == source_col.id).update(
        {"college_id": target_col.id, "college": target_col.name},
        synchronize_session=False,
    )
    db.query(Trip).filter(Trip.college_id == source_col.id).update(
        {"college_id": target_col.id}, synchronize_session=False
    )
    db.query(CarpoolRequest).filter(CarpoolRequest.college_id == source_col.id).update(
        {"college_id": target_col.id}, synchronize_session=False
    )
    db.query(CommuteLog).filter(CommuteLog.college_id == source_col.id).update(
        {"college_id": target_col.id}, synchronize_session=False
    )
    db.query(DistanceCache).filter(DistanceCache.college_id == source_col.id).update(
        {"college_id": target_col.id}, synchronize_session=False
    )

    db.delete(source_col)
    db.commit()
    db.refresh(target_col)
    count = db.query(User).filter(User.college_id == target_col.id).count()
    return college_to_out(target_col, student_count=count)


@router.post("/api/admin/switch-college/{college_id}", response_model=UserOut)
def admin_switch_college(
    college_id: int,
    current_user: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Allow admins to switch their active campus context for inspecting any college."""
    col = db.get(College, college_id)
    if col is None:
        raise HTTPException(status_code=404, detail="College not found")
    current_user.college_id = col.id
    current_user.college = col.name
    # Also update admin's active trip drop so map/matching inspect that campus
    trip = (
        db.query(Trip)
        .filter(Trip.user_id == current_user.id, Trip.is_active == True)
        .order_by(Trip.id.desc())
        .first()
    )
    if trip:
        trip.college_id = col.id
        trip.drop_area = col.short_name
        trip.drop_lat = float(col.lat)
        trip.drop_lng = float(col.lng)
    db.commit()
    db.refresh(current_user)
    return user_to_out(current_user, is_self=True)


@router.get("/api/admin/audit-logs", response_model=list[AuditLogOut])
def admin_audit_logs(
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(AuditLog)
        .order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
        .limit(100)
        .all()
    )
    return [
        AuditLogOut(
            id=r.id,
            user_id=r.user_id,
            action=r.action,
            ip=r.ip,
            user_agent=r.user_agent,
            details=r.details,
            created_at=r.created_at,
        )
        for r in rows
    ]


@router.post("/api/admin/users/{user_id}/role", response_model=UserOut)
def admin_set_user_role(
    user_id: int,
    role: str = Query(..., pattern="^(user|admin)$"),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    target.role = role
    target.is_admin = role == "admin"
    write_audit_log(
        db,
        "role_change",
        user_id=admin.id,
        details=f"Set user #{target.id} role={role}",
    )
    db.commit()
    db.refresh(target)
    return user_to_out(target, is_self=(target.id == admin.id))
