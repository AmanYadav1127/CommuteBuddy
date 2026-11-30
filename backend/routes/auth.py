"""Authentication, multi-college email/USN parsing, OTP verification, and profile endpoints."""

import json
import secrets
from datetime import datetime, timedelta

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from auth import create_access_token, get_current_user, hash_password, verify_password
from config import DEMO_MODE_OTP_BANNER
from database import get_db
from models import Area, College, OtpCode, Trip, User
from schemas import (
    LoginRequest,
    OtpRequest,
    OtpResponse,
    SignupRequest,
    TokenResponse,
    UserOut,
    UserUpdate,
)
from serializers import user_to_out
from utils import parse_email_and_usn

router = APIRouter(prefix="/api/auth", tags=["auth"])


def _token_response(user: User) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(user.id),
        user=user_to_out(user, is_self=True),
    )


def _default_college(db: Session) -> College:
    col = (
        db.query(College)
        .filter(College.short_name == "MVIT")
        .first()
    )
    if col:
        return col
    col = db.query(College).filter(College.is_active == True).order_by(College.id.asc()).first()
    if col is None:
        raise HTTPException(status_code=500, detail="No colleges configured in database")
    return col


@router.get("/parse-email")
def parse_email(email: str = Query(..., min_length=3), db: Session = Depends(get_db)):
    """Inspect email domain against active colleges & parse USN (case-insensitive)."""
    return parse_email_and_usn(email, db=db)


@router.post("/request-otp", response_model=OtpResponse)
def request_otp(payload: OtpRequest, db: Session = Depends(get_db)):
    """Generate a 6-digit email OTP (printed to backend console; dev banner in demo)."""
    email = payload.email.strip().lower()
    code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = datetime.utcnow() + timedelta(minutes=10)

    db.query(OtpCode).filter(OtpCode.email == email, OtpCode.used == False).update(
        {"used": True}
    )
    db.add(OtpCode(email=email, code=code, expires_at=expires_at, used=False))
    db.commit()

    print(f"[DEV OTP] Email: {email} -> OTP code: {code} (expires in 10 min)")
    parsed = parse_email_and_usn(email, db=db)

    return OtpResponse(
        email=email,
        message="OTP generated. Check backend console (or dev banner in demo mode).",
        expires_in_minutes=10,
        dev_otp=code if DEMO_MODE_OTP_BANNER else None,
        parsed=parsed,
    )


