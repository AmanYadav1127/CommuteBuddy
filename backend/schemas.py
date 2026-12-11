"""Pydantic request / response schemas (the API contract)."""

from datetime import date as Date
from datetime import datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, ConfigDict, EmailStr, Field


# ---------------------------------------------------------------------------
# Colleges & Admin
# ---------------------------------------------------------------------------
class CollegeOut(BaseModel):
    id: int
    name: str
    short_name: str
    city: str
    area: Optional[str] = None
    lat: float
    lng: float
    email_domains: List[str] = []
    usn_code: Optional[str] = None
    usn_pattern: Optional[str] = None
    logo_url: Optional[str] = None
    is_active: bool = True
    source: str
    last_verified: Optional[str] = None
    student_count: int = 0
    common_areas: List[str] = []


class AddCollegePayload(BaseModel):
    name: str = Field(min_length=3, max_length=120)
    short_name: Optional[str] = Field(default=None, max_length=24)
    city: str = "Bengaluru"
    area: Optional[str] = None
    lat: float = Field(ge=-90, le=90)
    lng: float = Field(ge=-180, le=180)
    email_domain: Optional[str] = None


class AdminCollegeUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=120)
    short_name: Optional[str] = Field(default=None, min_length=1, max_length=24)
    city: Optional[str] = Field(default=None, max_length=80)
    area: Optional[str] = Field(default=None, max_length=120)
    lat: Optional[float] = Field(default=None, ge=-90, le=90)
    lng: Optional[float] = Field(default=None, ge=-180, le=180)
    email_domains: Optional[List[str]] = None
    usn_code: Optional[str] = Field(default=None, max_length=16)
    usn_pattern: Optional[str] = Field(default=None, max_length=200)
    is_active: Optional[bool] = None
    source: Optional[str] = Field(default=None, max_length=200)
    last_verified: Optional[str] = Field(default=None, max_length=32)


class AdminMergePayload(BaseModel):
    target_college_id: int


class AdminUserOut(BaseModel):
    id: int
    name: str
    email: str
    usn: Optional[str] = None
    college_id: Optional[int] = None
    college: str
    college_short_name: Optional[str] = None
    branch: str
    semester: int
    home_area: str
    role: str = "user"
    is_admin: bool = False
    verified: bool = False
    is_demo: bool = False
    failed_login_attempts: int = 0
    is_locked: bool = False
    account_status: str = "active"
    ban_type: Optional[str] = None
    created_at: Optional[datetime] = None


# ---------------------------------------------------------------------------
# Auth, OTP & profile
# ---------------------------------------------------------------------------
class OtpRequest(BaseModel):
    email: EmailStr


class OtpResponse(BaseModel):
    email: str
    message: str
    expires_in_minutes: int
    dev_otp: Optional[str] = None
    parsed: dict


class SignupRequest(BaseModel):
    name: str = Field(min_length=2, max_length=80)
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)
    otp_code: Optional[str] = Field(default=None, max_length=10)
    branch: Optional[str] = Field(default=None, max_length=16)
    semester: Optional[int] = Field(default=None, ge=1, le=8)
    home_area: str = Field(min_length=2, max_length=100)
    usual_departure: str = Field(default="08:30", pattern=r"^\d{2}:\d{2}$")
    college_id: Optional[int] = Field(default=None, ge=1)
    college: Optional[str] = Field(default=None, max_length=120)
    new_college: Optional[AddCollegePayload] = None
    preferred_gender: Optional[Literal["any", "male", "female"]] = "any"
    phone: Optional[str] = Field(default=None, max_length=24)
    phone_visible: bool = False
    emergency_contact: Optional[str] = Field(default=None, max_length=40)
    has_vehicle: bool = False
    dl_verification_token: Optional[str] = None
    dl_pending_review_token: Optional[str] = None


class DlVerifyRequest(BaseModel):
    dl_number: str = Field(min_length=8, max_length=32)
    dob: str = Field(min_length=8, max_length=16)
    consent: bool = False


class DlVerifyResponse(BaseModel):
    verified: bool
    status: str  # verified | pending_review | invalid | expired | unavailable | rejected
    code: str
    message: str
    dl_masked: Optional[str] = None
    expiry_date: Optional[str] = None
    verification_token: Optional[str] = None
    pending_review_token: Optional[str] = None


