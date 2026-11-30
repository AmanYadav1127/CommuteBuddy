# CommuteBuddy — API Reference

- **Base URL:** `http://localhost:8000`
- **Swagger UI:** `http://localhost:8000/docs`
- **Auth header:** `Authorization: Bearer <access_token>`

---

## 1. Meta & Config

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/` | No | App metadata (`Sir MVIT`) |
| `GET` | `/api/health` | No | Health check |
| `GET` | `/api/college` | No | Active college config (`Sir MVIT`, `13.151302, 77.609974`) |
| `GET` | `/api/areas` | No | All 20 Bengaluru areas from `config/areas.json` |
| `GET` | `/api/config/meta` | No | Config transparency metadata (`source`, `data_badge`, `last_verified`) |

---

## 2. Auth, USN Parsing, OTP & Profile

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/auth/parse-email?email=...` | No | Checks allowed domains & parses VTU USN (`1MV24IS013@mvit.com`) |
| `POST` | `/api/auth/request-otp` | No | Generates 6-digit OTP (logged to console + `dev_otp` in demo mode) |
| `POST` | `/api/auth/signup` | No | Verifies OTP; college domain -> `verified_college`, personal -> `unverified` |
| `POST` | `/api/auth/login` | No | Returns JWT + `UserOut` |
| `POST` | `/api/auth/logout` | No | Client-side token discard |
| `GET` | `/api/me` | Yes | Current user's full profile |
| `PUT` | `/api/me` | Yes | Update profile fields (syncs active trip pickup/departure) |

---

## 3. Route Planner & OSRM Distance

### `POST /api/route/compare`
Compares Bus, Metro (only if both endpoints have a station within 2 km), Auto, Cab, and Bike. Uses OSRM cached in SQLite (`distance_source: "osrm"`) or `haversine * 1.3` (`"haversine_fallback"`).

Body:
```json
{ "home_area": "Yelahanka", "destination_area": "Sir MVIT Campus (Nellukunte)", "departure_time": "08:15", "rain": false }
```
Returns `distance_km`, `distance_source`, `traffic_multiplier`, `options` (with `cheapest` / `fastest` / `balanced` tags), `transit_info` (honest MVIT metro note + Airport Road corridor), `data_badges`, and `disclaimer`.

---

## 4. Trips, Matching, Requests & Safety

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/trips` | Yes | List user's active trips |
| `POST` | `/api/trips` | Yes | Create/update trip (pickup area/pin, drop area/pin, time, days) |
| `DELETE` | `/api/trips/{id}` | Yes | Deactivate trip |
| `GET` | `/api/matches?window=20` | Yes | DBSCAN + <=2 km pickup/drop + ±20 min + same direction + 40/40/20 score |
| `POST` | `/api/requests` | Yes | Send carpool join request (enforces college, verification & block rules) |
| `GET` | `/api/requests` | Yes | List incoming/outgoing requests; `partner_phone` revealed ONLY if `accepted` |
| `POST` | `/api/requests/{id}/respond` | Yes | Recipient accepts or declines |
| `POST` | `/api/safety/block` | Yes | Block user (`{ "user_id": 5 }`) |
| `DELETE` | `/api/safety/block/{user_id}` | Yes | Unblock user |
| `GET` | `/api/safety/blocked` | Yes | List blocked users |
| `POST` | `/api/safety/report` | Yes | Submit safety report (`{ "user_id": 5, "reason": "...", "details": "..." }`) |

---

## 5. Dashboard & Machine Learning

| Method | Path | Auth | Description |
|---|---|---|---|
| `GET` | `/api/dashboard` | Yes | Monthly cost by mode, carpool savings, time saved, CO₂, peak hours |
| `POST` | `/api/ml/best-time` | No | 15-min predictions (6–11 AM, 4–9 PM), rain toggle, fallback mapping, data badges |
| `GET` | `/api/ml/peak-hours` | No | Hourly multipliers + peak windows + source label |
| `GET` | `/api/ml/model-info` | No | Best model metrics & pre-trip feature list |
| `GET` | `/api/ml/model-report` | No | Full model comparison, leakage exclusions, limitations & chart URLs |
| `GET` | `/api/ml/reports/{filename}` | No | Serves matplotlib PNG charts |
| `GET` | `/api/ml/logs` | Yes | User's logged commutes + `"total_logs"` counter |
| `POST` | `/api/ml/log-commute` | Yes | Log departure, arrival, mode & cost; rebuilds hourly profile |
| `POST` | `/api/ml/retrain` | Yes | Retrains Kaggle model + rebuilds hourly profile |
