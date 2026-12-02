"""
Core security utilities:
- Argon2id password hashing + transparent rehash of legacy PBKDF2 passwords
- Password strength policy (min 10 chars, not equal to email, common password check)
- SHA-256 hashing for refresh tokens and OTP codes (raw values never stored in DB)
- Sliding-window per-IP & per-account rate limiter + account lockout helper
- Secure httpOnly cookie & double-submit CSRF helpers
- Audit log writer
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time
from collections import defaultdict, deque
from datetime import datetime, timedelta, timezone
from threading import Lock
from typing import Deque, Dict, Optional

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from fastapi import HTTPException, Request, Response, status
from sqlalchemy.orm import Session

from config import ACCESS_TOKEN_MINUTES, COOKIE_SECURE, REFRESH_TOKEN_DAYS
from models import AuditLog

# Argon2id hasher (recommended winner of Password Hashing Competition)
_argon2 = PasswordHasher()
PBKDF2_ITERATIONS = 200_000

ACCESS_COOKIE_NAME = "cb_access"
REFRESH_COOKIE_NAME = "cb_refresh"
CSRF_COOKIE_NAME = "cb_csrf"
CSRF_HEADER_NAME = "X-CSRF-Token"

# Common weak passwords blocked on signup, change-password, and reset-password
COMMON_PASSWORDS = {
    "password123",
    "password1234",
    "1234567890",
    "123456789012",
    "qwerty1234",
    "qwertyuiop",
    "admin12345",
    "welcome123",
    "letmein123",
    "commutebuddy",
    "commutebuddy123",
    "bangalore123",
    "bengaluru123",
    "sirmvit123",
    "iloveyou123",
}


def utcnow_naive() -> datetime:
    """Return naive UTC datetime consistent across SQLite and MySQL."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


# ---------------------------------------------------------------------------
# Password hashing & policy
# ---------------------------------------------------------------------------
def hash_password(password: str) -> str:
    """Hash a password with Argon2id (random salt + memory-hard cost)."""
    return _argon2.hash(password)


def verify_password(password: str, stored: str) -> bool:
    """Verify password against Argon2id hash OR legacy PBKDF2-SHA256 hash."""
    if not stored:
        return False
    if stored.startswith("$argon2"):
        try:
            return bool(_argon2.verify(stored, password))
        except VerifyMismatchError:
            return False
        except Exception:
            return False

    # Legacy PBKDF2 fallback ("salt_hex$digest_hex") so existing users keep logging in
    try:
        salt_hex, digest_hex = stored.split("$")
        salt = bytes.fromhex(salt_hex)
        expected = bytes.fromhex(digest_hex)
    except (ValueError, AttributeError):
        return False
    actual = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), salt, PBKDF2_ITERATIONS
    )
    return hmac.compare_digest(actual, expected)


def needs_password_rehash(stored: str) -> bool:
    """True when hash is legacy PBKDF2 or outdated Argon2 parameters."""
    if not stored or not stored.startswith("$argon2"):
        return True
    try:
        return bool(_argon2.check_needs_rehash(stored))
    except Exception:
        return True


def validate_password_policy(password: str, email: Optional[str] = None) -> None:
    """Enforce min 10 chars, not equal to email/local-part, and not in common list."""
    if not password or len(password) < 10:
        raise HTTPException(
            status_code=400,
            detail="Password must be at least 10 characters long.",
        )
    lower = password.strip().lower()
    if email:
        clean_email = email.strip().lower()
        local_part = clean_email.split("@")[0] if "@" in clean_email else clean_email
        if lower == clean_email or (len(local_part) >= 4 and lower == local_part):
            raise HTTPException(
                status_code=400,
                detail="Password cannot be the same as your email address.",
            )
    if lower in COMMON_PASSWORDS:
        raise HTTPException(
            status_code=400,
            detail="Choose a less common password (this password is too easy to guess).",
        )


