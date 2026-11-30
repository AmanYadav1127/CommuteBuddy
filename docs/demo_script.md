# CommuteBuddy — 5-Minute Presentation & Demo Script

**Goal:** Show a smooth, honest, technically strong Sir MVIT mini-project demo in 5 minutes.

---

### Minute 0:00 – 0:45 | Landing Page & Problem Statement
- **Click:** Open `http://localhost:3000`
- **Say:**
  > "Sir MVIT is located at Nellukunte near Yelahanka / Airport Road, far from Namma Metro. Students either pay high solo auto/cab fares or get stuck in peak Airport Road traffic. CommuteBuddy solves this with zero paid APIs: it compares commute modes honestly, predicts the best time to leave using ML, and matches verified MVIT classmates for carpooling."
- **Click:** Point to the Sir MVIT hero card and click **Try demo (Sir MVIT)** (logs in as `1mv23cs001@sirmvit.edu.in`).

---

### Minute 0:45 – 1:30 | Dashboard & Data Honesty
- **Screen:** `/dashboard`
- **Say:**
  > "Here is Aarav's dashboard from Yelahanka to Sir MVIT: monthly cost by mode, money saved by carpooling, minutes saved by leaving before peak, and approximate CO₂ avoided. Notice every data source is honestly tagged — Real data for Kaggle and OSRM, Estimate for placeholder fares, and Assumed for the default hourly curve until students log commutes."

---

### Minute 1:30 – 2:20 | Route Planner (Airport Road Corridor + Metro Honesty)
- **Click:** **Route Planner** in sidebar. Click the **Yelahanka** Airport Road quick pick, then toggle **Rainy day** and click **Compare routes**.
- **Say:**
  > "Distance comes from the free public OSRM server cached in SQLite (with a haversine × 1.3 fallback). Notice Namma Metro is NOT shown here — and the amber notice honestly explains why: Sir MVIT is ~15.7 km from the nearest Metro station. We compare BMTC Bus (Cheapest), Bike (Fastest), Auto, and Cab (split across carpoolers)."

---

### Minute 2:20 – 3:15 | Trips, DBSCAN Carpool Matching & Safety
- **Click:** **Carpool Matches** in sidebar.
- **Say:**
  > "Students create a trip with pickup, drop (defaulting to Sir MVIT), time, and weekdays. Our matching engine filters by pickup <= 2 km, drop <= 2 km, departure within ±20 minutes, and same travel direction. It clusters pickups with DBSCAN and scores matches 40% pickup + 40% drop + 20% time."
- **Point out:**
  > "Notice Sneha's phone is masked (`••••••3211`) until a request is accepted, whereas Rohan's accepted request reveals his contact. We also have Share Ride Details, Report, and Block buttons."
- **Click:** **Map** in sidebar to show the Sir MVIT pin, pickup-to-drop lines, and DBSCAN cluster colors on OpenStreetMap.

---

### Minute 3:15 – 4:15 | Best Time to Leave, Model Report & Log Commute
- **Click:** **Best Time to Leave** in sidebar. Toggle **Rainy day** -> click **Predict best time**.
- **Say:**
  > "Because the Kaggle dataset is daily-only, we predict daily area severity with strictly pre-trip features (zero leakage) and multiply by an hourly curve across 15-minute slots from 6–11 AM and 4–9 PM. Since Yelahanka isn't in the 8 Kaggle areas, the UI transparently flags 'Estimated from nearby area: Hebbal'."
- **Click:** **Model Report** to briefly show the 5-model comparison table, excluded leakage columns, and matplotlib charts.
- **Click:** **Log My Commute** to show the "Data collected so far" counter and explain that 5+ logged trips (or `traffic_real.csv`) automatically replace the assumed hourly curve.

---

### Minute 4:15 – 5:00 | Signup USN Demo & Wrap-up
- **Click:** Log out -> **Sign up**. Type `1MV24IS013@mvit.com` to show live USN parsing (`Branch IS`, `Adm 2024`, `Est. Sem 5`, `Sir MVIT`) and click **Send OTP** to show the dev-only OTP banner + backend console log.
- **Say:**
  > "College domain + OTP earns a Verified badge; Gmail users can still join with an Unverified badge. Everything runs with one command (`./run.sh`) and is ready for free Render + Vercel deployment."
