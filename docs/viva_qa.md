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
