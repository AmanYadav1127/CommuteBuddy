"""
Authentication, multi-college email/USN parsing, hashed OTPs, session rotation,
password management, brute-force lockout, and user profile endpoints.
"""

import hmac
import json
import secrets
from datetime import timedelta
from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.orm import Session

import config
from auth import (
    create_access_token,
    get_current_session,
    get_current_user,
    hash_password,
    needs_password_rehash,
    verify_password,
)
from database import get_db
from hyperverge_service import verify_dl_pending_token, verify_dl_verification_token
from models import Area, College, DriverVerification, OtpCode, Trip, User, UserSession, utcnow_naive
from moderation import banned_login_message, is_user_restricted
from schemas import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    OtpRequest,
    OtpResponse,
    ResetPasswordRequest,
    SessionOut,
    SignupRequest,
    TokenResponse,
    UserOut,
    UserUpdate,
)
from security import (
    CSRF_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    clear_auth_cookies,
    client_ip,
    client_ua,
    generate_token,
    rate_limiter,
    set_auth_cookies,
    sha256_hex,
    utcnow_naive,
    validate_password_policy,
    write_audit_log,
)
from serializers import user_to_out
from utils import parse_email_and_usn

router = APIRouter(prefix="/api/auth", tags=["auth"])

MAX_FAILED_LOGINS = 5
LOCKOUT_MINUTES = 15
OTP_EXPIRY_MINUTES = 10
OTP_MAX_ATTEMPTS = 5


def _issue_session_and_tokens(
    db: Session,
    user: User,
    request: Request,
    response: Response,
    family_id: Optional[str] = None,
) -> TokenResponse:
    now = utcnow_naive()
    raw_refresh = generate_token(32)
    sess = UserSession(
        user_id=user.id,
        family_id=family_id or generate_token(16),
        token_hash=sha256_hex(raw_refresh),
        user_agent=client_ua(request),
        ip=client_ip(request),
        created_at=now,
        last_used_at=now,
        expires_at=now + timedelta(days=config.REFRESH_TOKEN_DAYS),
    )
    db.add(sess)
    db.flush()

    role = getattr(user, "role", None) or ("admin" if user.is_admin else "user")
    access_token = create_access_token(user.id, session_id=sess.id, role=role)
    csrf = set_auth_cookies(response, access_token, raw_refresh)
    return TokenResponse(
        access_token=access_token,
        csrf_token=csrf,
        user=user_to_out(user, is_self=True),
    )


def _default_college(db: Session) -> College:
    col = db.query(College).filter(College.short_name == "MVIT").first()
    if col:
        return col
    col = (
        db.query(College)
        .filter(College.is_active == True)
        .order_by(College.id.asc())
        .first()
    )
    if col is None:
        raise HTTPException(status_code=500, detail="No colleges configured in database")
    return col


def _verify_hashed_otp(
    db: Session,
    email: str,
    code_input: str,
    purpose: str,
) -> OtpCode:
    now = utcnow_naive()
    otp_row = (
        db.query(OtpCode)
        .filter(
            OtpCode.email == email,
            OtpCode.purpose == purpose,
            OtpCode.used == False,
        )
        .order_by(OtpCode.created_at.desc(), OtpCode.id.desc())
        .first()
    )
    if otp_row is None or otp_row.expires_at < now:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code")

    if (otp_row.attempts or 0) >= OTP_MAX_ATTEMPTS:
        otp_row.used = True
        db.commit()
        raise HTTPException(
            status_code=400,
            detail="Maximum OTP attempts reached. Please request a new code.",
        )

    expected_hash = otp_row.code_hash or (
        sha256_hex(otp_row.code) if otp_row.code else ""
    )
    candidate_hash = sha256_hex(code_input.strip())
    if not expected_hash or not hmac.compare_digest(expected_hash, candidate_hash):
        otp_row.attempts = (otp_row.attempts or 0) + 1
        if otp_row.attempts >= OTP_MAX_ATTEMPTS:
            otp_row.used = True
        db.commit()
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code")

    otp_row.used = True
    return otp_row