class AdminDlReviewDecision(BaseModel):
    decision: Literal["approve", "reject"]
    notes: Optional[str] = Field(default=None, max_length=255)


class AdminDlVerificationOut(BaseModel):
    id: int
    user_id: Optional[int] = None
    user_name: Optional[str] = None
    user_email: Optional[str] = None
    college_id: Optional[int] = None
    college: Optional[str] = None
    verification_status: str
    dl_masked: Optional[str] = None
    expiry_date: Optional[str] = None
    has_image: bool = False
    created_at: Optional[datetime] = None
    reviewed_at: Optional[datetime] = None
    review_notes: Optional[str] = None


class LoginRequest(BaseModel):
    email: EmailStr
    password: str = Field(min_length=1, max_length=128)


class ChangePasswordRequest(BaseModel):
    current_password: str = Field(min_length=1, max_length=128)
    new_password: str = Field(min_length=1, max_length=128)


class ForgotPasswordRequest(BaseModel):
    email: EmailStr


class ResetPasswordRequest(BaseModel):
    email: EmailStr
    otp_code: str = Field(min_length=4, max_length=10)
    new_password: str = Field(min_length=1, max_length=128)


class UserUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=2, max_length=80)
    branch: Optional[str] = Field(default=None, min_length=1, max_length=16)
    semester: Optional[int] = Field(default=None, ge=1, le=8)
    home_area: Optional[str] = Field(default=None, min_length=2, max_length=100)
    usual_departure: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    preferred_gender: Optional[Literal["any", "male", "female"]] = None
    phone: Optional[str] = Field(default=None, max_length=24)
    phone_visible: Optional[bool] = None
    emergency_contact: Optional[str] = Field(default=None, max_length=40)


class UserOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    email: str
    college_id: Optional[int] = None
    college: str
    college_short_name: Optional[str] = None
    usn: Optional[str] = None
    admission_year: Optional[int] = None
    branch: str
    semester: int
    home_area: str
    usual_departure: str
    preferred_gender: Optional[str] = None
    phone: Optional[str] = None
    phone_visible: bool = False
    emergency_contact: Optional[str] = None
    verified: bool = False
    verification_status: str = "unverified"
    is_admin: bool = False
    role: str = "user"
    is_demo: bool = False
    has_vehicle: bool = False
    dl_verified: bool = False
    dl_verification_status: str = "none"
    dl_masked: Optional[str] = None
    dl_expiry_date: Optional[str] = None
    can_publish_rides: bool = False


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    csrf_token: Optional[str] = None
    user: UserOut


class SessionOut(BaseModel):
    id: int
    user_agent: str
    ip: str
    created_at: datetime
    last_used_at: datetime
    expires_at: datetime
    is_current: bool = False


class AuditLogOut(BaseModel):
    id: int
    user_id: Optional[int] = None
    action: str
    ip: Optional[str] = None
    user_agent: Optional[str] = None
    details: Optional[str] = None
    created_at: datetime


# ---------------------------------------------------------------------------
# Safety (Report / Block / Warnings / Admin Moderation)
# ---------------------------------------------------------------------------
class BlockRequest(BaseModel):
    user_id: int


class ReportRequest(BaseModel):
    user_id: int
    reason: str = Field(min_length=2, max_length=64)
    details: Optional[str] = Field(default=None, max_length=1000)
    source_type: Literal["ride", "chat", "profile"] = "profile"
    trip_id: Optional[int] = Field(default=None, ge=1)
    chat_id: Optional[int] = Field(default=None, ge=1)


class UserWarningOut(BaseModel):
    id: int
    source: str
    reason: Optional[str] = None
    message: str
    report_count_snapshot: int = 0
    seen_at: Optional[datetime] = None
    acknowledged_at: Optional[datetime] = None
    created_at: datetime


class UserNoticeOut(BaseModel):
    id: int
    kind: str
    title: str
    message: str
    is_read: bool = False
    created_at: datetime


class AdminActionNotePayload(BaseModel):
    note: str = Field(min_length=2, max_length=500)


class AdminWarnPayload(BaseModel):
    note: str = Field(min_length=2, max_length=500)
    reason: Optional[str] = Field(default=None, max_length=64)
    report_id: Optional[int] = Field(default=None, ge=1)


