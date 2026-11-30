# CommuteBuddy — Database Schema

Engine: **SQLite** (`backend/commutebuddy.db`) · ORM: **SQLAlchemy 2.x** (`backend/models.py`)

---

## 1. Entity Relationship Diagram (Text)

```
┌──────────────────┐         ┌──────────────────────┐
│      users       │ 1     * │        trips         │
│──────────────────│─────────│──────────────────────│
│ id (PK)          │         │ id (PK)              │
│ name             │         │ user_id (FK)         │
│ email (UQ)       │         │ pickup_area          │
│ password_hash    │         │ pickup_lat, lng      │
│ college          │         │ drop_area            │
│ usn              │         │ drop_lat, lng        │
│ admission_year   │         │ departure_time       │
│ branch, semester │         │ days_of_week         │
│ home_area        │         │ is_active            │
│ usual_departure  │         └──────────┬───────────┘
│ phone            │                    │ 1
│ emergency_contact│                    │
│ verified         │         ┌──────────▼───────────┐
│ verification_st. │ 1     * │   carpool_requests   │
│ is_demo          │─────────│──────────────────────│
└────┬───────┬─────┘ from/to │ id (PK)              │
     │       │               │ from_user_id (FK)    │
     │       │               │ to_user_id (FK)      │
     │ 1     │ *             │ trip_id (FK, null)   │
     │       ▼               │ status               │
     │ ┌────────────────┐    │ message              │
     │ │  commute_logs  │    │ created_at           │
     │ │────────────────│    │ responded_at         │
     │ │ id (PK)        │    └──────────────────────┘
     │ │ user_id (FK)   │
     │ │ origin_area    │    ┌──────────────────────┐
     │ │ destination_a. │    │     user_blocks      │
     │ │ departure_time │    │──────────────────────│
     │ │ arrival_time   │    │ id (PK)              │
     │ │ travel_minutes │    │ blocker_id (FK)      │
     │ │ mode, cost     │    │ blocked_user_id (FK) │
     │ └────────────────┘    └──────────────────────┘
     │
     │ *                     ┌──────────────────────┐
     └──────────────────────►│     user_reports     │
                             │──────────────────────│
┌──────────────────┐         │ id (PK)              │
│      areas       │         │ reporter_id (FK)     │
│──────────────────│         │ reported_user_id(FK) │
│ id (PK)          │         │ reason, details      │
│ name (UQ)        │         └──────────────────────┘
│ lat, lng         │
│ corridor         │         ┌──────────────────────┐
│ has_metro        │         │    distance_cache    │
└──────────────────┘         │──────────────────────│
                             │ id (PK)              │
┌──────────────────┐         │ origin_key, dest_key │
│    otp_codes     │         │ distance_km          │
│──────────────────│         │ duration_min         │
│ id (PK)          │         │ source               │
│ email, code      │         └──────────────────────┘
│ expires_at, used │
└──────────────────┘
```

---

## 2. Table Summary

| Table | Purpose |
|---|---|
| `users` | Student accounts, hashed passwords (PBKDF2-SHA256), USN/branch/semester, verification status (`verified_college` / `unverified`), `is_demo` flag, emergency contact. |
| `otp_codes` | 6-digit email OTP codes with 10-minute expiry and single-use flag. |
| `trips` | Active student commute routes (pickup area/lat/lng, drop area/lat/lng, departure time, days of week) used for 40/40/20 carpool matching. |
| `carpool_requests` | Two-sided carpool join requests (`pending` / `accepted` / `declined`). Phone numbers stay hidden until `accepted`. |
| `user_blocks` | Mutual exclusion list preventing blocked students from seeing or messaging each other. |
| `user_reports` | Safety reports logged against a user with reason and optional details. |
| `areas` | 20 Bengaluru neighbourhoods + Sir MVIT campus loaded from `backend/config/areas.json`. |
| `distance_cache` | Cached OSRM (`"osrm"`) or `"haversine_fallback"` road distances and durations. |
| `commute_logs` | Real trips logged by students (departure, arrival, duration, mode, cost) used to build the `"user-logged"` hourly profile once ≥ 5 rows exist. |
