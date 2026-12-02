# CommuteBuddy — 5-Minute Presentation & Demo Script (Multi-College + Best Time + Shared vs. Solo)

### Minute 0:00 – 0:45 | Landing Page, Mode Wall & Multi-College Chips
- **Click:** Open `http://localhost:3000`
- **Say:**
  > "CommuteBuddy uses a dark graphite + lime visual language with real/estimate/assumed transparency badges and zero paid APIs. Our landing page introduces the 5 Bengaluru modes, a clearly labeled Sample estimate route card, a Split-Flap departure board, and searchable college chips supporting Sir MVIT, RVCE, BMSCE, PESU, and 6 more campuses."
- **Demo:** Click a tilted mode card (`Bus`, `Metro`, etc.), type `RVCE` or `MVIT` in the college chip search, then click **Try demo** (`1mv23cs001@sirmvit.edu.in`).

### Minute 0:45 – 1:35 | Dashboard & Monthly Cost Comparison
- **View:** **Dashboard** (`/dashboard`)
- **Say:**
  > "Notice the top hero strip with your usual Yelahanka → Sir MVIT corridor, animated count-up KPIs with sparklines, and the Monthly Cost by Mode chart showing **Carpool (your share)** right next to **Cab alone**, alongside **Placeholder estimate** labels. Admin accounts are automatically filtered out of Recent matches."

### Minute 1:35 – 2:25 | Route Planner — Shared Rides vs. Solo Options
- **Click:** **Route Planner** (`/planner`) in the frosted sidebar (or bottom tab bar on mobile `<760px`).
- **Say:**
  > "Results are split cleanly: **Shared rides** (`Cab` max 4 riders, `Auto` max 3 riders, `Own Car Pool`) compute split-per-rider cost using limits from `backend/config/thresholds.json`. **Solo options** (`BMTC Bus`, `Bike`, and `Metro` when within 2 km) never split ticket prices—instead Bus and Metro offer a separate **Travel together** stop-meetup option."

### Minute 2:25 – 3:15 | Offer a Seat & Carpool Matches
- **Click:** **Carpool Matches** (`/matches`)
- **Demo:** Toggle **Offer a seat** (`role="driver"`), pick **Own Car**, enter seats available (`3`) and estimated fuel/toll (`₹120`), and save; switch back or inspect **MatchCards** with circular score rings and pickup/drop/time chips. Toggle **Cross-college corridor** to show `"Other college"` badges when enabled.
- **Say:**
  > "Drivers and riders match on `<= 2 km` pickup/drop radius and `±20 min` departure window within the active college by default. Phone numbers stay masked until a request is accepted."

### Minute 3:15 – 4:10 | Best Time to Leave (Live SplitFlap + Rain + Weekend)
- **Click:** **Best Time to Leave** (`/best-time`)
- **Say:**
  > "Here the mechanical Split-Flap board reads live output from `POST /api/ml/best-time` (`free_flow_time × Kaggle area severity × direction- and weekend-aware hourly multiplier`)."
- **Click:** Toggle **Rainy day** (skeleton loader while refetching, +18% rain adjustment), flip **Morning (6–11 AM)** / **Evening (4–9 PM)** tabs, change **Date** to Saturday, and scroll to **Dev Sanity Check**.

### Minute 4:10 – 5:00 | Admin Moderation, Onboarding & Wrap-Up
- **Click:** Log out -> **Sign up** (`1RV23CS045@rvce.edu.in` USN detection & **Add my college** pin picker) -> **Log in** as **Admin** (`admin@commutebuddy.in` / `admin123`) -> **Admin Colleges** (`/admin`) to approve/edit/merge.
- **Click:** Mention **Map** (`/map`), **Log My Commute** (`/log-commute`), **Model Report** (`/model-report`), and **Future Scope** (`/future`).
