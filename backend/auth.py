"""JWT access token creation/verification and FastAPI auth dependencies."""

from __future__ import annotations

from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt
from fastapi import Depends, HTTPException, Request, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from sqlalchemy.orm import Session

from config import ACCESS_TOKEN_MINUTES, ALGORITHM, JWT_SECRET
from database import get_db
from models import User, UserSession, UserStatus
from security import (
    ACCESS_COOKIE_NAME,
    hash_password,  # re-exported for backwards compatibility
    needs_password_rehash,
    utcnow_naive,
    verify_password,  # re-exported for backwards compatibility
)

security = HTTPBearer(auto_error=False)


def create_access_token(
    user_id: int,
    session_id: Optional[int] = None,
    role: str = "user",
) -> str:
    now = datetime.now(timezone.utc)
    expire = now + timedelta(minutes=ACCESS_TOKEN_MINUTES)
    payload = {
        "sub": str(user_id),
        "role": role,
        "iat": now,
        "exp": expire,
    }
    if session_id is not None:
        payload["sid"] = session_id
    return jwt.encode(payload, JWT_SECRET, algorithm=ALGORITHM)


def decode_access_token_claims(token: str) -> Optional[dict]:
    try:
        payload = jwt.decode(token, JWT_SECRET, algorithms=[ALGORITHM])
        user_id = int(payload.get("sub"))
        sid = payload.get("sid")
        return {
            "user_id": user_id,
            "session_id": int(sid) if sid is not None else None,
            "role": payload.get("role", "user"),
        }
    except (jwt.PyJWTError, TypeError, ValueError):
        return None


def decode_access_token(token: str) -> Optional[int]:
    claims = decode_access_token_claims(token)
    return claims["user_id"] if claims else None


def _extract_raw_token(
    request: Optional[Request],
    credentials: Optional[HTTPAuthorizationCredentials],
) -> Optional[str]:
    if credentials is not None and credentials.credentials:
        return credentials.credentials
    if request is not None:
        cookie_tok = request.cookies.get(ACCESS_COOKIE_NAME)
        if cookie_tok:
            return cookie_tok
    return None


def _resolve_user_and_session(
    raw_token: Optional[str], db: Session
) -> tuple[Optional[User], Optional[UserSession], str]:
    if not raw_token:
        return None, None, "Not authenticated"
    claims = decode_access_token_claims(raw_token)
    if claims is None:
        return None, None, "Invalid or expired token"

    user = db.get(User, claims["user_id"])
    if user is None:
        return None, None, "User not found"

    st = db.query(UserStatus).filter(UserStatus.user_id == user.id).first()
    if st is not None and st.status in ("banned", "suspended"):
        return None, None, "Account suspended or banned"

    sid = claims.get("session_id")
    session_obj: Optional[UserSession] = None
    if sid is not None:
        session_obj = db.get(UserSession, sid)
        now = utcnow_naive()
        if (
            session_obj is None
            or session_obj.user_id != user.id
            or session_obj.revoked_at is not None
            or session_obj.expires_at < now
        ):
            return None, None, "Session revoked or expired"

    return user, session_obj, ""


def get_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: Session = Depends(get_db),
) -> User:
    raw = _extract_raw_token(request, credentials)
    user, _sess, err = _resolve_user_and_session(raw, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=err or "Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


def get_current_session(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: Session = Depends(get_db),
) -> tuple[User, Optional[UserSession]]:
    raw = _extract_raw_token(request, credentials)
    user, sess, err = _resolve_user_and_session(raw, db)
    if user is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail=err or "Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user, sess


def get_optional_current_user(
    request: Request,
    credentials: HTTPAuthorizationCredentials | None = Depends(security),
    db: Session = Depends(get_db),
) -> Optional[User]:
    raw = _extract_raw_token(request, credentials)
    if not raw:
        return None
    user, _sess, _err = _resolve_user_and_session(raw, db)
    return user


def require_admin(current_user: User = Depends(get_current_user)) -> User:
    if not (current_user.is_admin or getattr(current_user, "role", "user") == "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="Admin privileges required",
        )
    return current_user