@router.get("/csrf")
def get_csrf_token(request: Request, response: Response):
    """Issue/return a double-submit CSRF token cookie for mutating browser requests."""
    token = request.cookies.get(CSRF_COOKIE_NAME) or generate_token(24)
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=token,
        httponly=False,
        secure=config.COOKIE_SECURE,
        samesite="lax",
        path="/",
        max_age=config.REFRESH_TOKEN_DAYS * 86400,
    )
    response.headers["X-CSRF-Token"] = token
    return {"csrf_token": token}


@router.get("/parse-email")
def parse_email(email: str = Query(..., min_length=3, max_length=160), db: Session = Depends(get_db)):
    """Inspect email domain against active colleges & parse USN (case-insensitive)."""
    return parse_email_and_usn(email, db=db)


@router.post("/request-otp", response_model=OtpResponse)
def request_otp(
    payload: OtpRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    """Generate a hashed, single-use 6-digit OTP (printed to backend console in dev ONLY)."""
    email = payload.email.strip().lower()
    ip = client_ip(request)
    rate_limiter.check("otp_ip", ip, limit=15, window_seconds=900)
    rate_limiter.check("otp_acct", email, limit=5, window_seconds=900)

    code = f"{secrets.randbelow(900000) + 100000}"
    expires_at = utcnow_naive() + timedelta(minutes=OTP_EXPIRY_MINUTES)

    db.query(OtpCode).filter(
        OtpCode.email == email,
        OtpCode.purpose == "signup",
        OtpCode.used == False,
    ).update({"used": True})

    db.add(
        OtpCode(
            email=email,
            code="",  # never store plaintext OTP
            code_hash=sha256_hex(code),
            purpose="signup",
            attempts=0,
            expires_at=expires_at,
            used=False,
        )
    )
    db.commit()

    # Never expose OTP in HTTP responses; print to backend console in demo/dev mode only.
    if config.DEMO_MODE:
        print(f"[DEV OTP] Email: {email} -> OTP code: {code} (expires in 10 min)")

    parsed = parse_email_and_usn(email, db=db)
    return OtpResponse(
        email=email,
        message="OTP generated. Check the backend terminal console for your verification code.",
        expires_in_minutes=OTP_EXPIRY_MINUTES,
        dev_otp=None,
        parsed=parsed,
    )


@router.post("/signup", response_model=TokenResponse, status_code=201)
def signup(
    payload: SignupRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    rate_limiter.check("signup_ip", client_ip(request), limit=10, window_seconds=900)
    validate_password_policy(payload.password, email=email)

    existing = db.query(User).filter(User.email == email).first()
    if existing:
        raise HTTPException(status_code=400, detail="Email already registered")

    if payload.otp_code:
        _verify_hashed_otp(db, email, payload.otp_code, purpose="signup")

    parsed = parse_email_and_usn(email, db=db)
    is_college_email = bool(parsed["is_college_email"])

    if is_college_email and parsed.get("college_id"):
        college_obj = db.get(College, parsed["college_id"])
        verified = True
        verification_status = "verified_college"
        branch = (payload.branch or parsed.get("branch") or "CS").strip().upper()
        semester = payload.semester or parsed.get("estimated_semester") or 1
    elif payload.new_college is not None:
        nc = payload.new_college
        existing_col = (
            db.query(College)
            .filter(College.name.ilike(nc.name.strip()))
            .first()
        )
        if existing_col:
            college_obj = existing_col
        else:
            short = (
                (nc.short_name or "").strip()
                or "".join(w[0] for w in nc.name.split()[:4] if w[0].isalnum()).upper()
                or "COL"
            )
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
        raise HTTPException(
            status_code=400, detail=f"Unknown home area: {payload.home_area}"
        )

    has_vehicle = bool(payload.has_vehicle)
    dl_verified = False
    dl_verification_status = "none"
    dl_masked = None
    dl_identifier_hash = None
    dl_expiry_date = None
    dl_verified_at = None
    dl_provider_ref = None
    dl_token_jti = None
    dl_pending_verification_id = None

    if has_vehicle:
        dl_verification_status = "unverified"
        if payload.dl_verification_token:
            try:
                token_data = verify_dl_verification_token(payload.dl_verification_token)
                cand_jti = token_data.get("jti")
                dv_row = (
                    db.query(DriverVerification)
                    .filter(DriverVerification.verification_token_jti == cand_jti)
                    .first()
                )
                if dv_row is None or dv_row.user_id is not None:
                    raise HTTPException(
                        status_code=400,
                        detail="Driving licence verification token has already been used or is invalid.",
                    )
                dl_verified = True
                dl_verification_status = "verified"
                dl_masked = token_data.get("dl_masked")
                dl_identifier_hash = token_data.get("dl_hash")
                dl_expiry_date = token_data.get("expiry_date")
                dl_verified_at = utcnow_naive()
                dl_provider_ref = token_data.get("provider_ref")
                dl_token_jti = cand_jti
            except ValueError:
                dl_verified = False
                dl_verification_status = "unverified"
        elif payload.dl_pending_review_token:
            try:
                pending_data = verify_dl_pending_token(payload.dl_pending_review_token)
                cand_vid = pending_data.get("verification_id")
                dv_row = db.get(DriverVerification, int(cand_vid)) if cand_vid else None
                if dv_row is None or dv_row.user_id is not None:
                    raise HTTPException(
                        status_code=400,
                        detail="Driving licence review token has already been used or is invalid.",
                    )
                dl_verified = False
                dl_verification_status = "pending_review"
                dl_masked = pending_data.get("dl_masked")
                dl_identifier_hash = pending_data.get("dl_hash")
                dl_expiry_date = pending_data.get("expiry_date")
                dl_pending_verification_id = cand_vid
            except ValueError:
                dl_verified = False
                dl_verification_status = "unverified"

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
        phone_visible=bool(payload.phone_visible),
        emergency_contact=payload.emergency_contact,
        verified=verified,
        verification_status=verification_status,
        is_admin=False,
        role="user",
        is_demo=False,
        has_vehicle=has_vehicle,
        dl_verified=dl_verified,
        dl_verification_status=dl_verification_status,
        dl_masked=dl_masked,
        dl_identifier_hash=dl_identifier_hash,
        dl_expiry_date=dl_expiry_date,
        dl_verified_at=dl_verified_at,
        dl_provider_ref=dl_provider_ref,
    )
    db.add(user)
    db.flush()
    from models import UserStatus
    db.add(UserStatus(user_id=user.id, status="active", needs_admin_review=False))

    if dl_token_jti:
        dv = (
            db.query(DriverVerification)
            .filter(DriverVerification.verification_token_jti == dl_token_jti)
            .first()
        )
        if dv is not None:
            dv.user_id = user.id
            dv.has_vehicle = True
    elif dl_pending_verification_id:
        dv = db.get(DriverVerification, int(dl_pending_verification_id))
        if dv is not None:
            dv.user_id = user.id
            dv.has_vehicle = True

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
        role="rider",
        seats_available=1,
        is_active=True,
    )
    db.add(default_trip)
    write_audit_log(db, "signup", user_id=user.id, request=request)
    token_res = _issue_session_and_tokens(db, user, request, response)
    db.commit()
    db.refresh(user)
    token_res.user = user_to_out(user, is_self=True)
    return token_res


