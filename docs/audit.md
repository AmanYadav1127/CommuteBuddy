# CommuteBuddy — Codebase & Runtime Audit

**Date:** 2026-12-01  
**Scope:** Full audit of `/backend`, `/frontend`, `/docs`, and root scripts before upgrading to Sir MVIT production-ready college mini-project.

---

## 1. What Works Right Now

| Area | Status | Notes |
|---|---|---|
| FastAPI startup & SQLite | Works | `main.py` creates tables, seeds `commutebuddy.db` if empty, and checks `models/best_model.joblib`. |
| Auth & Profile API | Works | `POST /api/auth/signup`, `/login`, `/logout`, `GET/PUT /api/me` return JWTs with PBKDF2-SHA256 hashing. |
| Areas & Route Planner API | Works | `GET /api/areas`, `GET /api/college`, `POST /api/route/compare` return 200 OK for the 23 seeded areas. |
| Carpool Matching & Requests API | Works | `GET /api/matches`, `POST /api/requests`, `GET /api/requests`, `POST /api/requests/{id}/respond` work on seeded data. |
| Dashboard API | Works | `GET /api/dashboard` aggregates monthly costs, carpool savings, time saved, CO₂, and peak hours. |
| Kaggle ML Pipeline (`ml/train.py`) | Works | Loads `Banglore_traffic_Dataset.csv` (8,936 rows), performs time split at `2024-01-01`, compares 4 models, tunes `GradientBoostingRegressor`, saves `ml/models/*` and 6 PNGs in `ml/reports/`. |
| Hourly Profile (`ml/hourly_profile.py`) | Works | Builds 15-min curve in priority `traffic_real.csv` > `commute_logs` > assumed default curve. |
| Frontend Build | Works (after cache clean) | `next build` succeeds for all 12 static routes once stale `.next/types/* 2.ts` Finder duplicates are removed. |

---

## 2. What Is Broken or Inconsistent

1. **CRITICAL — Best Time to Leave page is broken (HTTP 422):**
   - `frontend/app/(app)/best-time/page.tsx` posts `{ area, usual_departure, rain }` to `POST /api/ml/best-time`.
   - `backend/schemas.py` (`BestTimeRequest`) requires `{ origin_area, destination_area, date, rain, usual_departure }`.
   - Result: every request from the UI fails with `422 Unprocessable Entity`.
2. **CRITICAL — Frontend TypeScript types out of sync (`frontend/lib/types.ts`):**
   - `BestTimeResponse` and `ModelMetrics` still reference `area`, `mae_minutes`, `rmse_minutes`, missing `origin_area`, `destination_area`, `mae_kmph`, `rmse_kmph`, `data_sources`, `origin_mapping`, `destination_mapping`, and `assumptions`.
3. **Wrong College & Seed Location:**
   - `backend/config.py` sets `COLLEGE = "Sample VTU College"` in `Marathahalli` (`12.9550, 77.6900`) instead of **Sir M Visvesvaraya Institute of Technology (Sir MVIT)** (`13.151302, 77.609974`, Nellukunte, near Yelahanka / Airport Road).
   - `backend/seed.py` seeds 66 South-Bengaluru-heavy demo students (`student1@demo.com`..`student66@demo.com`) without `is_demo` flags or MVIT USN emails.
4. **Orphaned & Mismatched Artifacts / Scripts:**
   - `backend/ml/traffic_model.joblib` is an obsolete model file from an older synthetic-data version, while `MODEL_PATH` is `backend/ml/models/best_model.joblib`.
   - `run.sh` and `run.bat` still check `backend/ml/traffic_model.joblib` instead of `backend/ml/models/best_model.joblib`.
   - `backend/commutebuddy.db` contains 10,304 unused rows in `traffic_records` from the old synthetic generator.
   - `backend/main.py` triggers `matplotlib` font cache build at import time if `ml.train` is imported without `MPLCONFIGDIR`, slowing startup.
5. **Stale UI & Documentation Copy:**
   - `frontend/app/page.tsx`, `app-shell.tsx`, `how-ai-works.tsx`, `dashboard/page.tsx`, `best-time/page.tsx`, `README.md`, `docs/api.md`, `docs/database-schema.md`, and `docs/modules.md` still claim `"Sample VTU College"`, `"10,000+ synthetic trips"`, `"MAE ~ 3.4 min"`, and `"R² ~ 0.97"`.
6. **Missing Required Features:**
   - No `/backend/config/*.json` files with `"source"` and `"last_verified"` metadata.
   - No college email USN parser (`1MV24IS013@mvit.com`), personal-email `Unverified` flow, OTP demo flow, block/report safety endpoints, or gating phone visibility on accepted requests.
   - No OSRM road-distance client with SQLite cache + throttling + haversine×1.3 fallback.
   - `ml/train.py` uses contemporaneous `Traffic Volume` and `Road Capacity Utilization` from Kaggle CSV instead of strictly pre-trip features (date, area, road, weather, etc.), and has no auto-retrain detection when `traffic_real.csv` changes.
   - No multi-day `Trip` model supporting arbitrary pickup/drop pins (within 2 km pickup, 2 km drop, same direction, 40/40/20 score).
   - No honest MVIT metro-distance / bus-stop / Airport Road corridor handling in Route Planner.
   - No frontend UI for **Log My Commute** (`POST /api/ml/log-commute` has no UI) or **Model Report** (`/model-report`).
   - No `validate.py`, template CSV, `is_demo` cleanup script, or deployment docs.

