# Model Card — CommuteBuddy Traffic Speed & Best-Time Predictor

## Model Overview

- **Task:** Predict daily road-level `Average Speed` (km/h) using **strictly pre-trip features** (zero contemporaneous leakage), then convert to a traffic severity factor and scale by an hourly multiplier curve.
- **Training script:** [`backend/ml/train.py`](../backend/ml/train.py)
- **Inference module:** [`backend/ml/predict.py`](../backend/ml/predict.py)
- **Saved artifacts:**
  - `backend/ml/models/best_model.joblib`
  - `backend/ml/models/preprocessor.joblib`
  - `backend/ml/models/feature_list.json`
  - `backend/ml/models/metadata.json`
  - `backend/ml/reports/*.png` (6 charts) and `metrics.json`

## Data & Split

- **Dataset:** `backend/data/kaggle/Banglore_traffic_Dataset.csv` (8,936 rows, `2022-01-01` to `2024-08-09`, 8 areas, 16 roads).
- **Time-based split (no random-split leakage):**
  - **Train:** 6,837 rows (`2022-01-01` → `2023-12-31`)
  - **Holdout Test:** 2,099 rows (`2024-01-01` → `2024-08-09`)
- **Cross-validation:** 3-fold `TimeSeriesSplit` on the training set.

## Features & Leakage Prevention

- **Target:** `Average Speed` (km/h, range 20.0–89.79 km/h).
- **Pre-trip features used (7):** `area`, `road`, `weather`, `roadwork`, `weekday`, `month`, `is_weekend`.
- **Excluded to prevent leakage:** `Travel Time Index`, `Congestion Level`, `Traffic Volume`, `Road Capacity Utilization`, `Incident Reports`, `Environmental Impact`, `Public Transport Usage`, `Traffic Signal Compliance`, `Parking Usage`, `Pedestrian and Cyclist Count`.

## Model Comparison (Holdout Test Set)

| Model | CV MAE (km/h) | Test MAE (km/h) | Test RMSE (km/h) | Test R² | Selected |
|---|---:|---:|---:|---:|:---:|
| **LinearRegression** | **8.443** | **8.345** | **10.436** | **0.0385** | **Yes** |
| Ridge (`alpha=1.0`) | 8.443 | 8.345 | 10.436 | 0.0385 | |
| Tuned GradientBoosting | 8.458 | 8.347 | 10.430 | 0.0395 | |
| GradientBoosting (default) | 8.630 | 8.358 | 10.463 | 0.0336 | |
| RandomForest | 8.633 | 8.462 | 10.580 | 0.0118 | |

*Selection criterion:* lowest `TimeSeriesSplit` CV MAE on the training set (`LinearRegression`, CV MAE 8.443 km/h).

## Travel Time Conversion & Hourly Multiplier

1. `severity = clamp(50.0 / predicted_speed_kmph, 1.0, 3.0)` (50.0 km/h is the ~90th percentile free-flow reference speed).
2. `free_flow_minutes = distance_km / 50.0 * 60` (`distance_km` from cached OSRM or `haversine * 1.3`).
3. `predicted_minutes = free_flow_minutes * severity * hourly_multiplier`.
4. `hourly_multiplier` priority:
   - `backend/data/traffic_real.csv` (`Real data`)
   - SQLite `commute_logs` (`>= 5` rows, `User-logged`)
   - Assumed bimodal curve peaking 8–10 AM and 5–8 PM (`Assumed`).

## Limitations & Ethical Use

- **Low R² (~0.04):** Expected and honest once contemporaneous sensors (`Traffic Volume`, `Road Capacity Utilization`) are removed from daily synthetic/noisy data. Do not treat outputs as exact minute-level guarantees.
- **Daily-only Kaggle data:** Peak-hour recommendations depend on the hourly multiplier source (`real` vs `user-logged` vs `assumed`), which is always shown as a badge in the UI.
- **Geographic coverage:** Sir MVIT (`Nellukunte`), `Yelahanka`, `Jakkur`, `Thanisandra`, and `Devanahalli` are not in the 8 Kaggle areas and fall back to **Hebbal**, clearly flagged `"estimated from nearby area"`.