@router.post("/signup", response_model=TokenResponse, status_code=201)
def signup(payload: SignupRequest, db: Session = Depends(get_db)):
    email = payload.email.strip().lower()
    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    otp_row = (
        db.query(OtpCode)
        .filter(OtpCode.email == email, OtpCode.used == False)
        .order_by(OtpCode.created_at.desc())
        .first()
    )
    if (
        otp_row is None
        or otp_row.code != payload.otp_code.strip()
        or otp_row.expires_at < datetime.utcnow()
    ):
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code")

    otp_row.used = True

    parsed = parse_email_and_usn(email, db=db)
    is_college_email = bool(parsed["is_college_email"])

    if is_college_email and parsed.get("college_id"):
        college_obj = db.get(College, parsed["college_id"])
        verified = True
        verification_status = "verified_college"
        branch = (payload.branch or parsed.get("branch") or "CS").strip().upper()
        semester = payload.semester or parsed.get("estimated_semester") or 1
    elif payload.new_college is not None:
        # "Add my college" flow: create inactive college pending admin approval
        nc = payload.new_college
        existing_col = (
            db.query(College)
            .filter(College.name.ilike(nc.name.strip()))
            .first()
        )
        if existing_col:
            college_obj = existing_col
        else:
            short = (nc.short_name or "").strip() or "".join(
                w[0] for w in nc.name.split()[:4] if w[0].isalnum()
            ).upper() or "COL"
            domains = [nc.email_domain.strip().lower()] if nc.email_domain else []
            college_obj = College(
                name=nc.name.strip(),
                short_name=short[:16],
                city=nc.city.strip() or "Bengaluru",
                area=nc.area or nc.city,
                lat=float(nc.lat),
                lng=float(nc.lng),
                email_domains=json.dumps(domains),
                is_active=False,
                source="user submitted - pending admin approval",
                last_verified=None,
            )
            db.add(college_obj)
            db.flush()
        verified = False
        verification_status = (
            "unverified" if college_obj.is_active else "unverified_pending_college"
        )
        branch = (payload.branch or "CS").strip().upper()
        semester = payload.semester or 1
    else:
        college_obj = None
        if payload.college_id is not None:
            college_obj = db.get(College, payload.college_id)
        elif payload.college:
            cname = payload.college.strip().lower()
            college_obj = (
                db.query(College)
                .filter(
                    (College.name.ilike(cname)) | (College.short_name.ilike(cname))
                )
                .first()
            )
        if college_obj is None:
            college_obj = _default_college(db)
        verified = False
        verification_status = "unverified"
        branch = (payload.branch or "CS").strip().upper()
        semester = payload.semester or 1

    home_area_obj = db.query(Area).filter(Area.name == payload.home_area).first()
    if home_area_obj is None:
        raise HTTPException(status_code=400, detail=f"Unknown home area: {payload.home_area}")

    user = User(
        name=payload.name.strip(),
        email=email,
        password_hash=hash_password(payload.password),
        college_id=college_obj.id,
        college=college_obj.name,
        usn=parsed.get("usn"),
        admission_year=parsed.get("admission_year"),
        branch=branch,
        semester=max(1, min(8, int(semester))),
        home_area=home_area_obj.name,
        usual_departure=payload.usual_departure,
        preferred_gender=payload.preferred_gender or "any",
        phone=payload.phone,
        phone_visible=False,
        emergency_contact=payload.emergency_contact,
        verified=verified,
        verification_status=verification_status,
        is_admin=False,
        is_demo=False,
    )
    db.add(user)
    db.commit()
    db.refresh(user)

    # Default trip drops at the user's chosen college coordinates
    default_trip = Trip(
        user_id=user.id,
        college_id=college_obj.id,
        pickup_area=home_area_obj.name,
        pickup_lat=float(home_area_obj.lat),
        pickup_lng=float(home_area_obj.lng),
        drop_area=college_obj.short_name,
        drop_lat=float(college_obj.lat),
        drop_lng=float(college_obj.lng),
        departure_time=user.usual_departure,
        days_of_week="Mon,Tue,Wed,Thu,Fri",
        is_active=True,
    )
    db.add(default_trip)
    db.commit()

    return _token_response(user)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, db: Session = Depends(get_db)):
    user = db.query(User).filter(User.email == payload.email.strip().lower()).first()
    if not user or not verify_password(payload.password, user.password_hash):
        raise HTTPException(status_code=401, detail="Invalid email or password")
    return _token_response(user)


@router.post("/logout")
def logout():
    return {"message": "Logged out"}


# ---------------------------------------------------------------------------
# Profile (kept under /api/me)
# ---------------------------------------------------------------------------
me_router = APIRouter(tags=["profile"])


@me_router.get("/api/me", response_model=UserOut)
def get_me(current_user: User = Depends(get_current_user)):
    return user_to_out(current_user, is_self=True)


@me_router.put("/api/me", response_model=UserOut)
def update_me(
    payload: UserUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    data = payload.model_dump(exclude_unset=True)
    for field, value in data.items():
        if value is not None:
            setattr(current_user, field, value)

    if "home_area" in data or "usual_departure" in data:
        trip = (
            db.query(Trip)
            .filter(Trip.user_id == current_user.id, Trip.is_active == True)
            .order_by(Trip.id.asc())
            .first()
        )
        if trip:
            if "home_area" in data:
                area = db.query(Area).filter(Area.name == current_user.home_area).first()
                if area:
                    trip.pickup_area = area.name
                    trip.pickup_lat = area.lat
                    trip.pickup_lng = area.lng
            if "usual_departure" in data:
                trip.departure_time = current_user.usual_departure

    db.commit()
    db.refresh(current_user)
    return user_to_out(current_user, is_self=True)
