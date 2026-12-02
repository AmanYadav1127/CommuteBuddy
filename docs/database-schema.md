# CommuteBuddy — Database Schema (Multi-College)

Engine: **SQLite** (`backend/commutebuddy.db`) · ORM: **SQLAlchemy 2.x** (`backend/models.py`)  
Migration script: [`backend/migrate_multi_college.py`](../backend/migrate_multi_college.py) (creates `.pre_multicollege.bak` before altering schema).

---

## 1. Entity Relationship Diagram (Text)

```
┌──────────────────────┐
│       colleges       │
│──────────────────────│
│ id (PK)              │◄─────────────────────────────┐
│ name (UQ), short_name│                              │
│ city, area, lat, lng │                              │
│ email_domains (JSON) │                              │
│ usn_code, usn_pattern│                              │
│ is_active, source    │                              │
│ last_verified        │                              │
└────┬────────┬────────┘                              │
     │ 1      │ 1                                     │
     │ *      ▼ *                                     │
     │      │  │      users       │ 1     * │        trips         │
│      │  │──────────────────│─────────│──────────────────────│
│      │  │ id (PK)          │         │ id (PK)              │
│      │  │ college_id (FK)  │         │ user_id (FK)         │
│      │  │ name, email (UQ) │         │ college_id (FK)      │
│      │  │ password_hash    │         │ pickup_area, lat/lng │
│      │  │ (Argon2id)       │         │ drop_area, lat/lng   │
│      │  │ usn, adm_year    │         │ departure_time       │
│      │  │ branch, semester │         │ days_of_week         │
│      │  │ home_area        │         │ role (rider/driver)  │
│      │  │ verified, role   │         │ vehicle_type, seats  │
│      │  │ is_admin, is_demo│         │ fuel_cost, is_active │
│      │  │ failed_attempts  │         └──────────┬───────────┘
│      │  │ locked_until     │                    │ 1
│      │  └─┬───┬───┬────┬───┘                    │
│      │    │   │   │    │             ┌──────────▼───────────┐
│      │    │   │   │    ├────────────►│   carpool_requests   │
│      │    │   │   │    │ from / to   │──────────────────────│
│      │    │   │   │    │             │ id (PK), college_id  │
│      │    │   │   │    │             │ from_user_id, to_id  │
│      │    │   │   │    │             │ trip_id (FK, null)   │
│      │    │   │   │    │             │ status, message      │
│      │    │   │   │    │             └──────────────────────┘
│      │    │   │   │    │
│      │    │   │   │    │ *           ┌──────────────────────┐
│      │    │   │   │    └────────────►│     sessions         │
│      │    │   │   │                  │──────────────────────│
│      │    │   │   │                  │ id (PK), user_id(FK) │
│      │    │   │   │                  │ family_id, token_hash│
│      │    │   │   │                  │ ip, user_agent       │
│      │    │   │   │                  │ last_used_at, exp    │
│      │    │   │   │                  │ revoked_at, replaced │
│      │    │   │   │                  └──────────────────────┘
│      │    │   │   │ *                ┌──────────────────────┐
│      │    │   │   └─────────────────►│     audit_logs       │
│      │    │   │                      │──────────────────────│
│      │    │   │                      │ id, user_id (FK)     │
│      │    │   │                      │ action, ip, ua       │
│      │    │   │                      │ details, created_at  │
│      │    │   │                      └──────────────────────┘
│      │    │   │ *                    ┌──────────────────────┐
│      │    │   └─────────────────────►│  user_blocks/reports │
│      │    │                          └──────────────────────┘
│      │    │ *
│      │    ▼
│      │  ┌────────────────┐           ┌──────────────────────┐
└──────┼─►│  commute_logs  │           │    distance_cache    │
       │  │────────────────│           │──────────────────────│
       │  │ id, user_id    │           │ id, college_id (FK)  │
       │  │ college_id (FK)│           │ origin_key, dest_key │
       │  │ origin, dest   │           │ distance_km, dur_min │
       │  │ dep, arr, mins │           │ source (osrm/fallback)
       │  │ mode, cost     │           └──────────────────────┘
       │  └────────────────┘

┌──────────────────┐   ┌───────────────────────┐
│      areas       │   │       otp_codes       │
│──────────────────│   │───────────────────────│
│ id, name, lat/lng│   │ id, email, code_hash  │
│ corridor, metro  │   │ purpose, attempts     │
└──────────────────┘   │ expires_at, used      │
                       └───────────────────────┘
```

---

## 2. Seeded Colleges (10 Bengaluru Campuses)

1. **Sir M Visvesvaraya Institute of Technology (Sir MVIT)** (`MVIT`, `13.151302, 77.609974`, `["sirmvit.edu.in", "mvit.com"]`, `source: Google Maps pin, verified by user`)
2. **RV College of Engineering (RVCE)** (`RVCE`, `12.9237, 77.4987`, `["rvce.edu.in"]`, `source: seed estimate - verify`)
3. **BMS College of Engineering (BMSCE)** (`BMSCE`, `12.9410, 77.5655`, `["bmsce.ac.in"]`, `source: seed estimate - verify`)
4. **PES University (Ring Road Campus)** (`PESU`, `12.9345, 77.5345`, `["pes.edu", "pesu.pes.edu"]`, `source: seed estimate - verify`)
5. **Dayananda Sagar College of Engineering (DSCE)** (`DSCE`, `12.9092, 77.5666`, `["dayanandasagar.edu"]`, `source: seed estimate - verify`)
6. **M S Ramaiah Institute of Technology (MSRIT)** (`MSRIT`, `13.0306, 77.5649`, `["msrit.edu"]`, `source: seed estimate - verify`)
7. **BNM Institute of Technology (BNMIT)** (`BNMIT`, `12.9219, 77.5672`, `["bnmit.in"]`, `source: seed estimate - verify`)
8. **Christ University (Central Campus)** (`Christ`, `12.9344, 77.6062`, `["christuniversity.in"]`, `source: seed estimate - verify`)
9. **Jain University** (`Jain`, `12.9182, 77.5906`, `["jainuniversity.ac.in"]`, `source: seed estimate - verify`)
10. **Presidency University** (`Presidency`, `13.1717, 77.5361`, `["presidencyuniversity.in"]`, `source: seed estimate - verify`)
