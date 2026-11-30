# Validation Guide & Benchmark (`validate.py`)

## Purpose

`backend/validate.py` compares CommuteBuddy's predicted travel times and estimated fares against observed Google Maps durations and real fares recorded by you.

## CSV Format

Template file: `backend/data/validation_template.csv`

| Column | Required | Example | Notes |
|---|---|---|---|
| `origin` | Yes | `Yelahanka` | Area name matching `backend/config/areas.json` |
| `destination` | Yes | `Sir MVIT Campus (Nellukunte)` | Or any area name in `areas.json` |
| `time` | Yes | `08:15` | 24-hour `HH:MM` departure time |
| `mode` | Optional | `bus` | `bus`, `auto`, `cab`, `bike`, or `metro` (defaults to `cab`) |
| `google_maps_minutes` | Yes | `38` | Observed Google Maps travel duration (minutes) |
| `actual_fare` | Yes | `25` | Actual fare paid (INR) |

## How to Run

```bash
cd backend
./venv/bin/python validate.py
# Or pass your own CSV:
./venv/bin/python validate.py data/my_validation.csv
```

## Interpreting the Output

- **Time MAE (minutes):** average absolute difference between our estimated duration (`OSRM/haversine + Kaggle daily severity + hourly multiplier + wait time`) and Google Maps minutes.
- **Fare MAE (INR):** average absolute difference between our `config/fares.json` estimate and your actual fare.

> **Note:** The rows in `validation_template.csv` are sample placeholder values so you can test the script immediately. Replace them with 10–20 real Google Maps + BMTC/Auto/Cab observations before your final report!
