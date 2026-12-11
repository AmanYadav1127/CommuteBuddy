// TypeScript mirrors of the FastAPI response schemas (multi-college enabled).

export interface CollegeItem {
  id: number;
  name: string;
  short_name: string;
  city: string;
  area: string | null;
  lat: number;
  lng: number;
  email_domains: string[];
  usn_code: string | null;
  usn_pattern: string | null;
  logo_url: string | null;
  is_active: boolean;
  source: string;
  last_verified: string | null;
  student_count: number;
  common_areas: string[];
}

export interface User {
  id: number;
  name: string;
  email: string;
  college_id: number | null;
  college: string;
  college_short_name: string | null;
  usn: string | null;
  admission_year: number | null;
  branch: string;
  semester: number;
  home_area: string;
  usual_departure: string;
  preferred_gender: string | null;
  phone: string | null;
  phone_visible: boolean;
  emergency_contact: string | null;
  verified: boolean;
  verification_status: string;
  is_admin: boolean;
  role?: "user" | "admin" | string;
  is_demo: boolean;
  has_vehicle?: boolean;
  dl_verified?: boolean;
  dl_verification_status?: string;
  dl_masked?: string | null;
  dl_expiry_date?: string | null;
  can_publish_rides?: boolean;
}

export interface DlVerifyResponse {
  verified: boolean;
  status: "verified" | "pending_review" | "invalid" | "expired" | "unavailable" | "rejected" | string;
  code: string;
  message: string;
  dl_masked?: string | null;
  expiry_date?: string | null;
  verification_token?: string | null;
  pending_review_token?: string | null;
}

export interface AdminDlVerificationItem {
  id: number;
  user_id: number | null;
  user_name: string | null;
  user_email: string | null;
  college_id?: number | null;
  college: string | null;
  verification_status: string;
  dl_masked: string | null;
  expiry_date: string | null;
  has_image: boolean;
  created_at: string | null;
  reviewed_at: string | null;
  review_notes: string | null;
}

export interface TokenResponse {
  access_token: string;
  token_type: string;
  csrf_token?: string | null;
  user: User;
}

export interface SessionItem {
  id: number;
  user_agent: string;
  ip: string;
  created_at: string;
  last_used_at: string;
  expires_at: string;
  is_current: boolean;
}

export interface AuditLogItem {
  id: number;
  user_id: number | null;
  action: string;
  ip: string | null;
  user_agent: string | null;
  details: string | null;
  created_at: string;
}

export interface ParsedEmailInfo {
  email: string;
  domain: string;
  is_college_email: boolean;
  college_id: number | null;
  college: string | null;
  college_short_name: string | null;
  usn: string | null;
  college_code: string | null;
  admission_year: number | null;
  branch: string | null;
  roll: string | null;
  estimated_semester: number | null;
}

export interface OtpResponse {
  email: string;
  message: string;
  expires_in_minutes: number;
  dev_otp: string | null;
  parsed: ParsedEmailInfo;
}

export interface Area {
  id: number;
  name: string;
  lat: number;
  lng: number;
  corridor: string | null;
  has_metro: boolean;
  pincode?: string | null;
  aliases?: string[];
}

export interface AdminUserItem {
  id: number;
  name: string;
  email: string;
  usn?: string | null;
  college_id?: number | null;
  college: string;
  college_short_name?: string | null;
  branch: string;
  semester: number;
  home_area: string;
  role: string;
  is_admin: boolean;
  verified: boolean;
  is_demo: boolean;
  failed_login_attempts: number;
  is_locked: boolean;
  account_status?: string;
  ban_type?: string | null;
  created_at?: string | null;
}

export interface UserWarningItem {
  id: number;
  source: string;
  reason: string | null;
  message: string;
  report_count_snapshot: number;
  seen_at: string | null;
  acknowledged_at: string | null;
  created_at: string;
}

export interface UserNoticeItem {
  id: number;
  kind: string;
  title: string;
  message: string;
  is_read: boolean;
  created_at: string;
}

export interface AdminReportRow {
  id: number;
  reported_user_id: number;
  reported_user_name: string;
  reported_user_email: string;
  reporter_id: number;
  reporter_name: string;
  reporter_email: string;
  reason: string;
  details: string | null;
  source_type: "ride" | "chat" | "profile" | string;
  trip_id: number | null;
  chat_id: number | null;
  source_label: string;
  status: "new" | "reviewed" | "dismissed" | "action_taken" | string;
  admin_note: string | null;
  reviewed_at: string | null;
  reset_by_unban_at: string | null;
  created_at: string;
}

