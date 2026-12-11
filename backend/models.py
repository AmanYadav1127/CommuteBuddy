"""Database models for CommuteBuddy (multi-college enabled)."""

from datetime import datetime, timezone

from sqlalchemy import (
    Boolean,
    Column,
    DateTime,
    Float,
    ForeignKey,
    Integer,
    String,
    Text,
)
from sqlalchemy.orm import relationship

from database import Base


def utcnow_naive() -> datetime:
    """Return naive UTC datetime compatible with both SQLite and MySQL."""
    return datetime.now(timezone.utc).replace(tzinfo=None)


class College(Base):
    __tablename__ = "colleges"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    short_name = Column(String, nullable=False)
    city = Column(String, default="Bengaluru", nullable=False)
    area = Column(String, default="Bengaluru")
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    email_domains = Column(Text, default="[]", nullable=False)  # JSON list of domains
    usn_code = Column(String, nullable=True)
    usn_pattern = Column(String, nullable=True)
    logo_url = Column(String, nullable=True)
    is_active = Column(Boolean, default=True, nullable=False)
    source = Column(String, default="seed estimate - verify", nullable=False)
    last_verified = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class User(Base):
    __tablename__ = "users"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, nullable=False)
    email = Column(String, unique=True, index=True, nullable=False)
    password_hash = Column(String, nullable=False)

    # Multi-college profile
    college_id = Column(Integer, ForeignKey("colleges.id"), nullable=True, index=True)
    college = Column(String, nullable=False)
    usn = Column(String, nullable=True)
    admission_year = Column(Integer, nullable=True)
    branch = Column(String, default="CS")
    semester = Column(Integer, default=1)
    home_area = Column(String, nullable=False)
    usual_departure = Column(String, default="08:30")  # "HH:MM" 24h

    # Safety / trust / verification / roles
    preferred_gender = Column(String, nullable=True)  # "male" | "female" | "any"
    phone = Column(String, nullable=True)
    phone_visible = Column(Boolean, default=False)
    emergency_contact = Column(String, nullable=True)
    verified = Column(Boolean, default=False)
    verification_status = Column(String, default="unverified")  # verified_college | unverified | unverified_pending_college
    is_admin = Column(Boolean, default=False)
    role = Column(String(32), default="user")  # "user" | "admin"
    is_demo = Column(Boolean, default=False)
    failed_login_attempts = Column(Integer, default=0)
    locked_until = Column(DateTime, nullable=True)

    # Driver / Driving Licence verification
    has_vehicle = Column(Boolean, default=False, nullable=False)
    dl_verified = Column(Boolean, default=False, nullable=False)
    dl_verification_status = Column(String(32), default="none", nullable=False)  # none | pending | verified | invalid | expired
    dl_masked = Column(String(32), nullable=True)
    dl_identifier_hash = Column(String(128), nullable=True)
    dl_expiry_date = Column(String(16), nullable=True)  # YYYY-MM-DD
    dl_verified_at = Column(DateTime, nullable=True)
    dl_provider_ref = Column(String(128), nullable=True)

    created_at = Column(DateTime, default=utcnow_naive)

    college_obj = relationship("College")
    sent_requests = relationship(
        "CarpoolRequest",
        foreign_keys="CarpoolRequest.from_user_id",
        back_populates="from_user",
    )
    received_requests = relationship(
        "CarpoolRequest",
        foreign_keys="CarpoolRequest.to_user_id",
        back_populates="to_user",
    )
    trips = relationship("Trip", back_populates="user", cascade="all, delete-orphan")


class OtpCode(Base):
    """Hashed, single-use OTP verification codes for signup & password reset."""

    __tablename__ = "otp_codes"

    id = Column(Integer, primary_key=True, index=True)
    email = Column(String, index=True, nullable=False)
    code = Column(String, default="", nullable=False)  # kept empty; code_hash stores SHA-256
    code_hash = Column(String(128), nullable=True)
    purpose = Column(String(32), default="signup")  # "signup" | "reset"
    attempts = Column(Integer, default=0)
    expires_at = Column(DateTime, nullable=False)
    used = Column(Boolean, default=False)
    created_at = Column(DateTime, default=utcnow_naive)


