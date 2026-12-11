"""Driving Licence verification endpoints (HyperVerge API + Free Admin Review with required DL image)."""

from __future__ import annotations

from datetime import date
import os
from typing import Optional
import uuid

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from auth import get_current_user, get_optional_current_user, require_admin
import config
from database import get_db
from hyperverge_service import (
    evaluate_driver_authorization,
    format_dob_for_hyperverge,
    hash_dl_identifier,
    issue_dl_pending_token,
    issue_dl_verification_token,
    mask_dl_number,
    normalize_dl_number,
    parse_dl_date,
    verify_dl_with_hyperverge,
)
from models import DriverVerification, User, utcnow_naive
from schemas import (
    AdminDlReviewDecision,
    AdminDlVerificationOut,
    DlVerifyRequest,
    DlVerifyResponse,
)
from security import client_ip, rate_limiter, write_audit_log

router = APIRouter(prefix="/api/dl", tags=["driving-licence"])
admin_router = APIRouter(prefix="/api/admin/dl-verifications", tags=["admin-dl"])

DL_UPLOAD_DIR = os.path.join(config.BASE_DIR, "uploads", "dl")
MAX_DL_IMAGE_BYTES = 5 * 1024 * 1024  # 5 MB


def _detect_image_extension(data: bytes) -> Optional[str]:
    if data.startswith(b"\xff\xd8\xff"):
        return "jpg"
    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"
    if len(data) >= 12 and data[:4] == b"RIFF" and data[8:12] == b"WEBP":
        return "webp"
    return None