export interface AdminActionHistoryItem {
  id: number;
  admin_id: number | null;
  admin_name: string;
  target_user_id: number;
  report_id: number | null;
  action: string;
  note: string;
  created_at: string;
}

export interface AdminReportedUserGroup {
  reported_user_id: number;
  reported_user_name: string;
  reported_user_email: string;
  reported_user_college: string;
  account_status: string;
  ban_type: string | null;
  ban_reason_category: string | null;
  ban_note: string | null;
  needs_admin_review: boolean;
  auto_banned: boolean;
  banned_at: string | null;
  total_reports: number;
  unique_reporters: number;
  active_reports: number;
  active_unique_reporters: number;
  new_reports_count: number;
  latest_report_at: string;
  reports: AdminReportRow[];
  recent_actions: AdminActionHistoryItem[];
}

export interface AdminReportsResponse {
  warning_threshold: number;
  auto_ban_threshold: number;
  report_expiry_days: number;
  new_reports_count: number;
  auto_banned_review_count: number;
  total_matching_reports: number;
  groups: AdminReportedUserGroup[];
}

export interface College {
  id?: number;
  name: string;
  short_name: string;
  area: string;
  lat: number;
  lng: number;
  city: string;
  common_areas?: string[];
  source?: string;
  last_verified?: string | null;
}

export interface Trip {
  id: number;
  user_id: number;
  college_id: number | null;
  pickup_area: string;
  pickup_lat: number;
  pickup_lng: number;
  drop_area: string;
  drop_lat: number;
  drop_lng: number;
  departure_time: string;
  days_of_week: string[];
  role?: "rider" | "driver" | string;
  vehicle_type?: string | null;
  seats_available?: number;
  fuel_cost?: number | null;
  is_active: boolean;
  created_at: string;
}

export interface FareBreakdownRow {
  people: number;
  per_person: number;
  rounded: boolean;
  is_current: boolean;
  is_full: boolean;
}

export interface FareBreakdown {
  total_fare: number;
  max_people: number;
  confirmed_people: number;
  best_case_per_person: number;
  current_per_person: number;
  any_rounded: boolean;
  share_note: string;
  rounding_note?: string | null;
  rows: FareBreakdownRow[];
}

export interface RouteOption {
  mode: string;
  label: string;
  category?: "shared" | "solo" | string;
  time_minutes: number;
  cost: number;
  per_rider_cost?: number;
  max_riders?: number;
  shared_riders?: number;
  distance_km: number;
  available: boolean;
  best_for: string[];
  notes: string;
  travel_together_note?: string | null;
  data_badge: string;
  source: string;
  fare_breakdown?: FareBreakdown | null;
}

export interface TransitStop {
  name: string;
  lat: number;
  lng: number;
  distance_km: number;
  corridor?: string;
  line?: string;
}

export interface RouteCompareResponse {
  home_area: string;
  college: string;
  college_id: number | null;
  destination_area: string;
  departure_time: string;
  weekday: number;
  rain: boolean;
  distance_km: number;
  distance_source: string;
  osrm_base_minutes: number | null;
  traffic_multiplier: number;
  options: RouteOption[];
  recommended_mode: string;
  ride_limits?: {
    auto_max_riders?: number;
    cab_max_riders?: number;
    own_car_default_seats?: number;
    bike_pillion_max_riders?: number;
  };
  transit_info: {
    metro_available?: boolean;
    bus_available?: boolean;
    metro_reason?: string | null;
    origin_nearest_metro?: TransitStop | null;
    dest_nearest_metro?: TransitStop | null;
    origin_nearest_bus?: TransitStop | null;
    dest_nearest_bus?: TransitStop | null;
    airport_corridor?: {
      id: string;
      name: string;
      stops: string[];
      description: string;
    } | null;
    source?: string;
    data_badge?: string;
  };
  data_badges: Record<string, string>;
  disclaimer: string;
}

export interface Match {
  user_id: number;
  trip_id: number | null;
  display_name: string;
  college_id: number | null;
  college: string;
  college_short_name: string | null;
  is_other_college: boolean;
  branch: string;
  semester: number;
  home_area: string;
  drop_area: string;
  departure_time: string;
  ride_date?: string | null;
  is_recurring?: boolean;
  start_date?: string | null;
  end_date?: string | null;
  distance_km: number;
  pickup_km: number;
  drop_km: number;
  time_diff_min: number;
  match_score: number;
  cluster_id: number;
  verified: boolean;
  verification_status: string;
  phone: string | null;
  cost_split: number;
  cab_total: number;
  seats: number;
  max_people?: number;
  confirmed_people?: number;
  fare_badge?: string;
  fare_source?: string | null;
  fare_breakdown?: FareBreakdown | null;
  role?: "rider" | "driver" | string;
  vehicle_type?: string | null;
  seats_available?: number;
  fuel_cost?: number | null;
  has_pending_request: boolean;
  request_status: "none" | "pending" | "accepted" | "declined";
  chat_id?: number | null;
}