class UserSession(Base):
    """Server-side tracked sessions storing SHA-256 hashed refresh tokens for rotation & instant logout."""

    __tablename__ = "sessions"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    family_id = Column(String(64), nullable=False, index=True)
    token_hash = Column(String(128), nullable=False, index=True)
    user_agent = Column(String(255), nullable=True)
    ip = Column(String(64), nullable=True)
    created_at = Column(DateTime, default=utcnow_naive)
    last_used_at = Column(DateTime, default=utcnow_naive)
    expires_at = Column(DateTime, nullable=False)
    revoked_at = Column(DateTime, nullable=True)
    replaced_by = Column(Integer, ForeignKey("sessions.id"), nullable=True)


class AuditLog(Base):
    """Security audit trail for auth, password changes, role changes, and college approvals."""

    __tablename__ = "audit_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    action = Column(String(64), nullable=False, index=True)
    ip = Column(String(64), nullable=True)
    user_agent = Column(String(255), nullable=True)
    details = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utcnow_naive)


class UserBlock(Base):
    """Blocked users (excluded from matches and requests)."""

    __tablename__ = "user_blocks"

    id = Column(Integer, primary_key=True, index=True)
    blocker_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    blocked_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    created_at = Column(DateTime, default=datetime.utcnow)


class UserReport(Base):
    """Safety reports submitted by students from a ride card, chat, or profile card."""

    __tablename__ = "user_reports"

    id = Column(Integer, primary_key=True, index=True)
    reporter_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    reported_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    reason = Column(String(64), nullable=False, index=True)
    details = Column(Text, nullable=True)
    source_type = Column(String(24), default="profile", nullable=False)  # ride | chat | profile
    trip_id = Column(Integer, ForeignKey("trips.id"), nullable=True, index=True)
    chat_id = Column(Integer, ForeignKey("chats.id"), nullable=True, index=True)
    status = Column(String(24), default="new", nullable=False, index=True)  # new | reviewed | dismissed | action_taken
    reviewed_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    admin_note = Column(Text, nullable=True)
    reset_by_unban_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow_naive, index=True)


class UserStatus(Base):
    """Account moderation status (active, warned, suspended, banned) tracked per user."""

    __tablename__ = "user_statuses"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), unique=True, nullable=False, index=True)
    status = Column(String(24), default="active", nullable=False, index=True)  # active | warned | suspended | banned
    ban_type = Column(String(24), nullable=True)  # auto | manual | None
    ban_reason_category = Column(String(64), nullable=True)
    ban_note = Column(Text, nullable=True)
    banned_at = Column(DateTime, nullable=True)
    banned_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    needs_admin_review = Column(Boolean, default=False, nullable=False)
    confirmed_at = Column(DateTime, nullable=True)
    unbanned_at = Column(DateTime, nullable=True)
    unbanned_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    updated_at = Column(DateTime, default=utcnow_naive, nullable=False)


class UserWarning(Base):
    """Warnings issued automatically at threshold or manually by an admin."""

    __tablename__ = "user_warnings"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    source = Column(String(24), default="auto", nullable=False)  # auto | admin
    reason = Column(String(120), nullable=True)
    message = Column(Text, nullable=False)
    issued_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    report_count_snapshot = Column(Integer, default=0, nullable=False)
    seen_at = Column(DateTime, nullable=True)
    acknowledged_at = Column(DateTime, nullable=True)
    reset_by_unban_at = Column(DateTime, nullable=True)
    created_at = Column(DateTime, default=utcnow_naive, nullable=False)


