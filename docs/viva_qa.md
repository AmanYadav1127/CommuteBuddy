# CommuteBuddy — Viva Questions & Answers (ML, Best-Time & Multi-College)

### Part A: Best Time to Leave Debugging & ML
1. **Q: What bugs did you find when auditing Best Time to Leave?**  
   **A:** (1) Off-peak multipliers below 1.0 made `best_minutes` faster than `free_flow_minutes`; (2) `50 km/h` free-flow was unrealistic for Bengaluru; (3) weekday vs weekend and dry vs rain produced identical/invisible changes because Kaggle's synthetic daily rows are flat across weekday and weather; (4) commute direction (`to_college` vs `from_college`) was ignored; (5) the frontend bridged 11 AM to 4 PM on one continuous line and had no date input.
2. **Q: How did you fix unrealistic predicted travel times?**  
   **A:** We set `free_flow_speed_kmph = 38.0` in `config/thresholds.json`, anchored off-peak `hourly_multiplier >= 1.0` (10th percentile baseline), and clamped `predicted_minutes >= ceil(free_flow_minutes)`.
3. **Q: How do morning and evening predictions differ by direction?**  
   **A:** `detect_direction()` checks whether origin or destination is the campus (`to_college` vs `from_college`). `to_college` boosts the morning rush (`1.12×`) and softens evening (`0.85×`), while `from_college` boosts evening rush (`1.15×`).
4. **Q: Why did you exclude `Traffic Volume` and `Road Capacity Utilization` from ML training?**  
   **A:** They are contemporaneous daily measurements not known before departure—including them causes data leakage. Keeping strictly pre-trip features (`area`, `road`, `weather`, `roadwork`, `weekday`, `month`, `is_weekend`) gives an honest holdout R² of `0.0385` and MAE of `8.345 km/h`.
5. **Q: Why choose `Average Speed` instead of `Travel Time Index`?**  
   **A:** 58.5% of Kaggle `Travel Time Index` rows are censored at `1.5`, whereas `Average Speed` is continuous (`20.0–89.79 km/h`).
6. **Q: How does `hourly_profile.py` pick its data source?**  
   **A:** Priority: (1) `backend/data/traffic_real.csv` (`Real data`), (2) `>= 5` rows in SQLite `commute_logs` (`User-logged`), (3) explicitly labelled **Assumed** curve.
7. **Q: How do you ensure training and prediction features never drift?**  
   **A:** `predict.py` loads `feature_list.json` directly from `ml/models/` alongside the scikit-learn `Pipeline` (`best_model.joblib`, which bundles the `OneHotEncoder(handle_unknown="ignore")`).

### Part B: Multi-College Support
8. **Q: How did you migrate from single-college MVIT to multi-college without losing data?**  
   **A:** `migrate_multi_college.py` backs up `commutebuddy.db`, creates the `colleges` table, adds `college_id` to `users`, `trips`, `carpool_requests`, `commute_logs`, and `distance_cache`, seeds 10 colleges, and assigns all existing records to MVIT's `college_id`.
9. **Q: How does email domain & USN detection work for multiple colleges?**  
   **A:** `parse_email_and_usn()` scans active rows in `colleges`, matches exact domains or subdomains (`cs.rvce.edu.in` → `rvce.edu.in`), and parses the USN using that college's regex or the generic pattern `^[1-4][A-Z]{2}\d{2}[A-Z]{2,3}\d{3}$`.
10. **Q: What happens when a student's college isn't in the list?**  
    **A:** They use **"Add my college"** with a react-leaflet map pin. It creates a `College` row with `is_active=False` so they can use the app as `"Unverified, college pending"` until an admin approves or merges it at `/admin`.
11. **Q: How is cross-college carpooling handled safely?**  
    **A:** Disabled by default (`cross_college=false`), so RVCE students only see RVCE students. Turning on **Cross-college corridor** shows corridor matches tagged `"Other college"`, while phone numbers remain hidden until a request is accepted.
12. **Q: Why is `distance_cache` scoped by `college_id`?**  
    **A:** Each campus manages its own OSRM/fallback cache entries cleanly so switching or merging colleges keeps route analytics isolated.

### Part C: Matching, OSRM & Validation
13. **Q: Explain the 40/40/20 matching score and DBSCAN.**  
    **A:** Matches require pickup <= 2 km, drop <= 2 km, departure within ±20 min, overlapping days, and same direction (cosine >= 0.5). Score = `40% pickup closeness + 40% drop closeness + 20% time closeness`. DBSCAN (`eps = 2 km`, Haversine) clusters pickup points for map visualization.