---

## 3. Fake, Hard-Coded, Synthetic, or Assumed Data Points

| File | What is Fake / Hard-Coded / Assumed | Current Value / Behaviour | How to Replace |
|---|---|---|---|
| `backend/config.py` | `COLLEGE` dict | `"Sample VTU College"`, Marathahalli `(12.955, 77.69)` | Move to `backend/config/colleges.json` with Sir MVIT `(13.151302, 77.609974)`, `source="Google Maps pin, verified by user"`. |
| `backend/config.py` | `METRO_AREAS` set | Hard-coded set of 12 area names (wrongly includes `"Yelahanka"`!) | Move to `backend/config/transit.json` (or `data/transit_stops.csv`) with station coordinates, 2 km proximity check, `source="placeholder estimate - verify"`. |
| `backend/config.py` | `MODE_PARAMS` dict | Hard-coded bus/metro/auto/cab/bike base fare, per-km, speed, wait | Move to `backend/config/fares.json` with `"source": "placeholder estimate - verify"` and `"last_verified": null`. |
| `backend/config.py` | `CO2_PER_KM`, `ROAD_FACTOR`, `AVG_WORKING_DAYS`, `CAB_SEATS` | Hard-coded constants | Move to `backend/config/thresholds.json` with `"source"` and `"last_verified"`. |
| `backend/data/areas.py` | `AREAS` list (23 neighbourhoods) | Hard-coded Python list weighted to South Bengaluru | Move to `backend/config/areas.json` including Yelahanka, Hebbal, Jakkur, Thanisandra, Devanahalli, Yeshwanthpur, Majestic, Whitefield, Indiranagar, Malleshwaram, Rajajinagar + MVIT corridor stops, with `"source"` and `"last_verified"`. |
| `backend/data/areas.py` | `FIRST_NAMES`, `LAST_NAMES`, `BRANCHES` | Hard-coded arrays for fake student generation | Keep in seed helper / `config/colleges.json` branches (`CS`, `IS`, `EC`, `AI`, etc.). |
| `backend/seed.py` | 66 demo users (`student1@demo.com`..`student66@demo.com`) | All `verified=True`, no `is_demo` flag, South Bengaluru areas | Flag `is_demo=True`, seed 25 realistic MVIT students around classmates' areas with `1MV23CS0xx@sirmvit.edu.in` emails, plus purge script `backend/scripts/remove_demo_data.py`. |
| `backend/commutebuddy.db` | `traffic_records` table (10,304 rows) | Legacy synthetic rows (`hour`, `weekday`, `rain`, `travel_minutes`) | Remove dead `traffic_records` usage; keep real Kaggle CSV + `commute_logs` + `traffic_real.csv`. |
| `backend/ml/hourly_profile.py` | `_assumed_raw_multiplier()` | Gaussian bimodal curve peaking 8–10 AM and 5–8 PM (`source="assumed"`) | Replace automatically when `backend/data/traffic_real.csv` is provided (`source="real"`) or `>=5` user `commute_logs` exist (`source="user-logged"`). |
| `backend/data/kaggle/Banglore_traffic_Dataset.csv` | Kaggle traffic dataset (8,936 rows) | Daily only; TTI/Congestion/Capacity heavily censored; partly synthetic | Keep as daily area-severity dataset with honest `dataset_report.md` and UI badges; replace or augment with real Bengaluru traffic CSV if obtained. |
| `backend/utils.py` & `services.py` | `road_distance_km()` | Always `haversine_km * 1.3` | Query public OSRM (`router.project-osrm.org`), cache in SQLite `distance_cache`, throttle requests, fall back to `haversine * 1.3` only on failure. |
| `backend/services.py` | `metro_fare()` | Hard-coded slab table (₹10–₹60) | Load from `backend/config/fares.json` (`metro_slabs`) marked `"placeholder estimate - verify"`. |
| `backend/ml/matching.py` | `CAB_BASE_FARE`, `CAB_PER_KM`, `CLUSTER_RADIUS_KM` | Hard-coded constants (`60`, `18`, `1.6`) | Read from `backend/config/fares.json` and `backend/config/thresholds.json`. |
| `frontend/app/page.tsx` | Hero card mock & stats | Hard-coded `"Jayanagar → Sample VTU College"`, `"23 areas"`, `"66 students"`, `"10k+ traffic records"` | Update to Sir MVIT, real live/config counts, and honest labels. |
| `frontend/components/how-ai-works.tsx` | AI description text | Claims `"10,000+ synthetic trips"` | Update to describe Kaggle daily model + hourly multiplier (`real` / `user-logged` / `assumed`) + DBSCAN matching. |
| `frontend/app/(app)/dashboard/page.tsx` | Chart subtitle | `"from the synthetic traffic history"` | Dynamically show actual hourly profile source badge (`Real data`, `User-logged`, or `Assumed`). |
| `frontend/app/(app)/best-time/page.tsx` | Model inputs card | `"Trained on synthetic Bengaluru traffic..."` | Show real Kaggle features + data source badges + `"estimated from nearby area"` fallback warning. |
