# Best Time to Leave — Diagnostic & Root-Cause Report

**Date:** 2026-12-01  
**Scope:** Reproduced `POST /api/ml/best-time` across 10 combinations (origins, weekday vs weekend, dry vs rain, morning vs evening, reverse direction) and inspected `frontend/app/(app)/best-time/page.tsx` + `backend/ml/*`.

---

## 1. Reproduction Summary (Before Fix)

| # | Origin → Destination | Date | Rain | Usual | Dist | Free-Flow | Severity | Best (Min) | Usual (Min) | Saved | Observed Issue |
|---|---|---|---|---|---:|---:|---:|---|---:|---:|---|
| 1 | Yelahanka → Sir MVIT | Tue `2026-12-01` | No | `08:30` | 7.56 km | 9.1m | 1.245 | `06:00` (8m) | 17m | 9m | Best (8m) < Free-flow (9.1m)! Unrealistic speed (~57 km/h). |
| 2 | Yelahanka → Sir MVIT | Tue `2026-12-01` | **Yes** | `08:30` | 7.56 km | 9.1m | 1.253 | `06:00` (8m) | **17m** | 9m | **Rain toggle changed nothing** (17m vs 17m; +0.6% severity). |
| 3 | Yelahanka → Sir MVIT | **Sat `2026-12-05`** | No | `08:30` | 7.56 km | 9.1m | 1.245 | `06:00` (8m) | **17m** | 9m | **Weekend identical to Tuesday** (date/weekday effectively ignored). |
| 4 | **Sir MVIT → Yelahanka** | Tue `2026-12-01` | No | `17:30` | 7.56 km | 9.1m | 1.245 | `20:45` (8m) | 15m | 7m | **Direction ignored:** `morn=8-17m, eve=8-18m` identical to inbound! |
| 5 | Hebbal → Sir MVIT | Tue `2026-12-01` | No | `08:30` | 16.8 km | 20.2m | 1.245 | `06:00` (18m) | 38m | 20m | Best (18m) < Free-flow (20.2m). |
| 6 | Whitefield → Sir MVIT | Tue `2026-12-01` | No | `08:30` | 32.82 km | 39.4m | 1.216 | `06:00` (35m) | 72m | 37m | Best (35m) < Free-flow (39.4m). |
| 7 | Majestic → Sir MVIT | Tue `2026-12-01` | No | `08:30` | 25.82 km | 31.0m | 1.292 | `06:00` (29m) | 60m | 31m | Best (29m) < Free-flow (31.0m). |
| 8 | Devanahalli → Sir MVIT | Tue `2026-12-01` | No | `08:30` | 19.82 km | 23.8m | 1.245 | `06:00` (22m) | 44m | 22m | Best (22m) < Free-flow (23.8m). |
| 9 | Devanahalli → Sir MVIT | Tue `2026-12-01` | No | `18:00` | 19.82 km | 23.8m | 1.245 | `20:45` (22m) | 46m | 24m | Always picks boundary `20:45`. |
| 10 | Yelahanka → Sir MVIT | Tue `2026-12-01` | No | `06:00` | 7.56 km | 9.1m | 1.245 | `06:00` (8m) | 8m | 0m | Usual slot not highlighted on chart. |

---

## 2. Root Causes Identified (Checklist a–j)

1. **(a) Same output across weekday/weekend & rain:**
   - *Cause:* In `Banglore_traffic_Dataset.csv`, synthetic weekday speeds are flat (`39.24` Mon vs `39.59` Sat) and `Rain` vs `Clear` differs by only `0.19 km/h` (`39.28` vs `39.47`). `LinearRegression` therefore assigns near-zero effect to `weekday`, `is_weekend`, and `rain`. Meanwhile `hourly_profile.py` applied the exact same curve on weekends and rainy days.
   - *Fix:* Keep the Kaggle model honest, and apply configurable **weekday/weekend factors** (`config/thresholds.json`) plus a realistic **rain congestion multiplier** (`1.18×`) when `rain=True`, plus seasonal/month factor if model slope is flat.

