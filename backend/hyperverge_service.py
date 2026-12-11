"""HyperVerge Indian Driving Licence Database Verification service."""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
import hashlib
import hmac
import re
import secrets
from typing import Any, Optional
import uuid

import httpx
import jwt

import config
from models import User

DL_VERIFY_SUCCESS_MSG = (
    "Driving Licence Verified Successfully! You can now publish rides on CommuteBuddy."
)
DL_VERIFY_FAILURE_MSG = (
    "Your driving licence could not be verified. You can still join rides, but publishing rides is disabled."
)


def normalize_dl_number(dl_number: str) -> str:
    raw = dl_number or ""
    if re.search(r"[^A-Za-z0-9]", raw):
        raise ValueError(
            "Driving Licence number must not contain spaces, hyphens, or special characters."
        )
    cleaned = raw.upper()
    if not re.fullmatch(r"[A-Z]{2}[0-9]{13}", cleaned):
        raise ValueError(
            "Enter a valid 15-character Indian Driving Licence number (e.g. KA0120200012345)."
        )
    return cleaned


def mask_dl_number(dl_norm: str) -> str:
    if len(dl_norm) <= 8:
        return dl_norm[:2] + "••••" + dl_norm[-2:]
    return dl_norm[:4] + "•" * (len(dl_norm) - 8) + dl_norm[-4:]


def hash_dl_identifier(dl_norm: str) -> str:
    return hmac.new(
        config.JWT_SECRET.encode("utf-8"),
        dl_norm.encode("utf-8"),
        hashlib.sha256,
    ).hexdigest()


def parse_dl_date(raw: Optional[str]) -> Optional[date]:
    if not raw or not isinstance(raw, str):
        return None
    s = raw.strip()
    for fmt in ("%d-%m-%Y", "%Y-%m-%d", "%d/%m/%Y", "%Y/%m/%d"):
        try:
            return datetime.strptime(s, fmt).date()
        except ValueError:
            continue
    return None


def format_dob_for_hyperverge(dob_raw: str) -> tuple[date, str]:
    parsed = parse_dl_date(dob_raw)
    if parsed is None:
        raise ValueError("Enter a valid Date of Birth (YYYY-MM-DD or DD-MM-YYYY).")
    if parsed >= date.today():
        raise ValueError("Date of Birth must be in the past.")
    return parsed, parsed.strftime("%d-%m-%Y")


def _extract_expiry_date(details: dict[str, Any]) -> Optional[date]:
    validity = details.get("validity")
    if isinstance(validity, dict):
        candidates: list[date] = []
        for key in ("nonTransport", "transport", "non_transport", "nt", "tr"):
            parsed = parse_dl_date(validity.get(key))
            if parsed is not None:
                candidates.append(parsed)
        if candidates:
            # Prefer nonTransport if valid, otherwise latest available date
            nt = parse_dl_date(validity.get("nonTransport") or validity.get("non_transport"))
            return nt if nt is not None else max(candidates)
    elif isinstance(validity, str):
        return parse_dl_date(validity)
    return None


def issue_dl_verification_token(
    dl_hash: str,
    dl_masked: str,
    expiry_date_iso: str,
    provider_ref: str,
    ttl_minutes: int = 15,
) -> tuple[str, str]:
    """Issue a short-lived signed token binding a verified DL to an upcoming signup."""
    jti = secrets.token_hex(16)
    now = datetime.now(timezone.utc)
    payload = {
        "purpose": "dl_verification",
        "jti": jti,
        "dl_hash": dl_hash,
        "dl_masked": dl_masked,
        "expiry_date": expiry_date_iso,
        "provider_ref": provider_ref,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_minutes)).timestamp()),
    }
    token = jwt.encode(payload, config.JWT_SECRET, algorithm=config.ALGORITHM)
    return token, jti