# ---------------------------------------------------------------------------
# Cryptographic token & OTP hashing
# ---------------------------------------------------------------------------
def sha256_hex(raw: str) -> str:
    """One-way SHA-256 hex digest used before persisting refresh tokens or OTPs."""
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


def generate_token(nbytes: int = 32) -> str:
    """Cryptographically strong URL-safe random token."""
    return secrets.token_urlsafe(nbytes)


# ---------------------------------------------------------------------------
# Client metadata & Audit Logging
# ---------------------------------------------------------------------------
def client_ip(request: Optional[Request]) -> str:
    if request is None:
        return "unknown"
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        return forwarded.split(",")[0].strip()[:64]
    if request.client and request.client.host:
        return str(request.client.host)[:64]
    return "unknown"


def client_ua(request: Optional[Request]) -> str:
    if request is None:
        return "unknown"
    return (request.headers.get("user-agent") or "unknown")[:250]


def write_audit_log(
    db: Session,
    action: str,
    user_id: Optional[int] = None,
    request: Optional[Request] = None,
    details: Optional[str] = None,
) -> None:
    """Record security-relevant events without ever logging secrets, tokens, or OTPs."""
    db.add(
        AuditLog(
            user_id=user_id,
            action=action[:64],
            ip=client_ip(request),
            user_agent=client_ua(request),
            details=details[:250] if details else None,
            created_at=utcnow_naive(),
        )
    )


# ---------------------------------------------------------------------------
# In-memory sliding-window rate limiter (per IP & per account)
# ---------------------------------------------------------------------------
class RateLimiter:
    """Thread-safe sliding-window rate limiter for brute-force mitigation."""

    def __init__(self) -> None:
        self._lock = Lock()
        self._hits: Dict[str, Deque[float]] = defaultdict(deque)

    def clear(self) -> None:
        with self._lock:
            self._hits.clear()

    def check(
        self,
        bucket: str,
        key: str,
        limit: int,
        window_seconds: int,
    ) -> None:
        now = time.monotonic()
        cutoff = now - window_seconds
        full_key = f"{bucket}:{key}"
        with self._lock:
            q = self._hits[full_key]
            while q and q[0] <= cutoff:
                q.popleft()
            if len(q) >= limit:
                retry_after = max(1, int(window_seconds - (now - q[0])))
                mins = max(1, (retry_after + 59) // 60)
                raise HTTPException(
                    status_code=status.HTTP_429_TOO_MANY_REQUESTS,
                    detail=f"Too many requests. Please wait ~{mins} minute(s) before trying again.",
                    headers={"Retry-After": str(retry_after)},
                )
            q.append(now)


rate_limiter = RateLimiter()


# ---------------------------------------------------------------------------
# Cookies & CSRF helpers
# ---------------------------------------------------------------------------
def set_auth_cookies(
    response: Response,
    access_token: str,
    refresh_token: str,
    csrf_token: Optional[str] = None,
) -> str:
    """Attach httpOnly access & refresh cookies plus readable double-submit CSRF cookie."""
    csrf = csrf_token or generate_token(24)

    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
        max_age=ACCESS_TOKEN_MINUTES * 60,
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        httponly=True,
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/api/auth",
        max_age=REFRESH_TOKEN_DAYS * 86400,
    )
    response.set_cookie(
        key=CSRF_COOKIE_NAME,
        value=csrf,
        httponly=False,  # readable by frontend to mirror in X-CSRF-Token header
        secure=COOKIE_SECURE,
        samesite="lax",
        path="/",
        max_age=REFRESH_TOKEN_DAYS * 86400,
    )
    response.headers[CSRF_HEADER_NAME] = csrf
    return csrf


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(ACCESS_COOKIE_NAME, path="/", samesite="lax")
    response.delete_cookie(REFRESH_COOKIE_NAME, path="/api/auth", samesite="lax")
    response.delete_cookie(CSRF_COOKIE_NAME, path="/", samesite="lax")
