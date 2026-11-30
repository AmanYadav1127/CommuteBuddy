# CommuteBuddy — 25 Viva Questions & Answers

### Architecture & Config
1. **Q: Why does CommuteBuddy have zero paid APIs or API keys?**  
   **A:** For a college mini-project, paid APIs (Google Maps Distance Matrix, SMS OTP, commercial transit feeds) require billing and expire. We use free OpenStreetMap tiles, the public OSRM routing server cached in SQLite (with `haversine * 1.3` fallback), a local Kaggle traffic CSV, and console/dev-banner OTPs.
2. **Q: Why did you move settings into `/backend/config/*.json`?**  
   **A:** Having a single JSON source of truth (`colleges.json`, `areas.json`, `fares.json`, `transit.json`, `thresholds.json`, `email_domains.json`) lets us change colleges, fares, or domains without editing Python logic, and lets every config entry carry `source`, `data_badge`, and `last_verified` metadata.
3. **Q: How easily can a second college be added?**  
   **A:** Add an entry to `backend/config/colleges.json` and its email domain/USN code to `email_domains.json`. Matching already filters by `User.college`.

### Authentication, USN Parsing & Safety
4. **Q: How does USN parsing work during signup?**  
   **A:** `parse_email_and_usn()` in `backend/utils.py` applies a case-insensitive regex (`1MV24IS013`) to the email local part: `MV` = college code, `24` = admission year 2024, `IS` = branch, `013` = roll. It estimates current semester from admission year and today's date (Aug–Dec = odd sem, Jan–Jul = even sem) and lets the student edit it.
5. **Q: What is the difference between Verified and Unverified accounts?**  
   **A:** Students who verify an allowed MVIT domain (`sirmvit.edu.in`, `mvit.com`) + OTP become `verified_college` and only match with verified students of MVIT. Personal-email users (Gmail) choose a college manually, get an `Unverified` badge, and match only within their chosen college with `Unverified` clearly shown.
6. **Q: How are passwords and phone numbers protected?**  
   **A:** Passwords are salted and hashed with PBKDF2-HMAC-SHA256 (200,000 iterations). Phone numbers are masked in API responses (`••••••3211`) and revealed ONLY after a `CarpoolRequest` reaches `status == "accepted"`.
7. **Q: What happens when a student blocks or reports someone?**  
   **A:** `user_blocks` excludes both users from each other's `/api/matches` and blocks new `/api/requests` (`403 Forbidden`). `user_reports` logs safety complaints in SQLite.

### OSRM Road Distance
8. **Q: Why use OSRM instead of straight-line Haversine distance?**  
   **A:** Straight-line distance ignores Bengaluru's road network and flyovers. OSRM returns actual driving distance and free-flow duration along NH-44 / city roads.
9. **Q: How do you prevent hitting OSRM rate limits or failing offline?**  
   **A:** `backend/distance.py` uses a thread lock enforcing >= 1 second between outbound OSRM calls, caches every result in SQLite `distance_cache`, and falls back to `haversine * 1.3` on network failure, labelling the response `"osrm"` or `"haversine_fallback"`.

### Machine Learning & Data Honesty
10. **Q: Why did you choose `Average Speed` instead of `Travel Time Index` as the ML target?**  
    **A:** In `Banglore_traffic_Dataset.csv`, 58.5% of `Travel Time Index` values are censored at `1.5` and 43.5% of `Congestion Level` values are capped at `100`. `Average Speed` is continuous (`20.0–89.79 km/h`) and converts cleanly to severity (`50.0 / predicted_speed`).
11. **Q: Why did you exclude `Traffic Volume` and `Road Capacity Utilization` from the model?**  
    **A:** They are contemporaneous measurements recorded *on* that day—not known before a student leaves home. Using them causes data leakage. Excluding them leaves strictly pre-trip features (`area`, `road`, `weather`, `roadwork`, `weekday`, `month`, `is_weekend`).
12. **Q: Why is the test R² around `0.0385`?**  
    **A:** Once contemporaneous leakage is removed, the daily synthetic/aggregated Kaggle dataset has high day-to-day variance and no hour-of-day column. Reporting the true R² (~0.04) and MAE (~8.35 km/h) on a time-based holdout split (`>= 2024-01-01`) is scientifically honest rather than inflating metrics with leakage.
