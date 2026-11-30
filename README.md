# CommuteBuddy — Sir MVIT Bengaluru

**Smart Commute Planner, Traffic Best-Time Predictor & Carpool Matcher for Sir M Visvesvaraya Institute of Technology (Sir MVIT) students.**

Zero paid APIs, zero API keys. Uses local Kaggle traffic data, public OSRM routing (cached in SQLite, with `haversine * 1.3` fallback), scikit-learn, FastAPI, Next.js, and OpenStreetMap.

---

## 1. One-Command Startup

```bash
./run.sh          # macOS / Linux
run.bat           # Windows
```

This creates `backend/venv`, installs Python and npm dependencies if missing, seeds Sir MVIT demo data (`backend/commutebuddy.db`) if missing, trains the Kaggle ML model (`backend/ml/models/best_model.joblib`) if missing, and starts:
- **Frontend:** http://localhost:3000
- **Backend API & Swagger Docs:** http://localhost:8000/docs

### Demo Login
- **Primary "Try demo (Sir MVIT)" account:** `1mv23cs001@sirmvit.edu.in` / `demo123`
- 25 seeded MVIT demo students (`is_demo=True`) around Yelahanka, Jakkur, Hebbal, Thanisandra, Devanahalli, Yeshwanthpur, Malleshwaram, Rajajinagar, Majestic, Indiranagar, and Whitefield.
- Remove demo users before live launch:
  ```bash
  cd backend && ./venv/bin/python scripts/remove_demo_data.py
  ```

---

## 2. Architecture

```
+-------------------------------------------------------------------+
|                     Browser (Next.js 16 + React)                  |
|  Landing · Signup/OTP · Login · Dashboard · Route Planner         |
|  Trips & Matches · Best Time · Log Commute · Map · Model Report   |
|  shadcn/ui + Tailwind v4 + recharts + react-leaflet (OSM)         |
+---------------------------------+---------------------------------+
                                  | JSON + JWT Bearer Token
                                  v
+-------------------------------------------------------------------+
|                      FastAPI Backend (:8000)                      |
|  /api/auth  /api/me  /api/areas  /api/config/meta  /api/trips     |
|  /api/route/compare  /api/matches  /api/requests  /api/safety     |
|  /api/dashboard  /api/ml/*                                        |
|                                                                   |
|  config/*.json (single source of truth with source & badges)      |
|  distance.py  --> OSRM (throttled + cached) / haversine * 1.3     |
|  ml/predict   --> Kaggle Pre-Trip Model * Hourly Multiplier       |
|  ml/matching  --> DBSCAN + 40/40/20 Pickup/Drop/Time Score        |
+---------------------------------+---------------------------------+
                                  | SQLAlchemy ORM
                                  v
+-------------------------------------------------------------------+
|                   SQLite (backend/commutebuddy.db)                |
|  users, otp_codes, trips, carpool_requests, user_blocks,          |
|  user_reports, areas, distance_cache, commute_logs                |
+-------------------------------------------------------------------+
```

---

## 3. Data Transparency (Real vs Estimate vs Assumed)

| Component | Badge | Source / Notes |
|---|---|---|
| Sir MVIT coordinates (`13.151302, 77.609974`) | **Real data** | User-verified Google Maps pin (`backend/config/colleges.json`). |
| Allowed domains (`sirmvit.edu.in`, `mvit.com`) | **Real data** | User-specified (`backend/config/email_domains.json`). |
| Road distance & base duration | **Real data** / **Assumed** | Public OSRM (`router.project-osrm.org`, cached in SQLite); falls back to `haversine * 1.3` when offline. |
| Daily area traffic severity model | **Real data** | `Banglore_traffic_Dataset.csv` (8,936 daily rows, strictly pre-trip features, no leakage). Non-covered areas map to nearest Kaggle area (e.g. Hebbal). |
| Hourly time-of-day multiplier | **Real** / **Estimate** / **Assumed** | Priority: `backend/data/traffic_real.csv` -> SQLite `commute_logs` (>=5 logs) -> Assumed bimodal curve (8–10 AM, 5–8 PM). |
| Fares, speeds, transit stops | **Estimate** | Placeholder values in `backend/config/fares.json` and `transit.json` (`source="placeholder estimate - verify"`). |

---

## 4. Running on the Same WiFi (for Live Viva / Phone Demo)

1. Find your laptop's local IP address:
   - macOS: `ipconfig getifaddr en0` (e.g. `192.168.1.42`)
   - Windows: `ipconfig` -> IPv4 Address
2. Start `./run.sh` (or `run.bat`) — the backend binds to `0.0.0.0:8000`.
3. On any phone/laptop on the same WiFi, open `http://192.168.1.42:3000`.
4. `frontend/lib/api.ts` automatically resolves the backend URL to `http://<same-hostname>:8000` when `NEXT_PUBLIC_API_URL` is not set.

---

## 5. Free Deployment (Render Backend + Vercel Frontend)

### Backend on Render (Web Service)
1. Push repository to GitHub.
2. Create a new **Web Service** on Render pointing to `/backend` (or repo root with root dir `backend`):
   - **Build Command:** `pip install -r requirements.txt && python seed.py && python -m ml.train`
   - **Start Command:** `uvicorn main:app --host 0.0.0.0 --port $PORT`
3. Add Environment Variables (see `.env.example`):
   - `COMMUTEBUDDY_SECRET=<long-random-string>`
   - `COMMUTEBUDDY_DEV_OTP=false` (set `true` only for demo mode)
   - `MPLCONFIGDIR=/tmp/matplotlib`

### Frontend on Vercel
1. Import the GitHub repo on Vercel with **Root Directory** = `frontend`.
2. Add Environment Variable:
   - `NEXT_PUBLIC_API_URL=https://<your-render-service>.onrender.com`
3. Deploy!

---

## 6. Project Docs

- [`docs/audit.md`](docs/audit.md) — Initial audit and fake/assumed inventory
- [`docs/dataset_report.md`](docs/dataset_report.md) — Kaggle dataset EDA & leakage analysis
- [`docs/model_card.md`](docs/model_card.md) — ML comparison, split & limitations
- [`docs/database-schema.md`](docs/database-schema.md) — ER diagram & all SQLite tables
- [`docs/api.md`](docs/api.md) — Complete REST API reference
- [`docs/modules.md`](docs/modules.md) — Module list, test cases & limitations
- [`docs/validation.md`](docs/validation.md) — Ground-truth validation (`backend/validate.py`)
- [`docs/demo_script.md`](docs/demo_script.md) — 5-minute presentation script
- [`docs/viva_qa.md`](docs/viva_qa.md) — 25 likely viva questions & answers