export interface MatchResponse {
  count: number;
  cluster_count: number;
  time_window_min: number;
  pickup_radius_km: number;
  drop_radius_km: number;
  cross_college: boolean;
  cab_total: number;
  per_person_cost: number;
  seats: number;
  matches: Match[];
  my_cluster: number;
  viewer_verified: boolean;
}

export interface RequestItem {
  id: number;
  college_id: number | null;
  from_user_id: number;
  to_user_id: number;
  trip_id: number | null;
  from_name: string;
  to_name: string;
  from_area: string;
  to_area: string;
  departure_time?: string | null;
  ride_date?: string | null;
  from_college: string | null;
  to_college: string | null;
  is_other_college: boolean;
  from_verified: boolean;
  to_verified: boolean;
  partner_phone: string | null;
  status: "pending" | "accepted" | "declined" | "cancelled";
  message: string | null;
  chat_id?: number | null;
  created_at: string;
}

export interface PublishedTripInSent {
  trip_id: number;
  pickup_area: string;
  drop_area: string;
  route_key: string;
  date: string;
  ride_date?: string | null;
  is_recurring?: boolean;
  start_date?: string | null;
  end_date?: string | null;
  excluded_dates?: string[];
  departure_time: string;
  days_of_week: string[];
  seats_available: number;
  role: "rider" | "driver" | string;
  vehicle_type: string | null;
  fuel_cost: number | null;
  status: "open" | "accepted" | "rejected" | "cancelled";
  incoming_count: number;
  accepted_count: number;
  created_at: string;
}

export interface RequestsList {
  incoming: RequestItem[];
  outgoing: RequestItem[];
  published_rides?: PublishedTripInSent[];
}

export interface RequestBroadcastResponse {
  sent_count: number;
  skipped_count: number;
  requests: RequestItem[];
}

export interface PublishedRide {
  trip_id: number;
  user_id: number;
  publisher_name: string;
  college_id: number | null;
  college: string;
  college_short_name: string | null;
  is_other_college: boolean;
  branch: string;
  semester: number;
  verified: boolean;
  pickup_area: string;
  drop_area: string;
  route_key: string;
  departure_time: string;
  days_of_week: string[];
  is_today: boolean;
  ride_date?: string | null;
  is_recurring?: boolean;
  start_date?: string | null;
  end_date?: string | null;
  excluded_dates?: string[];
  role: "driver" | "rider" | string;
  vehicle_type: string | null;
  seats_available: number;
  fuel_cost: number | null;
  cost_split: number;
  total_fare?: number;
  max_people?: number;
  confirmed_people?: number;
  fare_badge?: string;
  fare_source?: string | null;
  fare_breakdown?: FareBreakdown | null;
  request_status: string;
  partner_phone: string | null;
  matches_user_origin: boolean;
  is_demo?: boolean;
  chat_id?: number | null;
  created_at?: string | null;
}

export interface RouteGroup {
  route_key: string;
  pickup_area: string;
  drop_area: string;
  count: number;
  rides: PublishedRide[];
}

export interface ChatMessageItem {
  id: number;
  chat_id: number;
  sender_id: number;
  sender_name: string;
  is_mine: boolean;
  ride_date?: string | null;
  body: string;
  created_at: string;
  is_read: boolean;
}

export interface ChatSummary {
  id: number;
  ride_id: number | null;
  publisher_id: number;
  rider_id: number;
  other_user_id: number;
  other_name: string;
  other_verified: boolean;
  is_other_college: boolean;
  college_short_name: string | null;
  pickup_area: string;
  drop_area: string;
  route_key: string;
  ride_date?: string | null;
  accepted_dates: string[];
  departure_time: string;
  is_recurring: boolean;
  days_of_week: string[];
  status: "active" | "read_only" | "cancelled" | "blocked" | "archived" | string;
  readonly_reason?: string | null;
  is_writable: boolean;
  last_message?: string | null;
  last_message_at?: string | null;
  last_message_id?: number | null;
  last_sender_id?: number | null;
  unread_count: number;
  total_fare?: number;
  fare_badge?: string;
  fare_breakdown?: FareBreakdown | null;
  created_at: string;
}