class AdminBanPayload(BaseModel):
    reason_category: str = Field(min_length=2, max_length=64)
    note: str = Field(min_length=2, max_length=500)
    report_id: Optional[int] = Field(default=None, ge=1)


class AdminReportRowOut(BaseModel):
    id: int
    reported_user_id: int
    reported_user_name: str
    reported_user_email: str
    reporter_id: int
    reporter_name: str
    reporter_email: str
    reason: str
    details: Optional[str] = None
    source_type: str = "profile"
    trip_id: Optional[int] = None
    chat_id: Optional[int] = None
    source_label: str = "Profile"
    status: str = "new"
    admin_note: Optional[str] = None
    reviewed_at: Optional[datetime] = None
    reset_by_unban_at: Optional[datetime] = None
    created_at: datetime


class AdminActionHistoryOut(BaseModel):
    id: int
    admin_id: Optional[int] = None
    admin_name: str
    target_user_id: int
    report_id: Optional[int] = None
    action: str
    note: str
    created_at: datetime


class AdminReportedUserGroupOut(BaseModel):
    reported_user_id: int
    reported_user_name: str
    reported_user_email: str
    reported_user_college: str
    account_status: str = "active"
    ban_type: Optional[str] = None
    ban_reason_category: Optional[str] = None
    ban_note: Optional[str] = None
    needs_admin_review: bool = False
    auto_banned: bool = False
    banned_at: Optional[datetime] = None
    total_reports: int = 0
    unique_reporters: int = 0
    active_reports: int = 0
    active_unique_reporters: int = 0
    new_reports_count: int = 0
    latest_report_at: datetime
    reports: List[AdminReportRowOut] = []
    recent_actions: List[AdminActionHistoryOut] = []


class AdminReportsResponse(BaseModel):
    warning_threshold: int
    auto_ban_threshold: int
    report_expiry_days: int
    new_reports_count: int
    auto_banned_review_count: int
    total_matching_reports: int
    groups: List[AdminReportedUserGroupOut] = []


