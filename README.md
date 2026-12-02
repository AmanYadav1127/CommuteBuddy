# CommuteBuddy — Multi-College Bengaluru Commute & Carpool Assistant

**Smart Commute Planner, ML Best-Time Predictor & Multi-Tenant Carpool Matcher for Bengaluru college students (Sir MVIT, RVCE, BMSCE, PESU, DSCE, MSRIT, BNMIT, Christ, Jain, Presidency & custom campuses).**

Zero paid APIs, zero API keys. Uses local Kaggle traffic data, public OSRM routing (cached per college in SQLite, with `haversine * 1.3` fallback), scikit-learn, FastAPI, Next.js, and OpenStreetMap.

---

## 1. Setup, Secrets & One-Command Startup

Copy the example environment file before starting in production (a local dev `.env` is ignored by git):

```bash
cp backend/.env.example backend/.env
```

Set a strong `JWT_SECRET` in `backend/.env`, keep `DEMO_MODE=false` & `COOKIE_SECURE=true` in HTTPS production, and optionally change `DATABASE_URL` to MySQL later (`mysql+pymysql://...`) without changing application code.

```bash
./run.sh          # macOS / Linux
run.bat           # Windows
```

Starts:
- **Frontend:** http://localhost:3000
- **Backend API & Swagger Docs:** http://localhost:8000/docs

### Demo Accounts
All 30 demo students (`10` each for **Sir MVIT**, **RVCE**, and **BMSCE**, flagged `is_demo=True`) use password **`demo123`**:
- **Sir MVIT:** `1mv23cs001@sirmvit.edu.in` / `demo123`
- **RVCE:** `1rv23cs001@rvce.edu.in` / `demo123`
- **BMSCE:** `1bm23cs001@bmsce.ac.in` / `demo123`
- **Admin (college approval, edit, merge, campus switcher):** `admin@commutebuddy.in` / `admin123`

Remove demo users before live launch:
```bash
cd backend && ./venv/bin/python scripts/remove_demo_data.py
```

---

## 2. Multi-College Architecture

- **`colleges` table:** Stores name, short name, city, lat/lng, allowed `email_domains` (JSON list, supporting subdomains), `usn_code`, `usn_pattern`, `is_active`, `source`, and `last_verified`.
- **Automatic domain & USN detection:** Matching an email domain against active colleges assigns `college_id` and parses VTU USNs (`1MV24IS013`, `1RV23CS045`, `1BM22EC012`, etc.).
- **"Add my college" flow:** Users whose college isn't listed submit their campus with a react-leaflet map pin; saved with `is_active=False` (`"Unverified, college pending"`) for admin approval at `/admin`.
- **College scoping:** All trips, matching, requests, dashboards, route planning, best-time predictions, and `distance_cache` entries are scoped by `college_id`, with an optional `"Cross-college corridor"` switch (off by default) in Matches.

---

## 3. Best Time to Leave Formula (Diagnosed & Fixed)

`travel_minutes = free_flow_minutes × severity × hourly_multiplier`

- `free_flow_minutes`: road distance (OSRM cached or `haversine * 1.3`) ÷ `38.0 km/h` (from `config/thresholds.json`).
- `severity`: daily area severity from the leakage-free Kaggle model (`[1.0, 4.0]`), weighted `0.6 × origin + 0.4 × destination`, adjusted by rain (`1.18×`) and weekend relief (`0.75`).
- `hourly_multiplier`: anchored `>= 1.0` off-peak (`traffic_real.csv` > `commute_logs` >= 5 > assumed curve), scaled by commute direction (`to_college` boosts AM rush; `from_college` boosts PM rush) and weekend peak relief.

---

## 4. Docs & Tests

- [`docs/security.md`](docs/security.md) — Security controls, threat matrix, limitations & pre-deployment checklist
- [`docs/ui_notes.md`](docs/ui_notes.md) — UI design system, shared vs solo planner & accessibility notes
- [`docs/besttime_debug.md`](docs/besttime_debug.md) — Part A diagnosis, root causes & fixes
- [`docs/audit.md`](docs/audit.md) — Codebase audit & fake/assumed inventory
- [`docs/dataset_report.md`](docs/dataset_report.md) — Kaggle dataset EDA & leakage analysis
- [`docs/model_card.md`](docs/model_card.md) — ML comparison, split & limitations
- [`docs/database-schema.md`](docs/database-schema.md) — Multi-college ER diagram & tables
- [`docs/api.md`](docs/api.md) — Complete REST API reference
- [`docs/modules.md`](docs/modules.md) — Module list, data sources, limitations & test cases
- [`docs/validation.md`](docs/validation.md) — Ground-truth validation (`backend/validate.py`)
- [`docs/demo_script.md`](docs/demo_script.md) — 5-minute presentation script
- [`docs/viva_qa.md`](docs/viva_qa.md) — Viva Q&A (including ML debugging & multi-tenancy)

Run backend tests:
```bash
cd backend && ./venv/bin/pytest -v
```