@router.post("/verify", response_model=DlVerifyResponse)
def verify_driving_licence(
    payload: DlVerifyRequest,
    request: Request,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    if not payload.consent:
        raise HTTPException(
            status_code=400,
            detail="Consent is required to verify your Driving Licence.",
        )

    rate_limiter.check("dl_verify_ip", client_ip(request), limit=15, window_seconds=900)

    try:
        outcome = verify_dl_with_hyperverge(payload.dl_number, payload.dob)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    now = utcnow_naive()
    token: Optional[str] = None
    jti: Optional[str] = None

    if outcome["verified"]:
        token, jti = issue_dl_verification_token(
            dl_hash=outcome["dl_identifier_hash"],
            dl_masked=outcome["dl_masked"],
            expiry_date_iso=outcome["expiry_date"],
            provider_ref=outcome["provider_reference"],
        )

    record = DriverVerification(
        user_id=current_user.id if current_user else None,
        has_vehicle=True,
        verification_status=outcome["status"],
        dl_identifier_hash=outcome["dl_identifier_hash"],
        dl_masked=outcome["dl_masked"],
        expiry_date=outcome["expiry_date"],
        verified_at=now if outcome["verified"] else None,
        provider_reference=outcome["provider_reference"],
        verification_token_jti=jti,
    )
    db.add(record)

    if current_user is not None:
        current_user.has_vehicle = True
        if outcome["verified"]:
            current_user.dl_verified = True
            current_user.dl_verification_status = "verified"
            current_user.dl_masked = outcome["dl_masked"]
            current_user.dl_identifier_hash = outcome["dl_identifier_hash"]
            current_user.dl_expiry_date = outcome["expiry_date"]
            current_user.dl_verified_at = now
            current_user.dl_provider_ref = outcome["provider_reference"]
        elif outcome["status"] in ("invalid", "expired"):
            current_user.dl_verified = False
            current_user.dl_verification_status = outcome["status"]
            current_user.dl_masked = outcome["dl_masked"]
            current_user.dl_identifier_hash = outcome["dl_identifier_hash"]
            if outcome["expiry_date"]:
                current_user.dl_expiry_date = outcome["expiry_date"]
            current_user.dl_provider_ref = outcome["provider_reference"]

        write_audit_log(
            db,
            f"dl_verify_{outcome['status']}",
            user_id=current_user.id,
            request=request,
            details=f"code={outcome['code']}",
        )

    db.commit()

    return DlVerifyResponse(
        verified=outcome["verified"],
        status=outcome["status"],
        code=outcome["code"],
        message=outcome["message"],
        dl_masked=outcome["dl_masked"],
        expiry_date=outcome["expiry_date"],
        verification_token=token,
    )


@router.post("/submit-review", response_model=DlVerifyResponse)
async def submit_dl_for_admin_review(
    request: Request,
    dl_number: str = Form(...),
    dob: str = Form(...),
    expiry_date: str = Form(...),
    consent: str = Form("false"),
    dl_image: UploadFile = File(...),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    if consent.strip().lower() not in ("true", "1", "yes"):
        raise HTTPException(
            status_code=400,
            detail="Consent is required to submit your Driving Licence for verification.",
        )

    rate_limiter.check("dl_submit_ip", client_ip(request), limit=15, window_seconds=900)

    try:
        dl_norm = normalize_dl_number(dl_number)
        format_dob_for_hyperverge(dob)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    exp_parsed = parse_dl_date(expiry_date)
    if exp_parsed is None:
        raise HTTPException(status_code=400, detail="Enter a valid licence expiry date.")
    if exp_parsed < date.today():
        raise HTTPException(
            status_code=400,
            detail="Your driving licence is expired. Upload a valid, non-expired driving licence.",
        )

    chunks: list[bytes] = []
    total_read = 0
    while True:
        chunk = await dl_image.read(65536)
        if not chunk:
            break
        total_read += len(chunk)
        if total_read > MAX_DL_IMAGE_BYTES:
            raise HTTPException(
                status_code=400,
                detail="Driving Licence image must be 5 MB or smaller.",
            )
        chunks.append(chunk)
    raw_bytes = b"".join(chunks)
    if not raw_bytes:
        raise HTTPException(status_code=400, detail="Driving Licence image is required.")

    ext = _detect_image_extension(raw_bytes)
    if ext is None:
        raise HTTPException(
            status_code=400,
            detail="Upload a valid JPG, PNG, or WEBP image of your Driving Licence.",
        )

    os.makedirs(DL_UPLOAD_DIR, exist_ok=True)
    stored_filename = f"{uuid.uuid4().hex}.{ext}"
    stored_path = os.path.join(DL_UPLOAD_DIR, stored_filename)
    with open(stored_path, "wb") as fh:
        fh.write(raw_bytes)

    dl_masked = mask_dl_number(dl_norm)
    dl_hash = hash_dl_identifier(dl_norm)
    exp_iso = exp_parsed.isoformat()

    record = DriverVerification(
        user_id=current_user.id if current_user else None,
        has_vehicle=True,
        verification_status="pending_review",
        dl_identifier_hash=dl_hash,
        dl_masked=dl_masked,
        expiry_date=exp_iso,
        verified_at=None,
        provider_reference="admin_review",
        dl_image_path=stored_filename,
    )
    db.add(record)
    db.flush()

    pending_token: Optional[str] = None
    if current_user is not None:
        current_user.has_vehicle = True
        current_user.dl_verified = False
        current_user.dl_verification_status = "pending_review"
        current_user.dl_masked = dl_masked
        current_user.dl_identifier_hash = dl_hash
        current_user.dl_expiry_date = exp_iso
        current_user.dl_provider_ref = "admin_review"
        write_audit_log(
            db,
            "dl_submit_admin_review",
            user_id=current_user.id,
            request=request,
            details=f"verification_id={record.id}",
        )
    else:
        pending_token, _jti = issue_dl_pending_token(
            dl_hash=dl_hash,
            dl_masked=dl_masked,
            expiry_date_iso=exp_iso,
            verification_id=record.id,
        )

    db.commit()

    return DlVerifyResponse(
        verified=False,
        status="pending_review",
        code="PENDING_ADMIN_REVIEW",
        message=(
            "Driving Licence image submitted for admin review. "
            "You can join rides immediately; ride publishing unlocks once an admin approves your licence."
        ),
        dl_masked=dl_masked,
        expiry_date=exp_iso,
        verification_token=None,
        pending_review_token=pending_token,
    )


@router.get("/status")
def get_dl_status(current_user: User = Depends(get_current_user)):
    can_publish, status, reason = evaluate_driver_authorization(current_user)
    return {
        "has_vehicle": bool(current_user.has_vehicle),
        "dl_verified": bool(current_user.dl_verified) and can_publish,
        "dl_verification_status": status,
        "dl_masked": current_user.dl_masked,
        "dl_expiry_date": current_user.dl_expiry_date,
        "can_publish_rides": can_publish,
        "reason": reason,
    }


@admin_router.get("", response_model=list[AdminDlVerificationOut])
def admin_list_dl_verifications(
    college_id: Optional[int] = Query(default=None),
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    query = db.query(DriverVerification).filter(
        DriverVerification.dl_image_path.isnot(None)
    )
    if college_id is not None:
        query = query.join(User, User.id == DriverVerification.user_id).filter(
            User.college_id == college_id
        )
    rows = query.order_by(DriverVerification.id.desc()).all()
    out: list[AdminDlVerificationOut] = []
    for row in rows:
        u = db.get(User, row.user_id) if row.user_id else None
        out.append(
            AdminDlVerificationOut(
                id=row.id,
                user_id=row.user_id,
                user_name=u.name if u else None,
                user_email=u.email if u else None,
                college_id=u.college_id if u else None,
                college=u.college if u else None,
                verification_status=row.verification_status,
                dl_masked=row.dl_masked,
                expiry_date=row.expiry_date,
                has_image=bool(row.dl_image_path),
                created_at=row.created_at,
                reviewed_at=row.reviewed_at,
                review_notes=row.review_notes,
            )
        )
    return out


@admin_router.get("/{verification_id}/image")
def admin_get_dl_image(
    verification_id: int,
    _admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.get(DriverVerification, verification_id)
    if row is None or not row.dl_image_path:
        raise HTTPException(status_code=404, detail="Driving Licence image not found")
    safe_name = os.path.basename(row.dl_image_path)
    base_dir = os.path.realpath(DL_UPLOAD_DIR)
    full_path = os.path.realpath(os.path.join(base_dir, safe_name))
    if not full_path.startswith(base_dir + os.sep) or not os.path.exists(full_path):
        raise HTTPException(status_code=404, detail="Driving Licence image file missing")
    media = (
        "image/png"
        if safe_name.endswith(".png")
        else "image/webp"
        if safe_name.endswith(".webp")
        else "image/jpeg"
    )
    return FileResponse(full_path, media_type=media)


@admin_router.post("/{verification_id}/review", response_model=AdminDlVerificationOut)
def admin_review_dl(
    verification_id: int,
    payload: AdminDlReviewDecision,
    request: Request,
    admin: User = Depends(require_admin),
    db: Session = Depends(get_db),
):
    row = db.get(DriverVerification, verification_id)
    if row is None:
        raise HTTPException(status_code=404, detail="Verification record not found")

    now = utcnow_naive()
    target_user = db.get(User, row.user_id) if row.user_id else None

    if payload.decision == "approve":
        exp_date = parse_dl_date(row.expiry_date)
        if exp_date is not None and exp_date < date.today():
            raise HTTPException(
                status_code=400,
                detail="Cannot approve an expired Driving Licence.",
            )
        row.verification_status = "verified"
        row.verified_at = now
        row.reviewed_by_admin_id = admin.id
        row.reviewed_at = now
        row.review_notes = payload.notes
        row.provider_reference = f"admin:{admin.id}"

        if target_user is not None:
            target_user.has_vehicle = True
            target_user.dl_verified = True
            target_user.dl_verification_status = "verified"
            target_user.dl_masked = row.dl_masked
            target_user.dl_identifier_hash = row.dl_identifier_hash
            target_user.dl_expiry_date = row.expiry_date
            target_user.dl_verified_at = now
            target_user.dl_provider_ref = f"admin:{admin.id}"

        write_audit_log(
            db,
            "admin_dl_approve",
            user_id=admin.id,
            request=request,
            details=f"verification_id={row.id},target_user_id={row.user_id}",
        )
    else:
        row.verification_status = "rejected"
        row.reviewed_by_admin_id = admin.id
        row.reviewed_at = now
        row.review_notes = payload.notes or "Rejected by admin"

        if target_user is not None:
            target_user.dl_verified = False
            target_user.dl_verification_status = "rejected"

        write_audit_log(
            db,
            "admin_dl_reject",
            user_id=admin.id,
            request=request,
            details=f"verification_id={row.id},target_user_id={row.user_id}",
        )

    db.commit()
    db.refresh(row)

    return AdminDlVerificationOut(
        id=row.id,
        user_id=row.user_id,
        user_name=target_user.name if target_user else None,
        user_email=target_user.email if target_user else None,
        college=target_user.college if target_user else None,
        verification_status=row.verification_status,
        dl_masked=row.dl_masked,
        expiry_date=row.expiry_date,
        has_image=bool(row.dl_image_path),
        created_at=row.created_at,
        reviewed_at=row.reviewed_at,
        review_notes=row.review_notes,
    )
