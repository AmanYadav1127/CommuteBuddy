"""Public college directory, common pickup areas, and admin college management."""

import json
from collections import Counter
import time
from typing import Optional
import urllib.parse
import urllib.request

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from auth import get_current_user, require_admin
from database import get_db
from models import AuditLog, CarpoolRequest, College, CommuteLog, DistanceCache, Trip, User, UserStatus
from schemas import AdminCollegeUpdate, AdminMergePayload, AdminUserOut, AuditLogOut, CollegeOut, UserOut
from security import client_ip, rate_limiter, utcnow_naive, write_audit_log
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


_COLLEGE_SEARCH_CACHE: dict[str, tuple[float, list[dict]]] = {}


class LiveCollegeOut(BaseModel):
    id: Optional[int] = None
    name: str
    short_name: str
    area: Optional[str] = None
    city: str = "Bengaluru"
    lat: float
    lng: float
    source: str = "local"


class EnsureCollegePayload(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    short_name: Optional[str] = Field(default=None, max_length=24)
    area: Optional[str] = Field(default=None, max_length=80)
    city: str = Field(default="Bengaluru", max_length=64)
    lat: float = Field(ge=12.4, le=13.7)
    lng: float = Field(ge=77.1, le=78.1)


def _search_osm_colleges(query: str) -> list[dict]:
    try:
        encoded = urllib.parse.quote(f"{query} college Bengaluru, Karnataka, India")
        url = (
            f"https://nominatim.openstreetmap.org/search?q={encoded}"
            "&format=jsonv2&addressdetails=1&limit=10&countrycodes=in"
            "&viewbox=77.25,13.45,77.90,12.65&bounded=1"
        )
        req = urllib.request.Request(
            url,
            headers={
                "User-Agent": "CommuteBuddy/1.0 (Bengaluru Student Commute App)",
                "Accept": "application/json",
            },
        )
        with urllib.request.urlopen(req, timeout=4.0) as resp:
            rows = json.loads(resp.read().decode("utf-8", errors="ignore"))
        if not isinstance(rows, list):
            return []
        out: list[dict] = []
        seen: set[str] = set()
        for r in rows:
            name = (r.get("name") or (r.get("display_name") or "").split(",")[0]).strip()
            lat = float(r.get("lat", 0))
            lng = float(r.get("lon", 0))
            if not name or not lat or not lng or name.lower() in seen:
                continue
            seen.add(name.lower())
            addr = r.get("address") or {}
            area = addr.get("suburb") or addr.get("city_district") or addr.get("city") or "Bengaluru"
            words = [w for w in name.replace("(", " ").replace(")", " ").split() if w and w[0].isalpha()]
            short = "".join(w[0].upper() for w in words[:5]) if len(words) >= 2 else name[:12]
            out.append(
                {
                    "id": None,
                    "name": name[:120],
                    "short_name": short[:24],
                    "area": str(area)[:80],
                    "city": "Bengaluru",
                    "lat": round(lat, 6),
                    "lng": round(lng, 6),
                    "source": "osm",
                }
            )
        return out
    except Exception:
        return []


@router.get("/api/colleges/search", response_model=list[LiveCollegeOut])
def search_colleges(
    q: str = Query(..., min_length=1, max_length=100),
    db: Session = Depends(get_db),
):
    """Search local colleges DB + live OSM Nominatim for any Bengaluru college."""
    needle = q.strip().lower()
    cols = db.query(College).filter(College.is_active == True).order_by(College.name.asc()).all()
    local: list[dict] = []
    seen: set[str] = set()
    for c in cols:
        hay = " ".join([c.name, c.short_name, c.area or "", c.email_domains or ""]).lower()
        if needle in hay:
            seen.add(c.name.lower())
            local.append(
                {
                    "id": c.id,
                    "name": c.name,
                    "short_name": c.short_name,
                    "area": c.area,
                    "city": c.city,
                    "lat": float(c.lat),
                    "lng": float(c.lng),
                    "source": "local",
                }
            )

    if len(needle) >= 2 and len(local) < 6:
        now = time.time()
        cached = _COLLEGE_SEARCH_CACHE.get(needle)
        if cached and (now - cached[0]) < 3600:
            live = cached[1]
        else:
            live = _search_osm_colleges(q.strip())
            _COLLEGE_SEARCH_CACHE[needle] = (now, live)
        for item in live:
            if item["name"].lower() not in seen:
                seen.add(item["name"].lower())
                local.append(item)

    return [LiveCollegeOut(**m) for m in local[:20]]


@router.post("/api/colleges/ensure", response_model=CollegeOut)
def ensure_college(
    payload: EnsureCollegePayload,
    request: Request,
    db: Session = Depends(get_db),
):
    """Save a live-selected OSM college into `colleges` so it can be selected immediately."""
    rate_limiter.check("ensure_college_ip", client_ip(request), limit=20, window_seconds=900)
    clean = payload.name.replace("\x00", "").strip()
    if len(clean) < 2:
        raise HTTPException(status_code=400, detail="College name is too short")
    existing = db.query(College).filter(College.name.ilike(clean)).first()
    if existing:
        return college_to_out(existing, student_count=0, common_areas=[])
    short = (payload.short_name or clean[:12]).strip()[:24]
    col = College(
        name=clean,
        short_name=short,
        city=payload.city,
        area=payload.area or "Bengaluru",
        lat=payload.lat,
        lng=payload.lng,
        email_domains="[]",
        is_active=True,
        source="OpenStreetMap Nominatim",
    )
    db.add(col)
    db.commit()
    db.refresh(col)
    return college_to_out(col, student_count=0, common_areas=[])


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
    college_id: Optional[int] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(AuditLog)
    if college_id is not None:
        user_ids = [
            uid for (uid,) in db.query(User.id).filter(User.college_id == college_id).all()
        ]
        if not user_ids:
            return []
        query = query.filter(AuditLog.user_id.in_(user_ids))
    rows = (
        query.order_by(AuditLog.created_at.desc(), AuditLog.id.desc())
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


def _admin_user_out(
    u: User,
    college_short_map: dict[int, str],
    status_row: Optional[UserStatus] = None,
) -> AdminUserOut:
    now = utcnow_naive()
    is_locked = bool(u.locked_until and u.locked_until > now)
    return AdminUserOut(
        id=u.id,
        name=u.name,
        email=u.email,
        usn=u.usn,
        college_id=u.college_id,
        college=u.college,
        college_short_name=college_short_map.get(u.college_id) if u.college_id else None,
        branch=u.branch,
        semester=u.semester,
        home_area=u.home_area,
        role=u.role or "user",
        is_admin=bool(u.is_admin),
        verified=bool(u.verified),
        is_demo=bool(u.is_demo),
        failed_login_attempts=int(u.failed_login_attempts or 0),
        is_locked=is_locked,
        account_status=status_row.status if status_row else "active",
        ban_type=status_row.ban_type if status_row else None,
        created_at=u.created_at,
    )


@router.get("/api/admin/users", response_model=list[AdminUserOut])
def admin_list_users(
    q: Optional[str] = Query(default=None),
    college_id: Optional[int] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """List students and users for single-admin management (optionally scoped by college_id)."""
    cols = db.query(College).all()
    short_map = {c.id: c.short_name for c in cols}
    status_map = {s.user_id: s for s in db.query(UserStatus).all()}
    user_query = db.query(User)
    if college_id is not None:
        user_query = user_query.filter(User.college_id == college_id)
    users = user_query.order_by(User.is_admin.desc(), User.id.asc()).all()
    if q:
        needle = q.strip().lower()
        users = [
            u
            for u in users
            if needle in (u.name or "").lower()
            or needle in (u.email or "").lower()
            or needle in (u.usn or "").lower()
            or needle in (u.college or "").lower()
            or needle in (short_map.get(u.college_id, "") or "").lower()
            or needle in (u.home_area or "").lower()
        ]
    return [_admin_user_out(u, short_map, status_map.get(u.id)) for u in users]


@router.post("/api/admin/users/{user_id}/unlock", response_model=AdminUserOut)
def admin_unlock_user(
    user_id: int,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Unlock a locked student/user account and reset failed login attempts."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    target.failed_login_attempts = 0
    target.locked_until = None
    write_audit_log(
        db,
        "admin_unlock_user",
        user_id=admin.id,
        details=f"Unlocked user #{target.id} ({target.email})",
    )
    db.commit()
    db.refresh(target)
    cols = db.query(College).all()
    return _admin_user_out(target, {c.id: c.short_name for c in cols})


@router.post("/api/admin/users/{user_id}/verify", response_model=AdminUserOut)
def admin_toggle_verify_user(
    user_id: int,
    verified: Optional[bool] = Query(default=None),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Verify or unverify a student account."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    target.verified = (not target.verified) if verified is None else bool(verified)
    write_audit_log(
        db,
        "admin_verify_user",
        user_id=admin.id,
        details=f"Set user #{target.id} verified={target.verified}",
    )
    db.commit()
    db.refresh(target)
    cols = db.query(College).all()
    return _admin_user_out(target, {c.id: c.short_name for c in cols})


@router.delete("/api/admin/users/{user_id}")
def admin_delete_user(
    user_id: int,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Remove a student/user account (cannot delete the single primary admin)."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if target.id == admin.id or target.is_admin:
        raise HTTPException(status_code=403, detail="Cannot delete the primary admin account")

    db.query(CarpoolRequest).filter(
        (CarpoolRequest.from_user_id == target.id) | (CarpoolRequest.to_user_id == target.id)
    ).delete(synchronize_session=False)
    db.query(Trip).filter(Trip.user_id == target.id).delete(synchronize_session=False)
    db.query(CommuteLog).filter(CommuteLog.user_id == target.id).delete(synchronize_session=False)
    email = target.email
    db.delete(target)
    write_audit_log(
        db,
        "admin_delete_user",
        user_id=admin.id,
        details=f"Deleted user #{user_id} ({email})",
    )
    db.commit()
    return {"deleted": True, "id": user_id}


@router.post("/api/admin/users/{user_id}/role", response_model=UserOut)
def admin_set_user_role(
    user_id: int,
    role: str = Query(..., pattern="^(user|admin)$"),
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    """Single-admin policy: only one primary admin controls all students and users."""
    target = db.get(User, user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="User not found")
    if role == "admin" and target.id != admin.id:
        raise HTTPException(
            status_code=403,
            detail="Single-admin policy: only one admin account is permitted.",
        )
    if target.id == admin.id and role != "admin":
        raise HTTPException(
            status_code=403,
            detail="Cannot demote the primary admin account.",
        )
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