14. **Q: Why doesn't Namma Metro appear for Sir MVIT?**  
    **A:** `nearest_transit_stops()` requires both ends within 2 km of a station. Sir MVIT is ~15.7 km from Yeshwanthpur Metro, so we show an honest warning instead of inventing a Metro route (whereas campuses near stations like RVCE/BMSCE can show Metro when origin also has one).
15. **Q: How does `validate.py` verify estimates?**  
    **A:** It compares CommuteBuddy's predicted minutes and fares against `google_maps_minutes` and `actual_fare` in `validation_template.csv` and prints Time MAE and Fare MAE.

---

### Part D: Authentication, Sessions & Security Hardening (10 Viva Q&A)

16. **Q: Why store JWTs in `httpOnly` cookies instead of `localStorage`?**  
    **A:** JavaScript running inside the browser (including any XSS payload) can read `localStorage`, whereas an `httpOnly` cookie cannot be accessed via `document.cookie`. Pairing it with `SameSite=Lax` and CSRF tokens protects against both XSS token theft and CSRF.

17. **Q: Why implement refresh token rotation with reuse detection?**  
    **A:** A refresh token is long-lived (7 days). Rotating it on every `/api/auth/refresh` limits any stolen token to a single use: if an attacker replays an already-rotated token, the backend detects `revoked_at` / `replaced_by` is set and immediately revokes the entire `family_id`, forcing both attacker and victim to re-authenticate safely.

18. **Q: Why hash passwords with Argon2id instead of plain SHA-256 or fast hashes?**  
    **A:** SHA-256 is fast on GPUs, enabling billions of guesses per second on a leaked DB. Argon2id (`argon2-cffi`) is memory-hard and salted, making offline cracking prohibitively slow. Existing legacy PBKDF2 users are transparently rehashed to Argon2id on their next successful login.

19. **Q: Why store SHA-256 hashes of refresh tokens and OTPs in the database instead of plaintext?**  
    **A:** Refresh tokens and OTPs already have high entropy or short lifetimes (`10 min` + 5 attempt limit). Hashing them with SHA-256 means a read-only database dump cannot be replayed directly to impersonate users.

20. **Q: What is CSRF and how does our double-submit cookie pattern prevent it?**  
    **A:** Cross-Site Request Forgery tricks a victim's browser into sending authenticated cookies automatically to our API from another site. Our frontend reads the non-sensitive `cb_csrf` cookie and echoes it in the `X-CSRF-Token` header; a third-party site cannot read `cb_csrf` or set custom headers cross-origin, so FastAPI rejects requests without matching values (`403`).

21. **Q: How does logout invalidate an access token immediately if JWTs are stateless?**  
    **A:** Each access JWT embeds a session ID (`sid`) alongside the short `15 min` expiration. `get_current_user` checks `sessions.revoked_at` in SQLite on every request, so `/logout`, `/logout-all`, password changes, or revoking a device in Profile > Sessions block the access token immediately rather than waiting 15 minutes.

22. **Q: How do you mitigate brute-force login and OTP guessing attacks?**  
    **A:** We combine a sliding-window `RateLimiter` (per IP and per account) with a persistent 15-minute lockout (`423 Locked`) after 5 wrong logins, generic `"Invalid email or password"` error messages so attackers cannot enumerate valid emails, and a 5-attempt cap per OTP.

23. **Q: What is the difference between RBAC (`require_admin`) and object-level checks?**  
    **A:** Role-Based Access Control ensures only `admin` accounts can call `/api/admin/*` routes (`403` for normal students). Object-level checks verify resource ownership on user actions (e.g., `trip.user_id == current_user.id` on `DELETE /api/trips/{id}` and `request.to_user_id == current_user.id` on accept/decline) so User A can never tamper with User B's records.

24. **Q: Why keep CSP, `X-Content-Type-Options`, and `HSTS` headers?**  
    **A:** `X-Content-Type-Options: nosniff` stops MIME-type confusion attacks, `frame-ancestors 'none'` / `X-Frame-Options: DENY` prevents clickjacking, `Content-Security-Policy` restricts scripts/images/fonts explicitly to `'self'` and OpenStreetMap tiles, and `Strict-Transport-Security` (when `COOKIE_SECURE=true`) enforces HTTPS.

25. **Q: How can CommuteBuddy migrate from SQLite to MySQL later without rewriting application code?**  
    **A:** All queries use SQLAlchemy ORM with portable column types (`Integer`, `String`, `DateTime`, `Boolean`, `Float`) and database-agnostic UTC datetimes. In `backend/database.py`, `check_same_thread=False` is applied only when `DATABASE_URL` starts with `sqlite`, so switching to MySQL requires only installing `pymysql` and setting `DATABASE_URL=mysql+pymysql://user:pass@host/commutebuddy` in `backend/.env`.