def verify_dl_verification_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(token, config.JWT_SECRET, algorithms=[config.ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise ValueError("Driving licence verification session expired. Please verify again.") from exc
    except jwt.PyJWTError as exc:
        raise ValueError("Invalid driving licence verification token.") from exc

    if payload.get("purpose") != "dl_verification":
        raise ValueError("Invalid driving licence verification token purpose.")

    exp_iso = payload.get("expiry_date")
    exp_date = parse_dl_date(exp_iso)
    if exp_date is None or exp_date < date.today():
        raise ValueError("Driving licence is expired.")
    return payload


def issue_dl_pending_token(
    dl_hash: str,
    dl_masked: str,
    expiry_date_iso: str,
    verification_id: int,
    ttl_minutes: int = 30,
) -> tuple[str, str]:
    """Issue a short-lived signed token binding an uploaded DL image review to an upcoming signup."""
    jti = secrets.token_hex(16)
    now = datetime.now(timezone.utc)
    payload = {
        "purpose": "dl_pending_review",
        "jti": jti,
        "verification_id": verification_id,
        "dl_hash": dl_hash,
        "dl_masked": dl_masked,
        "expiry_date": expiry_date_iso,
        "iat": int(now.timestamp()),
        "exp": int((now + timedelta(minutes=ttl_minutes)).timestamp()),
    }
    token = jwt.encode(payload, config.JWT_SECRET, algorithm=config.ALGORITHM)
    return token, jti


def verify_dl_pending_token(token: str) -> dict[str, Any]:
    try:
        payload = jwt.decode(token, config.JWT_SECRET, algorithms=[config.ALGORITHM])
    except jwt.ExpiredSignatureError as exc:
        raise ValueError("DL upload session expired. Please submit again.") from exc
    except jwt.PyJWTError as exc:
        raise ValueError("Invalid DL review token.") from exc

    if payload.get("purpose") != "dl_pending_review":
        raise ValueError("Invalid DL review token purpose.")

    exp_date = parse_dl_date(payload.get("expiry_date"))
    if exp_date is None or exp_date < date.today():
        raise ValueError("Driving licence is expired.")
    return payload


def evaluate_driver_authorization(user: User) -> tuple[bool, str, Optional[str]]:
    """Compute effective driver publishing permission from persisted backend state."""
    has_vehicle = bool(getattr(user, "has_vehicle", False))
    dl_verified = bool(getattr(user, "dl_verified", False))
    status = (getattr(user, "dl_verification_status", None) or "none").strip().lower()
    expiry_raw = getattr(user, "dl_expiry_date", None)

    if not has_vehicle:
        return (
            False,
            "none",
            "Driver verification required to publish rides.",
        )

    if expiry_raw:
        exp_date = parse_dl_date(expiry_raw)
        if exp_date is not None and exp_date < date.today():
            return (
                False,
                "expired",
                "Your driving licence has expired. Please reverify before publishing rides.",
            )

    if status == "expired":
        return (
            False,
            "expired",
            "Your driving licence has expired. Please reverify before publishing rides.",
        )

    if dl_verified and status == "verified":
        return True, "verified", None

    return (
        False,
        status if status in ("pending", "pending_review", "rejected", "invalid", "expired", "unavailable") else "unverified",
        "Driver verification required to publish rides.",
    )


def verify_dl_with_hyperverge(dl_number: str, dob: str) -> dict[str, Any]:
    """
    Verify an Indian Driving Licence via HyperVerge POST /api/checkDL.

    Never treats HTTP 200 or missing credentials as verified.
    """
    dl_norm = normalize_dl_number(dl_number)
    dob_date, dob_hv = format_dob_for_hyperverge(dob)
    dl_masked = mask_dl_number(dl_norm)
    dl_hash = hash_dl_identifier(dl_norm)

    if not config.HYPERVERGE_APP_ID or not config.HYPERVERGE_APP_KEY:
        return {
            "verified": False,
            "status": "unavailable",
            "code": "CREDENTIALS_NOT_CONFIGURED",
            "message": (
                "HyperVerge API credentials (HYPERVERGE_APP_ID / HYPERVERGE_APP_KEY) "
                "are not configured on the server."
            ),
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": None,
        }

    headers = {
        "content-type": "application/json",
        "appId": config.HYPERVERGE_APP_ID,
        "appKey": config.HYPERVERGE_APP_KEY,
    }
    body = {"dlNumber": dl_norm, "dob": dob_hv}

    try:
        with httpx.Client(timeout=15.0) as client:
            resp = client.post(config.HYPERVERGE_DL_URL, headers=headers, json=body)
    except httpx.TimeoutException:
        return {
            "verified": False,
            "status": "unavailable",
            "code": "PROVIDER_TIMEOUT",
            "message": "HyperVerge verification service timed out. Please retry.",
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": None,
        }
    except httpx.RequestError:
        return {
            "verified": False,
            "status": "unavailable",
            "code": "PROVIDER_UNAVAILABLE",
            "message": "HyperVerge verification service is currently unavailable. Please retry.",
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": None,
        }

    if resp.status_code in (401, 403):
        return {
            "verified": False,
            "status": "unavailable",
            "code": "PROVIDER_AUTH_FAILED",
            "message": "HyperVerge API credentials were rejected by the provider.",
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": None,
        }

    if resp.status_code >= 500:
        return {
            "verified": False,
            "status": "unavailable",
            "code": "PROVIDER_ERROR",
            "message": "HyperVerge verification service is temporarily unavailable. Please retry.",
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": None,
        }

    try:
        data = resp.json()
    except ValueError:
        return {
            "verified": False,
            "status": "unavailable",
            "code": "INVALID_PROVIDER_RESPONSE",
            "message": "Unexpected response from HyperVerge verification service. Please retry.",
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": None,
        }

    provider_ref = (
        resp.headers.get("x-request-id")
        or (data.get("metadata") or {}).get("requestId")
        or f"hv_{uuid.uuid4().hex[:16]}"
    )

    if resp.status_code in (400, 404, 422):
        err_msg = (data.get("error") or {}).get("message") or DL_VERIFY_FAILURE_MSG
        return {
            "verified": False,
            "status": "invalid",
            "code": "INVALID_DL",
            "message": err_msg,
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": provider_ref,
        }

    if resp.status_code != 200 or data.get("status") != "success" or str(data.get("statusCode", "200")) != "200":
        err_msg = (data.get("error") or {}).get("message") or DL_VERIFY_FAILURE_MSG
        return {
            "verified": False,
            "status": "invalid",
            "code": "VERIFICATION_FAILED",
            "message": err_msg,
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": provider_ref,
        }

    result = data.get("result") or {}
    details = result.get("details") if isinstance(result, dict) else None
    if not isinstance(details, dict) or not details.get("dlNumber"):
        return {
            "verified": False,
            "status": "invalid",
            "code": "MISSING_DL_DETAILS",
            "message": DL_VERIFY_FAILURE_MSG,
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": provider_ref,
        }

    returned_dob = parse_dl_date(details.get("dob"))
    if returned_dob is not None and returned_dob != dob_date:
        return {
            "verified": False,
            "status": "invalid",
            "code": "DOB_MISMATCH",
            "message": "Date of birth does not match Driving Licence records.",
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": provider_ref,
        }

    expiry_date = _extract_expiry_date(details)
    if expiry_date is None:
        return {
            "verified": False,
            "status": "invalid",
            "code": "MISSING_VALIDITY",
            "message": DL_VERIFY_FAILURE_MSG,
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": None,
            "provider_reference": provider_ref,
        }

    if expiry_date < date.today():
        return {
            "verified": False,
            "status": "expired",
            "code": "DL_EXPIRED",
            "message": (
                f"Your driving licence expired on {expiry_date.isoformat()}. "
                "You can still join rides, but publishing rides is disabled until you reverify with a valid licence."
            ),
            "dl_masked": dl_masked,
            "dl_identifier_hash": dl_hash,
            "expiry_date": expiry_date.isoformat(),
            "provider_reference": provider_ref,
        }

    return {
        "verified": True,
        "status": "verified",
        "code": "VERIFIED",
        "message": DL_VERIFY_SUCCESS_MSG,
        "dl_masked": dl_masked,
        "dl_identifier_hash": dl_hash,
        "expiry_date": expiry_date.isoformat(),
        "provider_reference": provider_ref,
    }