@router.post("/login", response_model=TokenResponse)
def login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    ip = client_ip(request)
    rate_limiter.check("login_ip", ip, limit=25, window_seconds=900)
    rate_limiter.check("login_acct", email, limit=15, window_seconds=900)

    user = db.query(User).filter(User.email == email).first()
    now = utcnow_naive()

    if user and user.locked_until and user.locked_until > now:
        wait_min = max(
            1, int((user.locked_until - now).total_seconds() // 60) + 1
        )
        write_audit_log(
            db,
            "failed_login",
            user_id=user.id,
            request=request,
            details="Account locked",
        )
        db.commit()
        raise HTTPException(
            status_code=423,
            detail=f"Account temporarily locked due to too many failed attempts. Try again in {wait_min} minute(s).",
        )

    if not user or not verify_password(payload.password, user.password_hash):
        if user:
            attempts = (user.failed_login_attempts or 0) + 1
            user.failed_login_attempts = attempts
            if attempts >= MAX_FAILED_LOGINS:
                user.locked_until = now + timedelta(minutes=LOCKOUT_MINUTES)
                write_audit_log(
                    db,
                    "account_locked",
                    user_id=user.id,
                    request=request,
                    details=f"Locked for {LOCKOUT_MINUTES}m",
                )
                db.commit()
                raise HTTPException(
                    status_code=423,
                    detail=f"Account temporarily locked due to too many failed attempts. Try again in {LOCKOUT_MINUTES} minute(s).",
                )
            write_audit_log(db, "failed_login", user_id=user.id, request=request)
            db.commit()
        else:
            write_audit_log(db, "failed_login", user_id=None, request=request)
            db.commit()
        raise HTTPException(status_code=401, detail="Invalid email or password")

    if user.is_demo and not config.DEMO_MODE:
        raise HTTPException(
            status_code=403,
            detail="Demo accounts are disabled when DEMO_MODE is false.",
        )

    restricted, user_st = is_user_restricted(db, user.id)
    if restricted and user_st is not None:
        msg = banned_login_message(user_st)
        write_audit_log(
            db,
            "banned_login_attempt",
            user_id=user.id,
            request=request,
            details=f"Blocked {user_st.status} login ({user_st.ban_reason_category})",
        )
        db.commit()
        raise HTTPException(status_code=403, detail=msg)

    # Clear failed counter & transparently upgrade legacy PBKDF2 hash to Argon2id
    user.failed_login_attempts = 0
    user.locked_until = None
    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)

    write_audit_log(db, "login", user_id=user.id, request=request)
    token_res = _issue_session_and_tokens(db, user, request, response)
    db.commit()
    return token_res