13. **Q: Why did you use a time-based split instead of a random 80/20 split?**  
    **A:** Traffic data is temporal. A random split leaks future dates into training; splitting at `2024-01-01` tests the model strictly on future unseen dates (`2,099` test rows).
14. **Q: How do you predict 15-minute departure slots if the Kaggle CSV is daily-only?**  
    **A:** We multiply three components: `free_flow_minutes (distance / 50 * 60) × daily_area_severity (Kaggle model) × hourly_multiplier`.
15. **Q: Where does the hourly multiplier come from?**  
    **A:** `backend/ml/hourly_profile.py` checks in priority order: (1) `backend/data/traffic_real.csv` (`Real data`), (2) `>= 5` student trips in `commute_logs` (`User-logged`), (3) an explicitly labelled **Assumed** bimodal curve peaking 8–10 AM and 5–8 PM.
16. **Q: How does the system handle areas missing from the Kaggle file, like Yelahanka or Sir MVIT?**  
    **A:** `ml/area_mapping.py` maps missing areas to the nearest covered Kaggle area by Haversine distance (e.g., Yelahanka & Sir MVIT -> `Hebbal`) and sets `fallback=True` so the UI shows `"Estimated from nearby area"`.
17. **Q: Does the backend retrain automatically if `traffic_real.csv` is added or edited?**  
    **A:** Yes. `hourly_profile.py` stores the SHA-256 hash of `traffic_real.csv` in `hourly_profile_meta.json` and rebuilds automatically whenever the file appears, changes, or is deleted; `POST /api/ml/retrain` also triggers a full model + profile rebuild.

### Carpool Matching & Clustering
18. **Q: What hard constraints must two students satisfy to match?**  
    **A:** Same college (plus verification rules), not blocked, overlapping days of week, pickup distance <= 2 km, drop distance <= 2 km, departure within ±20 minutes, and same travel direction (displacement cosine similarity >= 0.5).
19. **Q: How is the match score calculated?**  
    **A:** Weighted linear combination: `40% × pickup_closeness + 40% × drop_closeness + 20% × time_closeness`, scaled 0–100%.
20. **Q: Why use DBSCAN instead of K-Means for clustering?**  
    **A:** K-Means forces you to choose `K` clusters in advance and assigns distant outliers to clusters. DBSCAN (`eps = 2 km` with Haversine metric) discovers natural neighbourhood density clusters automatically and marks isolated riders as noise (`-1`).

### Route Planner, Validation & Deployment
21. **Q: Why doesn't Namma Metro appear for routes to Sir MVIT?**  
    **A:** `nearest_transit_stops()` checks if both origin and destination are within `2.0 km` of a station in `config/transit.json`. Sir MVIT (Nellukunte) is ~15.7 km from Yeshwanthpur Metro, so we honestly explain that instead of fabricating a Metro option.
22. **Q: How did you catch and fix travel-time overestimation in the planner?**  
    **A:** Running `backend/validate.py` showed that multiplying congested city speeds (~18 km/h) by the ~1.9× traffic multiplier double-counted congestion. Setting `fares.json` speeds to free-flow speeds reduced `validate.py` Time MAE from 41.8 min to 16.8 min on the sample CSV.
23. **Q: How does `Log My Commute` improve the app over time?**  
    **A:** Each logged commute saves actual departure, arrival, duration, mode, and fare to SQLite. Once 5+ commutes exist (without `traffic_real.csv`), `hourly_profile.py` normalises each origin-destination pair and replaces the assumed curve with real student timings.
24. **Q: How do you remove demo students before deploying for real MVIT students?**  
    **A:** All seeded students are flagged `is_demo=True`. Running `python backend/scripts/remove_demo_data.py` deletes all demo users and their trips/requests/logs cleanly.
25. **Q: How does "same WiFi" testing work during a live demo?**  
    **A:** `run.sh` binds FastAPI on `0.0.0.0:8000`, and `frontend/lib/api.ts` defaults to `window.location.hostname:8000` when `NEXT_PUBLIC_API_URL` is unset, so any phone on the same WiFi opening `http://<laptop-ip>:3000` connects seamlessly.
