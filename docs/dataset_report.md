# Dataset report — Bangalore City Traffic Dataset

## Source and licence

- **Dataset:** *Bangalore City Traffic Dataset* (Kaggle, author `preethamgouda`).
- **File used:** `backend/data/kaggle/Banglore_traffic_Dataset.csv`.
- **Licence:** **I will confirm the exact licence on the Kaggle dataset page before redistributing.** This report does not assert a licence; the CSV is used locally for a college mini-project demo.
- **No API keys / no network calls** are used for ML training.

## What is in the file

| Item | Value |
|---|---|
| Rows | **8,936** |
| Columns | **16** |
| Unique dates | **952** |
| Date range | **2022-01-01 → 2024-08-09** |
| Areas | **8** |
| Roads / intersections | **16** (2 per area) |
| Missing values | **0** |
| Exact duplicate rows | **0** |
| Duplicate (Date, Area, Road) | **0** |

### Columns

| Column | Type | Meaning / notes |
|---|---|---|
| `Date` | date | Daily record date. **No hour or time column exists.** |
| `Area Name` | text | One of 8 Bengaluru areas. |
| `Road/Intersection Name` | text | One of 2 roads per area. |
| `Traffic Volume` | int | Vehicles counted (4,233–72,039). **Contemporaneous (excluded to prevent leakage).** |
| `Average Speed` | float | km/h (20.0–89.79). **Continuous, uncapped — chosen target.** |
| `Travel Time Index` | float | 1.0–1.5, **58.5% of rows are exactly 1.5** (censored). |
| `Congestion Level` | float | 0–100, **43.5% of rows are exactly 100** (censored). |
| `Road Capacity Utilization` | float | %, **73.7% of rows are exactly 100** (censored). **Contemporaneous (excluded).** |
| `Incident Reports` | int | Count 0–10. **Contemporaneous (excluded).** |
| `Environmental Impact` | float | Index 58.5–194.1. **Derived / contemporaneous (excluded).** |
| `Public Transport Usage` | float | % 10.0–80.0. **Contemporaneous (excluded).** |
| `Traffic Signal Compliance` | float | % 60.0–100.0. **Contemporaneous (excluded).** |
| `Parking Usage` | float | % 50.0–100.0. **Contemporaneous (excluded).** |
| `Pedestrian and Cyclist Count` | int | 66–243. **Contemporaneous (excluded).** |
| `Weather Conditions` | text | Clear (5,426), Overcast (1,296), Fog (959), Rain (827), Windy (428). |
| `Roadwork and Construction Activity` | text | No (8,054), Yes (882). |

## Is it daily or hourly?

**Daily.** There is no hour/time column. Each row represents one road on one date. Therefore, we use a two-part design:

1. **Area severity model (real Kaggle data, strictly pre-trip features):** predicts daily road/area `Average Speed` (km/h) from `area`, `road`, `weather`, `roadwork`, `weekday`, `month`, and `is_weekend`.
2. **Hourly multiplier profile:** scales the daily severity across 15-minute slots (`06:00–11:00` and `16:00–21:00`) using, in priority order:
   - `backend/data/traffic_real.csv` (`source = "real"`)
   - User-logged commutes in SQLite `commute_logs` (`>= 5` rows, `source = "user-logged"`)
   - Clearly labelled **ASSUMED** curve peaking 8–10 AM and 5–8 PM (`source = "assumed"`).
3. **Travel time formula:** `travel_minutes = (distance_km / 50 * 60) * severity * hourly_multiplier`, where `distance_km` comes from OSRM (cached in SQLite) or `haversine * 1.3` fallback.

## Data-quality issues

1. **Travel Time Index is censored:** 58.5% of rows equal `1.5`.
2. **Congestion Level & Road Capacity Utilization are censored:** 43.5% and 73.7% equal `100`.
3. **No hour-of-day column:** hourly variation cannot be learned from this CSV.
4. **Noisy / partly synthetic daily speeds:** once contemporaneous columns (`Traffic Volume`, `Road Capacity Utilization`, `Incident Reports`) are properly excluded to prevent leakage, pre-trip features explain ~4% of variance (`R² ≈ 0.0385`), which we report honestly.
5. **Only 8 Bengaluru areas covered:** areas near Sir MVIT (`Nellukunte`, `Yelahanka`, `Jakkur`, `Thanisandra`, `Devanahalli`) are outside the 8 covered areas and fall back to **Hebbal** (flagged `"estimated from nearby area"`).