class AdminAction(Base):
    """Moderator decision history on reports, warnings, suspensions, and bans."""

    __tablename__ = "admin_actions"

    id = Column(Integer, primary_key=True, index=True)
    admin_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    target_user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    report_id = Column(Integer, ForeignKey("user_reports.id"), nullable=True, index=True)
    action = Column(String(48), nullable=False, index=True)
    note = Column(Text, nullable=False)
    created_at = Column(DateTime, default=utcnow_naive, nullable=False)


class UserNotice(Base):
    """In-app safety notices (e.g., ride cancelled after host ban, account ban notice)."""

    __tablename__ = "user_notices"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    kind = Column(String(48), nullable=False, index=True)
    title = Column(String(140), nullable=False)
    message = Column(Text, nullable=False)
    is_read = Column(Boolean, default=False, nullable=False)
    created_at = Column(DateTime, default=utcnow_naive, nullable=False)


class Area(Base):
    __tablename__ = "areas"

    id = Column(Integer, primary_key=True, index=True)
    name = Column(String, unique=True, index=True, nullable=False)
    lat = Column(Float, nullable=False)
    lng = Column(Float, nullable=False)
    corridor = Column(String, nullable=True)
    has_metro = Column(Boolean, default=False)


class DistanceCache(Base):
    """Cached OSRM / fallback road distances and base durations (college-scoped)."""

    __tablename__ = "distance_cache"

    id = Column(Integer, primary_key=True, index=True)
    college_id = Column(Integer, ForeignKey("colleges.id"), nullable=True, index=True)
    origin_key = Column(String, index=True, nullable=False)
    dest_key = Column(String, index=True, nullable=False)
    distance_km = Column(Float, nullable=False)
    duration_min = Column(Float, nullable=False)
    source = Column(String, nullable=False)  # "osrm" | "haversine_fallback"
    created_at = Column(DateTime, default=datetime.utcnow)


class Trip(Base):
    """Recurring or single student commute trip used for route matching."""

    __tablename__ = "trips"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    college_id = Column(Integer, ForeignKey("colleges.id"), nullable=True, index=True)
    pickup_area = Column(String, nullable=False)
    pickup_lat = Column(Float, nullable=False)
    pickup_lng = Column(Float, nullable=False)
    drop_area = Column(String, nullable=False)
    drop_lat = Column(Float, nullable=False)
    drop_lng = Column(Float, nullable=False)
    departure_time = Column(String, nullable=False)  # "HH:MM"
    days_of_week = Column(String, default="Mon,Tue,Wed,Thu,Fri")
    is_recurring = Column(Boolean, default=False)
    ride_date = Column(String, nullable=True, index=True)  # "YYYY-MM-DD" for single-day
    start_date = Column(String, nullable=True, index=True)  # "YYYY-MM-DD" for repeating
    end_date = Column(String, nullable=True, index=True)  # "YYYY-MM-DD" for repeating
    excluded_dates = Column(Text, default="")  # CSV of cancelled occurrences "YYYY-MM-DD,..."
    role = Column(String, default="rider")  # "rider" | "driver"
    vehicle_type = Column(String, nullable=True)  # "car" | "bike" | "cab" | "auto" | "bus" | "metro"
    seats_available = Column(Integer, default=1)
    fuel_cost = Column(Float, nullable=True)
    is_active = Column(Boolean, default=True)
    created_at = Column(DateTime, default=datetime.utcnow)

    user = relationship("User", back_populates="trips")


class CommuteLog(Base):
    """A real trip logged by a user, used to build the hourly profile."""

    __tablename__ = "commute_logs"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    college_id = Column(Integer, ForeignKey("colleges.id"), nullable=True, index=True)
    origin_area = Column(String, nullable=False)
    destination_area = Column(String, nullable=False)
    departure_time = Column(String, nullable=False)  # "HH:MM"
    arrival_time = Column(String, nullable=True)     # "HH:MM"
    travel_minutes = Column(Float, nullable=False)
    mode = Column(String, default="bus")
    cost = Column(Float, default=0.0)
    created_at = Column(DateTime, default=datetime.utcnow)


