# CommuteBuddy — Modules, Data Sources, Limitations & Test Cases

## 1. Architecture Diagram

```
[Next.js Frontend] ──(JSON + JWT)──► [FastAPI Routers]
                                           │
     ┌─────────────────┬───────────────────┼───────────────────┐
     ▼                 ▼                   ▼                   ▼
[config/*.json]  [distance.py]      [ml/predict.py]     [ml/matching.py]
 Single source    OSRM + SQLite     Kaggle Pre-Trip     DBSCAN + 40/40/20
 of truth         cache/fallback    × Hourly Curve      Pickup/Drop/Time
```

---

## 2. Functional Modules

| # | Module | Key Files | Purpose |
|---|---|---|---|
| 1 | Config (Single Source of Truth) | `backend/config/*.json`, `backend/config/__init__.py` | Centralizes Sir MVIT coordinates, email domains, 20 areas, placeholder fares, transit stops, thresholds with `source` & `last_verified`. |
| 2 | Auth, USN Parsing & OTP | `backend/routes/auth.py`, `backend/auth.py`, `backend/utils.py`, `frontend/app/signup` | Parses VTU USN (`1MV24IS013`), verifies email OTP (console + dev banner), supports personal email `"Unverified"` mode, PBKDF2 password hashing, JWT. |
| 3 | OSRM Road Distance | `backend/distance.py`, `models.DistanceCache` | Queries `router.project-osrm.org`, throttles (`>=1s`), caches in SQLite, falls back to `haversine * 1.3`, labels source. |
| 4 | Traffic ML & Hourly Profile | `backend/ml/train.py`, `predict.py`, `hourly_profile.py`, `area_mapping.py` | Leakage-free daily area-speed model on Kaggle CSV + hourly multiplier (`traffic_real.csv` -> `commute_logs` -> assumed curve) + auto-retrain on `traffic_real.csv` change. |
| 5 | Route Planner | `backend/services.py`, `backend/routes/route.py`, `frontend/app/(app)/planner` | Compares Bus, Metro (only if <2 km both ends), Auto, Cab, Bike; tags cheapest/fastest/balanced; Airport Road corridor presets; honest MVIT metro note. |
| 6 | Trips & Carpool Matching | `backend/routes/trips.py`, `backend/ml/matching.py`, `frontend/app/(app)/matches` | Pickup <=2 km, Drop <=2 km, Time ±20 min, same direction, DBSCAN clustering, 40/40/20 score, verification filtering, cost split. |
| 7 | Requests & Safety | `backend/routes/requests.py`, `backend/routes/safety.py`, `frontend/app/(app)/requests` | Two-sided accept/decline, phone hidden until accepted, share-ride-details, emergency contact, report & block. |
| 8 | Log My Commute | `backend/routes/ml.py`, `frontend/app/(app)/log-commute` | Records departure, arrival, mode, cost; shows "Data collected so far" counter; retrains hourly curve automatically. |
| 9 | Map & Dashboard | `frontend/app/(app)/map`, `frontend/app/(app)/dashboard`, `components/map-view.tsx` | OpenStreetMap with MVIT pin, pickup-to-drop lines, DBSCAN cluster colors, savings & CO₂ metrics, peak-hours chart. |
| 10 | Model Report & Validation | `frontend/app/(app)/model-report`, `backend/validate.py` | Displays dataset/model metrics, leakage exclusions, 6 PNG charts, and validates estimates against Google Maps/actual fares CSV. |

---

## 3. Data Sources

| Data Item | File / Service | Badge | Notes |
|---|---|---|---|
| Sir MVIT Pin & Email Domains | `config/colleges.json`, `config/email_domains.json` | Real data | `13.151302, 77.609974`, `sirmvit.edu.in`, `mvit.com` |
| Daily Area Traffic | `data/kaggle/Banglore_traffic_Dataset.csv` | Real data | 8,936 rows, 8 areas, `2022-01-01` to `2024-08-09` |
| Road Distance & Base Time | `router.project-osrm.org` + `distance_cache` | Real data / Assumed | OSRM live when online; `haversine * 1.3` fallback offline |
| Hourly Curve | `data/traffic_real.csv` / `commute_logs` / curve | Real / Estimate / Assumed | Currently **Assumed** (peaks 8–10 AM, 5–8 PM) until real CSV or ≥5 logs added |
| Fares & Transit Stops | `config/fares.json`, `config/transit.json` | Estimate | Placeholder values marked `"placeholder estimate - verify"` |
| Demo Students | `backend/seed.py` | Demo | 25 MVIT students (`is_demo=True`), removable via `scripts/remove_demo_data.py` |

---

## 4. Honest Limitations

1. Kaggle dataset is daily-only and partly synthetic; once contemporaneous columns are removed to prevent leakage, holdout `R² ≈ 0.0385`.
2. Sir MVIT (`Nellukunte`) and North Bengaluru areas fall outside the 8 Kaggle neighbourhoods and map to **Hebbal** (`"estimated from nearby area"`).
3. Namma Metro is unavailable near Sir MVIT (~15.7 km to Yeshwanthpur Metro); planner honestly omits Metro for campus trips.
4. Placeholder fares and bus stops need local verification (`fares.json`, `transit.json`).
5. Email OTP prints to backend console / dev banner instead of sending real SMTP mail (no paid mail provider).

---

## 5. Test Cases Table

| ID | Feature | Input / Action | Expected Result | Status |
|---|---|---|---|---|
| TC-01 | USN & College Email Parse | `1MV24IS013@mvit.com` | `college=Sir MVIT`, `branch=IS`, `admission_year=2024`, `est_semester=5`, `verified=True` | Pass |
| TC-02 | Personal Email Signup | `user@gmail.com` + OTP + `MVIT` | Account created with `verified=False` (`Unverified` badge) | Pass |
| TC-03 | Verification Isolation | Verified user calls `GET /api/matches` | Returns only verified MVIT students; excludes unverified & blocked users | Pass |
| TC-04 | Phone Privacy | Pending vs Accepted request | Phone masked (`••••••3211`) when pending; full number shown when `accepted` | Pass |
| TC-05 | OSRM + Fallback Cache | Yelahanka → Sir MVIT | Returns `7.58 km (osrm)` online; falls back to `7.56 km (haversine_fallback)` offline | Pass |
| TC-06 | Route Planner Metro Check | Yelahanka → Sir MVIT | Omits Metro; displays honest `metro_reason` (`~15.7 km` away) | Pass |
| TC-07 | Best Time to Leave | `origin_area=Yelahanka`, `rain=True` | Returns 42 slots (6–11 AM, 4–9 PM), `"estimated from nearby area"` warning, savings | Pass |
| TC-08 | Log Commute & Retrain | Submit 5+ logs via `POST /api/ml/log-commute` | Hourly source transitions from `"assumed"` to `"user-logged"` | Pass |
| TC-09 | Frontend Build | `tsc --noEmit`, `eslint`, `next build` | Zero errors; all 16 routes built cleanly | Pass |
| TC-10 | Validation Script | `python validate.py` on template CSV | Prints per-row comparison, Time MAE (16.80 min) and Fare MAE (₹26.60) | Pass |
