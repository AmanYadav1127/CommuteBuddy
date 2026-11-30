# CommuteBuddy — API Reference (Multi-College)

- **Base URL:** `http://localhost:8000`
- **Swagger UI:** `http://localhost:8000/docs`
- **Auth header:** `Authorization: Bearer <access_token>`

---

## 1. Colleges & Admin

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/colleges?q=...` | No | Active colleges with `student_count` & dynamic `common_areas` |
| `GET` | `/api/colleges/{id}/common-areas` | No | Common pickup areas computed from that college's users |
| `GET` | `/api/college?college_id=...` | Optional | Active user's college (or requested `college_id` / default MVIT) |
| `GET` | `/api/admin/colleges` | Admin | List all colleges including pending `is_active=false` submissions |
| `POST` | `/api/admin/colleges/{id}/approve` | Admin | Approve a pending user-submitted college |
| `PUT` | `/api/admin/colleges/{id}` | Admin | Edit college name, coords, domains, or status |
| `POST` | `/api/admin/colleges/{id}/merge` | Admin | Merge duplicate college into `target_college_id` |
| `POST` | `/api/admin/switch-college/{id}` | Admin | Switch admin's active campus context |

---

## 2. Auth, USN Parsing, OTP & Profile

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/auth/parse-email?email=...` | No | Matches active college domains (incl. subdomains) & parses USN |
| `POST` | `/api/auth/request-otp` | No | Generates 6-digit OTP (console + `dev_otp` in dev mode) |
| `POST` | `/api/auth/signup` | No | Verifies OTP; supports college email, dropdown college, or `new_college` pin |
| `POST` | `/api/auth/login` | No | Returns JWT + `UserOut` (incl. `college_id`, `is_admin`) |
| `GET` | `/api/me` / `PUT /api/me` | Yes | Read/update current user profile |

---

## 3. Areas, Route Planner & Trips

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/areas` | No | 25 Bengaluru areas |
| `GET` | `/api/config/meta` | No | Config sources & transparency badges |
| `POST` | `/api/route/compare` | Optional | Compares Bus, Metro (<2 km), Auto, Cab, Bike for user/selected `college_id` |
| `GET` / `POST` / `DELETE` | `/api/trips` | Yes | Manage active trip (default drop = user's college coordinates) |

---

## 4. Matching, Requests & Safety

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/matches?window=20&cross_college=false` | Yes | College-scoped matching by default; optional cross-college corridor mode |
| `POST` / `GET` | `/api/requests` | Yes | Create/list carpool requests (phone revealed ONLY when `accepted`) |
| `POST` | `/api/requests/{id}/respond` | Yes | Accept or decline incoming request |
| `POST` / `DELETE` / `GET` | `/api/safety/block`, `/api/safety/report` | Yes | Block/unblock/report users |

---

## 5. Dashboard & Machine Learning

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/dashboard` | Yes | College-scoped costs, savings, CO₂, matches & peak hours |
| `POST` | `/api/ml/best-time` | Optional | 42 slots (`06:00–11:00`, `16:00–21:00`), direction, weekday/weekend, rain |
| `GET` | `/api/ml/sanity-check` | No | Dev-mode comparison vs `validation_template.csv` |
| `GET` | `/api/ml/peak-hours` | No | Hourly multipliers & peak windows |
| `GET` | `/api/ml/model-info` / `model-report` | No | Metrics, leakage exclusions & chart URLs |
| `GET` / `POST` | `/api/ml/logs`, `/api/ml/log-commute` | Yes | Log commutes & auto-rebuild hourly curve |
| `POST` | `/api/ml/retrain` | Yes | Retrain Kaggle model + rebuild hourly profile |