@router.post("/admin-login", response_model=TokenResponse)
def admin_login(
    payload: LoginRequest,
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Dedicated single-admin login endpoint. Never blocked by DEMO_MODE or stale demo sessions."""
    email = payload.email.strip().lower()
    ip = client_ip(request)
    rate_limiter.check("admin_login_ip", ip, limit=25, window_seconds=900)

    user = db.query(User).filter(User.email == email).first()
    if not user or not (user.role == "admin" and user.is_admin):
        write_audit_log(
            db,
            "failed_admin_login",
            user_id=user.id if user else None,
            request=request,
            details=f"Non-admin or unknown account attempted admin login: {email}",
        )
        db.commit()
        raise HTTPException(
            status_code=403,
            detail="Admin credentials required. Students must sign in on /login.",
        )

    if not verify_password(payload.password, user.password_hash):
        write_audit_log(
            db,
            "failed_admin_login",
            user_id=user.id,
            request=request,
            details="Invalid admin password",
        )
        db.commit()
        raise HTTPException(status_code=401, detail="Invalid admin email or password")

    # Ensure prior demo/lockout state never locks out the single admin when valid credentials are provided
    user.failed_login_attempts = 0
    user.locked_until = None
    if needs_password_rehash(user.password_hash):
        user.password_hash = hash_password(payload.password)

    clear_auth_cookies(response)
    write_audit_log(db, "admin_login", user_id=user.id, request=request)
    token_res = _issue_session_and_tokens(db, user, request, response)
    db.commit()
    return token_res


@router.post("/refresh", response_model=TokenResponse)
def refresh_session(
    request: Request,
    response: Response,
    db: Session = Depends(get_db),
):
    """Rotate refresh token cookie. Reusing a revoked refresh token revokes the entire session family."""
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME)
    if not raw_refresh:
        raise HTTPException(status_code=401, detail="Missing refresh token")

    token_hash = sha256_hex(raw_refresh)
    sess = db.query(UserSession).filter(UserSession.token_hash == token_hash).first()
    if sess is None:
        clear_auth_cookies(response)
        raise HTTPException(status_code=401, detail="Invalid refresh token")

    now = utcnow_naive()

    # Reuse detection: an already-rotated or logged-out refresh token was replayed!
    if sess.revoked_at is not None or sess.replaced_by is not None:
        db.query(UserSession).filter(
            UserSession.family_id == sess.family_id,
            UserSession.revoked_at == None,
        ).update({"revoked_at": now}, synchronize_session=False)
        write_audit_log(
            db,
            "refresh_reuse_detected",
            user_id=sess.user_id,
            request=request,
            details=f"Revoked family {sess.family_id[:8]}",
        )
        db.commit()
        clear_auth_cookies(response)
        raise HTTPException(
            status_code=401,
            detail="Session revoked due to refresh token reuse. Please log in again.",
        )

    if sess.expires_at < now:
        clear_auth_cookies(response)
        raise HTTPException(status_code=401, detail="Refresh token expired")

    user = db.get(User, sess.user_id)
    if user is None:
        clear_auth_cookies(response)
        raise HTTPException(status_code=401, detail="User not found")

    if user.is_demo and not config.DEMO_MODE:
        clear_auth_cookies(response)
        raise HTTPException(status_code=403, detail="Demo mode disabled")

    restricted, user_st = is_user_restricted(db, user.id)
    if restricted and user_st is not None:
        clear_auth_cookies(response)
        raise HTTPException(status_code=403, detail=banned_login_message(user_st))

    # Rotate: create replacement session inside the same family and revoke old session
    token_res = _issue_session_and_tokens(
        db, user, request, response, family_id=sess.family_id
    )
    new_sess = (
        db.query(UserSession)
        .filter(UserSession.family_id == sess.family_id, UserSession.revoked_at == None)
        .order_by(UserSession.id.desc())
        .first()
    )
    sess.revoked_at = now
    sess.last_used_at = now
    if new_sess and new_sess.id != sess.id:
        sess.replaced_by = new_sess.id

    db.commit()
    return token_res


@router.post("/logout")
def logout(
    request: Request,
    response: Response,
    auth_pair: tuple[User, Optional[UserSession]] = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    user, sess = auth_pair
    now = utcnow_naive()
    if sess is not None:
        sess.revoked_at = now
    write_audit_log(db, "logout", user_id=user.id, request=request)
    db.commit()
    clear_auth_cookies(response)
    return {"message": "Logged out"}


@router.post("/logout-all")
def logout_all(
    request: Request,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    now = utcnow_naive()
    db.query(UserSession).filter(
        UserSession.user_id == current_user.id,
        UserSession.revoked_at == None,
    ).update({"revoked_at": now}, synchronize_session=False)
    write_audit_log(db, "logout_all", user_id=current_user.id, request=request)
    db.commit()
    clear_auth_cookies(response)
    return {"message": "Logged out of all devices"}


@router.get("/sessions", response_model=list[SessionOut])
def list_sessions(
    auth_pair: tuple[User, Optional[UserSession]] = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    user, current_sess = auth_pair
    now = utcnow_naive()
    rows = (
        db.query(UserSession)
        .filter(
            UserSession.user_id == user.id,
            UserSession.revoked_at == None,
            UserSession.expires_at > now,
        )
        .order_by(UserSession.last_used_at.desc(), UserSession.id.desc())
        .all()
    )
    current_id = current_sess.id if current_sess else None
    return [
        SessionOut(
            id=r.id,
            user_agent=r.user_agent or "Unknown browser",
            ip=r.ip or "unknown",
            created_at=r.created_at,
            last_used_at=r.last_used_at,
            expires_at=r.expires_at,
            is_current=(r.id == current_id),
        )
        for r in rows
    ]


@router.delete("/sessions/{session_id}")
def revoke_session(
    session_id: int,
    response: Response,
    auth_pair: tuple[User, Optional[UserSession]] = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    user, current_sess = auth_pair
    target = db.get(UserSession, session_id)
    if target is None or target.user_id != user.id:
        raise HTTPException(status_code=404, detail="Session not found")

    if target.revoked_at is None:
        target.revoked_at = utcnow_naive()
        db.commit()

    if current_sess and current_sess.id == target.id:
        clear_auth_cookies(response)
    return {"status": "revoked", "id": session_id}


@router.post("/change-password")
def change_password(
    payload: ChangePasswordRequest,
    request: Request,
    auth_pair: tuple[User, Optional[UserSession]] = Depends(get_current_session),
    db: Session = Depends(get_db),
):
    user, current_sess = auth_pair
    if not verify_password(payload.current_password, user.password_hash):
        raise HTTPException(status_code=400, detail="Current password is incorrect")

    validate_password_policy(payload.new_password, email=user.email)
    user.password_hash = hash_password(payload.new_password)

    # Revoke all OTHER active sessions so stolen devices lose access immediately
    now = utcnow_naive()
    q = db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.revoked_at == None,
    )
    if current_sess is not None:
        q = q.filter(UserSession.id != current_sess.id)
    q.update({"revoked_at": now}, synchronize_session=False)

    write_audit_log(db, "password_change", user_id=user.id, request=request)
    db.commit()
    return {"message": "Password changed and other devices logged out."}


@router.post("/forgot-password")
def forgot_password(
    payload: ForgotPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    rate_limiter.check("forgot_ip", client_ip(request), limit=10, window_seconds=900)
    rate_limiter.check("forgot_acct", email, limit=5, window_seconds=900)

    user = db.query(User).filter(User.email == email).first()
    if user:
        code = f"{secrets.randbelow(900000) + 100000}"
        expires_at = utcnow_naive() + timedelta(minutes=OTP_EXPIRY_MINUTES)
        db.query(OtpCode).filter(
            OtpCode.email == email,
            OtpCode.purpose == "reset",
            OtpCode.used == False,
        ).update({"used": True})
        db.add(
            OtpCode(
                email=email,
                code="",
                code_hash=sha256_hex(code),
                purpose="reset",
                attempts=0,
                expires_at=expires_at,
                used=False,
            )
        )
        db.commit()
        if config.DEMO_MODE:
            print(f"[DEV RESET OTP] Email: {email} -> OTP code: {code} (expires in 10 min)")

    # Always return a generic response to avoid disclosing registered emails
    return {
        "message": "If an account exists for that email, a 6-digit reset OTP has been generated (check backend console in dev)."
    }


@router.post("/reset-password")
def reset_password(
    payload: ResetPasswordRequest,
    request: Request,
    db: Session = Depends(get_db),
):
    email = payload.email.strip().lower()
    rate_limiter.check("reset_ip", client_ip(request), limit=10, window_seconds=900)
    rate_limiter.check("reset_acct", email, limit=5, window_seconds=900)
    validate_password_policy(payload.new_password, email=email)

    _verify_hashed_otp(db, email, payload.otp_code, purpose="reset")

    user = db.query(User).filter(User.email == email).first()
    if user is None:
        raise HTTPException(status_code=400, detail="Invalid or expired OTP code")

    user.password_hash = hash_password(payload.new_password)
    user.failed_login_attempts = 0
    user.locked_until = None

    now = utcnow_naive()
    db.query(UserSession).filter(
        UserSession.user_id == user.id,
        UserSession.revoked_at == None,
    ).update({"revoked_at": now}, synchronize_session=False)

    write_audit_log(db, "password_reset", user_id=user.id, request=request)
    db.commit()
    return {"message": "Password reset successfully. You can now log in."}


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
                area = (
                    db.query(Area).filter(Area.name == current_user.home_area).first()
                )
                if area:
                    trip.pickup_area = area.name
                    trip.pickup_lat = area.lat
                    trip.pickup_lng = area.lng
            if "usual_departure" in data:
                trip.departure_time = current_user.usual_departure

    db.commit()
    db.refresh(current_user)
    return user_to_out(current_user, is_self=True)