2. **(b) Best slot & boundary behavior:**
   - *Cause:* The assumed curve monotonically decreased toward `06:00` and `20:45` regardless of direction, and `slots` did not mark `is_usual`.
   - *Fix:* Model direction-aware morning/evening curves (`to_college` vs `from_college`), mark both `is_best` and `is_usual` on slots, and show a clear plain-language message when the user's usual departure is already optimal (`savings_minutes == 0`).

3. **(c) Unrealistic travel times (faster than free-flow!):**
   - *Cause:* `FREE_FLOW_SPEED_KMPH` was `50.0 km/h` (too fast for Bengaluru arterial roads), AND `hourly_profile.py` normalised the `06:00–21:00` mean to `1.0`, pushing off-peak multipliers down to `0.736`. Thus `severity (1.245) * 0.736 = 0.916 < 1.0`, predicting `8 min` when free-flow was `9.1 min`!
   - *Fix:* Set realistic Bengaluru free-flow speed in `config/thresholds.json` (`38.0 km/h`, or use OSRM base speed when available), clamp `severity` in `[1.0, 4.0]`, and keep off-peak `hourly_multiplier >= 1.0` (baseline `1.0` at 6 AM / late evening, rising during peak hours) so `predicted_minutes >= free_flow_minutes` always holds!

4. **(d) Origin / destination / date ignored on UI:**
   - *Cause:* `frontend/app/(app)/best-time/page.tsx` had **no date picker**, so `date` always defaulted to today and users couldn't test weekends or different months. In `predict_trip()`, origin and destination were averaged symmetrically (`50/50`), ignoring route direction.
   - *Fix:* Add a `Date` input on the Best Time page; pass `date` explicitly; weight origin/destination + direction in `predict_trip()`.

5. **(e) Direction ignored (`area -> college` vs `college -> area`):**
   - *Cause:* `hourly_profile.py` had no concept of trip direction.
   - *Fix:* Detect direction (`to_college` / `inbound` vs `from_college` / `outbound` vs `cross_city`), and apply directional peak weights: morning peak (`08:00–10:00`) is stronger inbound (`to_college`), while evening peak (`17:00–20:00`) is stronger outbound (`from_college`), so morning and evening curves genuinely differ by direction!

6. **(f) Feature loading from saved bundle:**
   - *Cause:* `predict.py` duplicated `FEATURES` as a module constant instead of reading `feature_list.json` saved alongside `best_model.joblib`.
   - *Fix:* Load `feature_list.json` from `MODELS_DIR` alongside `best_model.joblib` and `metadata.json`. Unseen categories map to the nearest Kaggle area and flag `"estimated from nearby area"`.

7. **(g) Frontend chart & UX gaps:**
   - *Cause:* Plotting `06:00–11:00` and `16:00–21:00` on one continuous line drew a false diagonal bridge across `11:00 -> 16:00`; `usual_departure` wasn't highlighted; toggling `Rainy day` didn't refetch; no dev-mode Sanity Check panel existed against `validation_template.csv`.
   - *Fix:* Render **Morning (06:00–11:00)** and **Evening (16:00–21:00)** cleanly (toggleable or side-by-side / separated charts without a fake 11 AM→4 PM bridge), highlight both `Best` and `Usual` reference lines, auto-refetch when `rain` or `date` toggles, show explicit data-source badges, and add a dev-mode **Sanity Check vs Google Maps** panel reading `validation_template.csv`.

8. **(h) Time saved baseline:**
   - *Cause:* Selecting a midday `usual_departure` (e.g. `13:00`) fell back to evening slots, comparing 1 PM against 8:45 PM.
   - *Fix:* Match morning (`< 12:00`) against `06:00–11:00`, evening (`>= 12:00`) against `16:00–21:00`, compute `savings_minutes = max(usual_minutes - best_minutes, 0)`, and return a clear message when `savings_minutes == 0`.

9. **(i) Rain toggle barely moved numbers:**
   - *Fix:* Apply configurable rain multiplier (`1.18` from `config/thresholds.json`) on top of the model's weather prediction so rainy commutes realistically take ~18–20% longer.

10. **(j) Missing sanity clamps:**
    - *Fix:* Clamp `severity` to `[1.0, 4.0]`, `hourly_multiplier` to `[1.0, 2.5]` (so times never fall below free-flow), and `predicted_minutes >= ceil(free_flow_minutes)` with a clean upper sanity bound (`<= 300` min).
