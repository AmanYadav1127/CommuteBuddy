# CommuteBuddy — 5-Minute Presentation & Demo Script (Multi-College + Best Time)

### Minute 0:00 – 0:45 | Landing Page & Multi-College Directory
- **Click:** Open `http://localhost:3000`
- **Say:**
  > "CommuteBuddy is a multi-college Bengaluru commute planner, ML departure-time advisor, and carpool matcher built with zero paid APIs. Notice our searchable college directory supports 10 Bengaluru campuses—Sir MVIT, RVCE, BMSCE, PESU, MSRIT, and more—with live student counts."
- **Demo:** Type `RVCE` or `MVIT` in the college search box, then click **Try demo (Sir MVIT)** (`1mv23cs001@sirmvit.edu.in`).

### Minute 0:45 – 1:45 | Best Time to Leave (Direction, Rain, Weekend & Sanity Check)
- **Click:** **Best Time to Leave** in sidebar.
- **Say:**
  > "Because the Kaggle dataset is daily-only, we combine `free_flow_time (38 km/h)` × `Kaggle area severity` × `direction- and weekend-aware hourly multiplier`. Morning inbound (`to_college`) peaks at 8–10 AM; switching origin and destination flips to outbound (`from_college`), boosting the evening rush."
- **Click:** Toggle **Morning (6–11 AM)** / **Evening (4–9 PM)** tabs, toggle **Rainy day** (auto-refetches showing +18% rain impact), change **Date** to Saturday (shows weekend relief), and scroll to the **Dev Sanity Check** panel comparing predictions against `validation_template.csv`.

### Minute 1:45 – 2:45 | Multi-College Scoping & Cross-College Corridor
- **Click:** **Carpool Matches** in sidebar -> notice Aarav (MVIT) sees only MVIT students in Yelahanka/Jakkur.
- **Click:** Toggle **Cross-college corridor** -> explain `"Other college"` badges when enabled and why it's OFF by default for campus safety.
- **Click:** Log out -> **Log in** -> click **RVCE Student** (`1rv23cs001@rvce.edu.in`) -> open **Carpool Matches** and **Route Planner**.
- **Say:**
  > "Now we're logged in as an RVCE student from Kengeri. Every query—matches, default trip drop, dashboard, and Route Planner—is scoped to RVCE's coordinates, never MVIT's."

### Minute 2:45 – 3:45 | Signup USN Auto-Detection & "Add My College" Map Pin
- **Click:** Log out -> **Sign up**.
- **Demo 1:** Type `1RV23CS045@rvce.edu.in` -> show live detection: `"Detected college: RV College of Engineering! USN 1RV23CS045, Branch CS, Sem 7"`.
- **Demo 2:** Type `rahul@gmail.com` -> show searchable college dropdown + click **Add my college** to show the react-leaflet map pin picker (pending admin approval).

### Minute 3:45 – 4:40 | Admin Panel & Campus Switcher
- **Click:** **Log in** -> click **Admin** (`admin@commutebuddy.in` / `admin123`).
- **Click:** **Admin Colleges** in sidebar -> show **Approve**, **Edit**, and **Merge** actions, plus the **Admin college switcher** in the sidebar.

### Minute 4:40 – 5:00 | Wrap-up (Log Commute, Model Report & Future Scope)
- **Click:** Mention **Model Report** (honest R² `0.0385` with zero leakage), **Log My Commute** (`>= 5` trips upgrade the hourly profile), and **Future Scope** (multi-college is now live; next is cross-city, GPS, UPI, SOS, Kannada).