# ---------------------------------------------------------------------------
# Areas
# ---------------------------------------------------------------------------
class AreaOut(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: int
    name: str
    lat: float
    lng: float
    corridor: Optional[str] = None
    has_metro: bool
    pincode: Optional[str] = None
    aliases: List[str] = []


# ---------------------------------------------------------------------------
# Trips
# ---------------------------------------------------------------------------
class TripCreate(BaseModel):
    pickup_area: str = Field(min_length=2, max_length=120)
    pickup_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    pickup_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    drop_area: Optional[str] = Field(default=None, max_length=120)
    drop_lat: Optional[float] = Field(default=None, ge=-90, le=90)
    drop_lng: Optional[float] = Field(default=None, ge=-180, le=180)
    departure_time: str = Field(default="08:30", pattern=r"^\d{2}:\d{2}$")
    days_of_week: List[str] = ["Mon", "Tue", "Wed", "Thu", "Fri"]
    repeat_mode: Literal["single", "daily", "weekdays"] = "single"
    ride_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    start_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    end_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    role: Literal["rider", "driver"] = "rider"
    vehicle_type: Optional[Literal["car", "bike", "cab", "auto", "bus", "metro"]] = None
    seats_available: int = Field(default=1, ge=1, le=6)
    fuel_cost: Optional[float] = Field(default=None, ge=0, le=5000)


class TripUpdate(BaseModel):
    pickup_area: Optional[str] = Field(default=None, min_length=2, max_length=120)
    drop_area: Optional[str] = Field(default=None, max_length=120)
    departure_time: Optional[str] = Field(default=None, pattern=r"^\d{2}:\d{2}$")
    vehicle_type: Optional[Literal["car", "bike", "cab", "auto", "bus", "metro"]] = None
    seats_available: Optional[int] = Field(default=None, ge=1, le=6)
    fuel_cost: Optional[float] = Field(default=None, ge=0, le=5000)
    is_active: Optional[bool] = None


class TripOut(BaseModel):
    id: int
    user_id: int
    college_id: Optional[int] = None
    pickup_area: str
    pickup_lat: float
    pickup_lng: float
    drop_area: str
    drop_lat: float
    drop_lng: float
    departure_time: str
    days_of_week: List[str]
    is_recurring: bool = False
    ride_date: Optional[str] = None
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    excluded_dates: List[str] = []
    role: str = "rider"
    vehicle_type: Optional[str] = None
    seats_available: int = 1
    fuel_cost: Optional[float] = None
    is_active: bool
    created_at: datetime


class PublishedTripInSentOut(BaseModel):
    trip_id: int
    pickup_area: str
    drop_area: str
    route_key: str
    date: str
    ride_date: Optional[str] = None
    is_recurring: bool = False
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    excluded_dates: List[str] = []
    departure_time: str
    days_of_week: List[str]
    seats_available: int
    role: str = "rider"
    vehicle_type: Optional[str] = None
    fuel_cost: Optional[float] = None
    status: Literal["open", "accepted", "rejected", "cancelled"] = "open"
    incoming_count: int = 0
    accepted_count: int = 0
    created_at: datetime


class FareBreakdownRow(BaseModel):
    people: int
    per_person: int
    rounded: bool = False
    is_current: bool = False
    is_full: bool = False


class FareBreakdownOut(BaseModel):
    total_fare: int
    max_people: int
    confirmed_people: int
    best_case_per_person: int
    current_per_person: int
    any_rounded: bool = False
    share_note: str
    rounding_note: Optional[str] = None
    rows: List[FareBreakdownRow] = []


class PublishedRideOut(BaseModel):
    trip_id: int
    user_id: int
    publisher_name: str
    college_id: Optional[int] = None
    college: str
    college_short_name: Optional[str] = None
    is_other_college: bool = False
    branch: str
    semester: int
    verified: bool = False
    pickup_area: str
    drop_area: str
    route_key: str
    departure_time: str
    days_of_week: List[str]
    is_today: bool = True
    ride_date: Optional[str] = None
    is_recurring: bool = False
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    excluded_dates: List[str] = []
    role: str = "driver"
    vehicle_type: Optional[str] = None
    seats_available: int = 1
    fuel_cost: Optional[float] = None
    cost_split: int = 0
    total_fare: int = 0
    max_people: int = 1
    confirmed_people: int = 1
    fare_badge: str = "Estimate"
    fare_source: Optional[str] = None
    fare_breakdown: Optional["FareBreakdownOut"] = None
    request_status: str = "none"
    partner_phone: Optional[str] = None
    matches_user_origin: bool = False
    is_demo: bool = False
    chat_id: Optional[int] = None
    created_at: Optional[datetime] = None


class RouteGroupOut(BaseModel):
    route_key: str
    pickup_area: str
    drop_area: str
    count: int
    rides: List[PublishedRideOut]


class PublishedRidesResponse(BaseModel):
    destination: str
    today_day: str
    total_rides: int
    rides: List[PublishedRideOut]
    grouped_routes: List[RouteGroupOut]


# ---------------------------------------------------------------------------
# Route planner
# ---------------------------------------------------------------------------
class RouteCompareRequest(BaseModel):
    home_area: str
    destination_area: Optional[str] = None
    college_id: Optional[int] = None
    departure_time: str = "08:30"
    weekday: Optional[int] = None
    rain: bool = False


class RouteOption(BaseModel):
    mode: str
    label: str
    category: str = "solo"  # "shared" | "solo"
    time_minutes: int
    cost: int
    per_rider_cost: int = 0
    max_riders: int = 1
    shared_riders: int = 1
    distance_km: float
    available: bool = True
    best_for: List[str] = []
    notes: str = ""
    travel_together_note: Optional[str] = None
    data_badge: str = "Estimate"
    source: str = "placeholder estimate - verify"
    fare_breakdown: Optional[FareBreakdownOut] = None


class RouteCompareResponse(BaseModel):
    home_area: str
    college: str
    college_id: Optional[int] = None
    destination_area: str
    departure_time: str
    weekday: int
    rain: bool
    distance_km: float
    distance_source: str = "haversine_fallback"
    osrm_base_minutes: Optional[float] = None
    traffic_multiplier: float
    options: List[RouteOption]
    recommended_mode: str
    ride_limits: dict = {}
    transit_info: dict = {}
    data_badges: dict = {}
    disclaimer: str


# ---------------------------------------------------------------------------
# Carpool matches
# ---------------------------------------------------------------------------
class MatchOut(BaseModel):
    user_id: int
    trip_id: Optional[int] = None
    display_name: str
    college_id: Optional[int] = None
    college: str
    college_short_name: Optional[str] = None
    is_other_college: bool = False
    branch: str
    semester: int
    home_area: str
    drop_area: str
    departure_time: str
    ride_date: Optional[str] = None
    is_recurring: bool = False
    start_date: Optional[str] = None
    end_date: Optional[str] = None
    distance_km: float
    pickup_km: float
    drop_km: float
    time_diff_min: int
    match_score: int
    cluster_id: int
    verified: bool
    verification_status: str = "unverified"
    phone: Optional[str] = None
    cost_split: int
    cab_total: int
    seats: int
    max_people: int = 1
    confirmed_people: int = 1
    fare_badge: str = "Estimate"
    fare_source: Optional[str] = None
    fare_breakdown: Optional[FareBreakdownOut] = None
    role: str = "rider"
    vehicle_type: Optional[str] = None
    seats_available: int = 1
    fuel_cost: Optional[float] = None
    has_pending_request: bool = False
    request_status: str = "none"
    chat_id: Optional[int] = None


class MatchResponse(BaseModel):
    count: int
    cluster_count: int
    time_window_min: int
    pickup_radius_km: float = 2.0
    drop_radius_km: float = 2.0
    cross_college: bool = False
    cab_total: int
    per_person_cost: int
    seats: int = 1
    matches: List[MatchOut]
    my_cluster: int
    viewer_verified: bool = True


# ---------------------------------------------------------------------------
# Carpool requests
# ---------------------------------------------------------------------------
class RequestCreate(BaseModel):
    to_user_id: int
    trip_id: Optional[int] = None
    ride_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")
    allow_cross_college: bool = False
    allow_unverified: bool = False
    message: Optional[str] = Field(default=None, max_length=500)


class RequestBroadcastCreate(BaseModel):
    window: int = Field(default=20, ge=5, le=60)
    cross_college: bool = False
    include_unverified: bool = False
    message: Optional[str] = Field(default=None, max_length=500)


class RequestBroadcastResponse(BaseModel):
    sent_count: int
    skipped_count: int
    requests: List["RequestOut"]


class RequestRespond(BaseModel):
    status: str


class RequestOut(BaseModel):
    id: int
    college_id: Optional[int] = None
    from_user_id: int
    to_user_id: int
    trip_id: Optional[int] = None
    from_name: str
    to_name: str
    from_area: str
    to_area: str
    departure_time: Optional[str] = None
    ride_date: Optional[str] = None
    from_college: Optional[str] = None
    to_college: Optional[str] = None
    is_other_college: bool = False
    from_verified: bool = False
    to_verified: bool = False
    partner_phone: Optional[str] = None
    status: str
    message: Optional[str] = None
    chat_id: Optional[int] = None
    created_at: datetime


class RequestsList(BaseModel):
    incoming: List[RequestOut]
    outgoing: List[RequestOut]
    published_rides: List[PublishedTripInSentOut] = []


# ---------------------------------------------------------------------------
# ML endpoints
# ---------------------------------------------------------------------------
class AreaMappingInfo(BaseModel):
    app_area: str
    kaggle_area: str
    fallback: bool
    fallback_distance_km: float
    roads: List[str]
    predicted_speed_kmph: float
    severity: float


class BestTimeRequest(BaseModel):
    origin_area: str
    destination_area: Optional[str] = None
    college_id: Optional[int] = None
    date: Date = Field(default_factory=Date.today)
    rain: bool = False
    usual_departure: str = "08:30"


class TimeSlot(BaseModel):
    time: str
    minute: int
    hour: float
    predicted_minutes: int
    is_best: bool = False
    is_usual: bool = False
    hourly_multiplier: float
    severity: float
    predicted_speed_kmph: float


class DataSources(BaseModel):
    area_model: str
    hourly_profile: str
    hourly_profile_label: str
    distance_source: str = "haversine_fallback"


class BestTimeResponse(BaseModel):
    origin_area: str
    destination_area: str
    college_id: Optional[int] = None
    date: Date
    weekday: int
    direction: str = "to_college"
    rain: bool
    distance_km: float
    distance_source: str = "haversine_fallback"
    free_flow_minutes: float
    severity: float
    predicted_speed_kmph: float
    best_time: str
    worst_time: str
    usual_departure: str
    usual_minutes: int
    best_minutes: int
    savings_minutes: int
    slots: List[TimeSlot]
    model_metrics: dict
    data_sources: DataSources
    origin_mapping: AreaMappingInfo
    destination_mapping: AreaMappingInfo
    assumptions: List[str]
    explanation: str


class CommuteLogRequest(BaseModel):
    origin_area: str
    destination_area: Optional[str] = None
    college_id: Optional[int] = None
    departure_time: str = "08:30"
    arrival_time: Optional[str] = None
    travel_minutes: Optional[float] = Field(default=None, gt=0, le=300)
    mode: str = "bus"
    cost: float = Field(default=0.0, ge=0, le=5000)


class CommuteLogOut(BaseModel):
    id: int
    college_id: Optional[int] = None
    origin_area: str
    destination_area: str
    departure_time: str
    arrival_time: Optional[str] = None
    travel_minutes: float
    mode: str
    cost: float
    created_at: datetime


class RetrainResponse(BaseModel):
    status: str
    best_model: dict
    hourly_profile_source: str
    logs_count: int = 0


class MatchRequest(BaseModel):
    window: int = 20
    rain: bool = False
    cross_college: bool = False


class PeakHour(BaseModel):
    hour: int
    label: str
    avg_minutes: float
    avg_multiplier: float
    is_peak: bool


class PeakHoursResponse(BaseModel):
    hours: List[PeakHour]
    peak_windows: List[str]
    hourly_profile_source: str = "assumed"
    hourly_profile_label: str = "assumed"


# ---------------------------------------------------------------------------
# Dashboard
# ---------------------------------------------------------------------------
class DashboardSummary(BaseModel):
    monthly_cost_by_mode: dict
    money_saved_by_carpool: int
    time_saved_min: int
    co2_saved_kg: float
    total_matches: int
    pending_requests: int
    usual_departure: str
    best_departure: str
    logged_commutes_count: int = 0
    hourly_profile_source: str = "assumed"
    distance_source: str = "haversine_fallback"
    college_name: str = ""
    college_short_name: str = ""


class DashboardResponse(BaseModel):
    summary: DashboardSummary
    recent_matches: List[MatchOut]
    peak_hours: List[PeakHour]


# ---------------------------------------------------------------------------
# Ride Chat & Messages
# ---------------------------------------------------------------------------
class ChatMessageCreate(BaseModel):
    body: str = Field(min_length=1, max_length=2000)
    ride_date: Optional[str] = Field(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$")


class ChatMessageOut(BaseModel):
    id: int
    chat_id: int
    sender_id: int
    sender_name: str
    is_mine: bool
    ride_date: Optional[str] = None
    body: str
    created_at: datetime
    is_read: bool


class ChatSummaryOut(BaseModel):
    id: int
    ride_id: Optional[int] = None
    publisher_id: int
    rider_id: int
    other_user_id: int
    other_name: str
    other_verified: bool = False
    is_other_college: bool = False
    college_short_name: Optional[str] = None
    pickup_area: str
    drop_area: str
    route_key: str
    ride_date: Optional[str] = None
    accepted_dates: List[str] = []
    departure_time: str
    is_recurring: bool = False
    days_of_week: List[str] = []
    status: str
    readonly_reason: Optional[str] = None
    is_writable: bool = True
    last_message: Optional[str] = None
    last_message_at: Optional[datetime] = None
    last_message_id: Optional[int] = None
    last_sender_id: Optional[int] = None
    unread_count: int = 0
    total_fare: int = 0
    fare_badge: str = "Estimate"
    fare_breakdown: Optional[FareBreakdownOut] = None
    created_at: datetime


class ChatListResponse(BaseModel):
    chats: List[ChatSummaryOut]
    total_unread: int = 0


class ChatDetailOut(BaseModel):
    chat: ChatSummaryOut
    messages: List[ChatMessageOut]
    max_message_length: int = 500


class ChatReportCreate(BaseModel):
    reason: str = Field(min_length=3, max_length=120)
    details: Optional[str] = Field(default=None, max_length=500)