class CarpoolRequest(Base):
    __tablename__ = "carpool_requests"

    id = Column(Integer, primary_key=True, index=True)
    college_id = Column(Integer, ForeignKey("colleges.id"), nullable=True, index=True)
    from_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    to_user_id = Column(Integer, ForeignKey("users.id"), nullable=False)
    trip_id = Column(Integer, ForeignKey("trips.id"), nullable=True)
    ride_date = Column(String, nullable=True, index=True)  # "YYYY-MM-DD" per-date request
    status = Column(String, default="pending")  # pending | accepted | declined | cancelled
    message = Column(String, nullable=True)
    created_at = Column(DateTime, default=datetime.utcnow)
    responded_at = Column(DateTime, nullable=True)

    from_user = relationship(
        "User", foreign_keys=[from_user_id], back_populates="sent_requests"
    )
    to_user = relationship(
        "User", foreign_keys=[to_user_id], back_populates="received_requests"
    )
    trip = relationship("Trip")


class DriverVerification(Base):
    """Audit and state record for HyperVerge Driving Licence verifications."""

    __tablename__ = "driver_verifications"

    id = Column(Integer, primary_key=True, index=True)
    user_id = Column(Integer, ForeignKey("users.id"), nullable=True, index=True)
    has_vehicle = Column(Boolean, default=True, nullable=False)
    verification_status = Column(String(32), default="pending", nullable=False)  # verified | invalid | expired | unavailable
    dl_identifier_hash = Column(String(128), nullable=False, index=True)
    dl_masked = Column(String(32), nullable=True)
    expiry_date = Column(String(16), nullable=True)  # YYYY-MM-DD
    verified_at = Column(DateTime, nullable=True)
    provider_reference = Column(String(128), nullable=True)
    verification_token_jti = Column(String(64), nullable=True, index=True)
    dl_image_path = Column(String(255), nullable=True)
    reviewed_by_admin_id = Column(Integer, ForeignKey("users.id"), nullable=True)
    reviewed_at = Column(DateTime, nullable=True)
    review_notes = Column(String(255), nullable=True)
    created_at = Column(DateTime, default=utcnow_naive)


class Chat(Base):
    """Direct 1-to-1 ride chat created once a ride request is accepted."""

    __tablename__ = "chats"

    id = Column(Integer, primary_key=True, index=True)
    ride_id = Column(Integer, ForeignKey("trips.id"), nullable=True, index=True)
    publisher_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    rider_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    college_id = Column(Integer, ForeignKey("colleges.id"), nullable=True, index=True)
    ride_date = Column(String, nullable=True, index=True)  # "YYYY-MM-DD"
    accepted_dates = Column(Text, default="")  # CSV of accepted dates on repeating series
    is_recurring = Column(Boolean, default=False)
    status = Column(String, default="active")  # active | read_only | cancelled | blocked | archived
    readonly_reason = Column(String, nullable=True)
    created_at = Column(DateTime, default=utcnow_naive)
    updated_at = Column(DateTime, default=utcnow_naive)

    ride = relationship("Trip")
    publisher = relationship("User", foreign_keys=[publisher_id])
    rider = relationship("User", foreign_keys=[rider_id])
    messages = relationship(
        "ChatMessage", back_populates="chat", cascade="all, delete-orphan"
    )


class ChatMessage(Base):
    """Text-only message inside an accepted ride chat."""

    __tablename__ = "chat_messages"

    id = Column(Integer, primary_key=True, index=True)
    chat_id = Column(Integer, ForeignKey("chats.id"), nullable=False, index=True)
    sender_id = Column(Integer, ForeignKey("users.id"), nullable=False, index=True)
    ride_date = Column(String, nullable=True)  # Date context on repeating ride messages
    body = Column(Text, nullable=False)
    created_at = Column(DateTime, default=utcnow_naive, index=True)
    is_read = Column(Boolean, default=False, index=True)

    chat = relationship("Chat", back_populates="messages")
    sender = relationship("User", foreign_keys=[sender_id])