export interface ChatListResponse {
  chats: ChatSummary[];
  total_unread: number;
}

export interface ChatDetailResponse {
  chat: ChatSummary;
  messages: ChatMessageItem[];
  max_message_length: number;
}

export interface PublishedRidesResponse {
  destination: string;
  today_day: string;
  total_rides: number;
  rides: PublishedRide[];
  grouped_routes: RouteGroup[];
}

export interface TimeSlot {
  time: string;
  minute: number;
  hour: number;
  predicted_minutes: number;
  is_best: boolean;
  is_usual: boolean;
  hourly_multiplier: number;
  severity: number;
  predicted_speed_kmph: number;
}

export interface ModelMetrics {
  model?: string;
  target?: string;
  target_unit?: string;
  mae_kmph?: number;
  rmse_kmph?: number;
  r2?: number;
  cv_mae_kmph?: number;
  n_samples?: number;
  n_features?: number;
  reference_speed_kmph?: number;
  hourly_profile_source?: string;
}

export interface AreaMappingInfo {
  app_area: string;
  kaggle_area: string;
  fallback: boolean;
  fallback_distance_km: number;
  roads: string[];
  predicted_speed_kmph: number;
  severity: number;
}

export interface BestTimeResponse {
  origin_area: string;
  destination_area: string;
  college_id: number | null;
  date: string;
  weekday: number;
  direction: string;
  rain: boolean;
  distance_km: number;
  distance_source: string;
  free_flow_minutes: number;
  severity: number;
  predicted_speed_kmph: number;
  best_time: string;
  worst_time: string;
  usual_departure: string;
  usual_minutes: number;
  best_minutes: number;
  savings_minutes: number;
  slots: TimeSlot[];
  model_metrics: ModelMetrics;
  data_sources: {
    area_model: string;
    hourly_profile: string;
    hourly_profile_label: string;
    distance_source: string;
  };
  origin_mapping: AreaMappingInfo;
  destination_mapping: AreaMappingInfo;
  assumptions: string[];
  explanation: string;
}

export interface PeakHour {
  hour: number;
  label: string;
  avg_minutes: number;
  avg_multiplier: number;
  is_peak: boolean;
}

export interface PeakHoursResponse {
  hours: PeakHour[];
  peak_windows: string[];
  hourly_profile_source: string;
  hourly_profile_label: string;
}

export interface DashboardSummary {
  monthly_cost_by_mode: Record<string, number>;
  money_saved_by_carpool: number;
  time_saved_min: number;
  co2_saved_kg: number;
  total_matches: number;
  pending_requests: number;
  usual_departure: string;
  best_departure: string;
  logged_commutes_count: number;
  hourly_profile_source: string;
  distance_source: string;
  college_name: string;
  college_short_name: string;
}

export interface DashboardResponse {
  summary: DashboardSummary;
  recent_matches: Match[];
  peak_hours: PeakHour[];
}

export interface CommuteLogItem {
  id: number;
  college_id: number | null;
  origin_area: string;
  destination_area: string;
  departure_time: string;
  arrival_time: string | null;
  travel_minutes: number;
  mode: string;
  cost: number;
  created_at: string;
}

export interface CommuteLogsResponse {
  total_logs: number;
  my_logs_count: number;
  min_logs_for_profile: number;
  hourly_profile_source: string;
  hourly_profile_label: string;
  logs: CommuteLogItem[];
}

export interface ModelReportResponse {
  generated_at: string;
  dataset: {
    source: string;
    files: string[];
    rows: number;
    date_range: string[];
    areas: string[];
    roads: string[];
    target: string;
    target_unit: string;
    train_rows: number;
    test_rows: number;
    cutoff_date: string;
    train_date_range: string[];
    test_date_range: string[];
  };
  features: {
    categorical: string[];
    numeric: string[];
    all: string[];
    target: string;
    excluded_to_avoid_leakage: string[];
  };
  models: Array<{
    name: string;
    cv_mae: number;
    cv_std: number;
    test_mae: number;
    rmse: number;
    r2: number;
    tuned: boolean;
    fit_seconds: number;
  }>;
  best_model: {
    name: string;
    cv_mae: number;
    test_mae: number;
    rmse: number;
    r2: number;
  };
  feature_importance: Array<{ feature: string; importance: number }>;
  hourly_profile: {
    source: string;
    note: string;
    sample_count?: number;
  };
  data_sources: {
    area_model: string;
    hourly_profile: string;
    hourly_profile_label: string;
  };
  chart_urls: Record<string, string>;
  limitations: string[];
}
