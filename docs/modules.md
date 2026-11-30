# CommuteBuddy — Modules, Data Sources, Limitations & Test Cases

## 1. Architecture Diagram

```
[Next.js Frontend] ──(JSON + JWT)──► [FastAPI Routers (college_id scoped)]
                                           │
     ┌─────────────────┬───────────────────┼───────────────────┐
     ▼                 ▼                   ▼                   ▼
[Colleges Table] [distance.py]      [ml/predict.py]     [ml/matching.py]
 10 campuses +    OSRM + college-    Kaggle Pre-Trip     DBSCAN + 40/40/20
 admin approval   scoped cache       × Dir/Weekend Curve + cross-college opt
```

---

## 2. Functional Modules

| # | Module | Key Files | Purpose |
|---|---|---|---|
| 1 | Multi-College Registry & Admin | `models.College`, `migrate_multi_college.py`, `routes/colleges.py`, `frontend/app/(app)/admin` | Stores colleges in DB, supports "Add my college" map pin, admin approve/edit/merge & campus switcher. |
| 2 | Config & Transparency | `backend/config/*.json`, `backend/config/__init__.py` | Areas, placeholder fares, transit stops, thresholds & free-flow speed (`38 km/h`) with `source` & `last_verified`. |
| 3 | Auth, USN Parsing & OTP | `backend/routes/auth.py`, `backend/utils.py`, `frontend/app/signup` | Domain + subdomain matching across active colleges, multi-college USN extraction, OTP banner, Unverified flow. |
| 4 | College-Scoped OSRM Distance | `backend/distance.py`, `models.DistanceCache` | Public OSRM throttled (`>=1s`), cached per `college_id`, falls back to `haversine * 1.3`. |
| 5 | Best Time to Leave (ML) | `backend/ml/train.py`, `predict.py`, `hourly_profile.py`, `frontend/app/(app)/best-time` | Leakage-free Kaggle daily model × direction/weekend-aware hourly curve (`>= 1.0`), AM/PM chart tabs, dev Sanity Check. |
| 6 | Route Planner | `backend/services.py`, `backend/routes/route.py`, `frontend/app/(app)/planner` | Compares modes using college coordinates, honest <2 km Metro/Bus availability, dynamic common pickups. |
| 7 | Trips & Carpool Matching | `backend/routes/trips.py`, `backend/ml/matching.py`, `frontend/app/(app)/matches` | Default college-scoped matching + optional cross-college corridor toggle; 40/40/20 score; DBSCAN. |
| 8 | Requests & Safety | `backend/routes/requests.py`, `backend/routes/safety.py` | Phone hidden until accepted, report, block, emergency contact. |
| 9 | Log Commute, Map & Dashboard | `routes/ml.py`, `routes/dashboard.py`, `frontend/app/(app)/*` | Commute logging counter, OpenStreetMap pickup-to-drop lines, college-scoped dashboard metrics. |

---

## 3. Data Sources & Honesty Labels

| Data Item | Badge | Source / Notes |
|---|---|---|
| Sir MVIT coordinates (`13.151302, 77.609974`) | **Real data** | User-verified Google Maps pin. |
| Other 9 Bengaluru colleges (RVCE, BMSCE, etc.) | **Estimate** | `source: "seed estimate - verify"` — verify domains & coordinates before production. |
| Road distances | **Real data** / **Assumed** | Public OSRM (cached per college); `haversine * 1.3` fallback offline. |
| Daily area traffic severity | **Real data** | Kaggle `Banglore_traffic_Dataset.csv` (8,936 rows, pre-trip features only). |
| Hourly curve | **Real** / **Estimate** / **Assumed** | `traffic_real.csv` -> `commute_logs` (>=5) -> Assumed curve (`>= 1.0` off-peak, direction & weekend scaled). |
| Fares & transit stops | **Estimate** | Placeholder values marked `"placeholder estimate - verify"`. |

---

## 4. Limitations

1. Kaggle dataset is daily-only and partly synthetic (`R² ≈ 0.0385` without leakage); direction, rain (`1.18×`), and weekend relief are explicit heuristic multipliers in `config/thresholds.json`.
2. Non-covered Kaggle areas map to the nearest covered Kaggle area (`"estimated from nearby area"`).
3. Coordinates & email domains of the 9 non-MVIT seeded colleges are marked `"seed estimate - verify"`.
4. Placeholder fares and stops need local verification.
5. Demo OTP prints to console / dev banner instead of sending real SMTP email.

---

## 5. Test Cases Table (`pytest -v`)

| ID | Test File & Case | Verified Behaviour | Status |
|---|---|---|---|
| TC-01 | `test_best_time.py::test_output_shape_and_no_nan_or_negative` | 42 slots, `is_best`, `is_usual`, `best >= free_flow`, no NaNs | Pass |
| TC-02 | `test_best_time.py::test_monotonic_sanity_peak_slower_than_6am` | `08:30` and `18:00` slower than `06:00` | Pass |
| TC-03 | `test_best_time.py::test_rain_not_faster_than_dry` | Rain strictly increases duration & severity | Pass |
| TC-04 | `test_best_time.py::test_longer_distance_not_faster` | Whitefield > Yelahanka distance & duration | Pass |
| TC-05 | `test_best_time.py::test_each_input_changes_output` | Origin, dest, weekend, month, rain, direction all alter predictions | Pass |
| TC-06 | `test_best_time.py::test_unseen_area_fallback_and_already_best_message` | Unseen area maps to Hebbal (`fallback=True`); 0-min saved message | Pass |
| TC-07 | `test_multi_college.py::test_domain_detection_exact_uppercase_subdomain_unknown` | Handles uppercase, subdomains (`cs.rvce.edu.in`), and Gmail | Pass |
| TC-08 | `test_multi_college.py::test_usn_parsing_for_3_colleges` | Parses `1MV24IS013`, `1RV23CS045`, `1BM22EC012` | Pass |
| TC-09 | `test_multi_college.py::test_college_scoping_isolation` | MVIT, RVCE, and BMSCE students see only same-college matches | Pass |
| TC-10 | `test_multi_college.py::test_best_time_non_mvit_college_uses_its_drop_coordinates` | RVCE `best-time` uses RVCE coords (`Kengeri->RVCE` < `Kengeri->MVIT`) | Pass |
| TC-11 | `test_multi_college.py::test_migration_preserves_legacy_data` | Legacy DB migrated safely with backup & MVIT assignment | Pass |
