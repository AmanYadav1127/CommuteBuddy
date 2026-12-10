"""
Seed SQLite with 10 Bengaluru colleges, 25 areas, 1 admin account, and
30 realistic demo students + trips (10 each for Sir MVIT, RVCE, and BMSCE).

Run directly:
    cd backend
    ./venv/bin/python seed.py
"""

from datetime import date, timedelta
import random

import models  # noqa: F401
from auth import hash_password
from config import METRO_AREAS
from data.areas import AREAS
from database import Base, SessionLocal, engine
from migrate_multi_college import seed_colleges_from_config
from models import Area, CarpoolRequest, College, Trip, User
from utils import estimate_semester

random.seed(42)

DEMO_PASSWORD = "demo123"
ADMIN_EMAIL = "admin@commutebuddy.in"
ADMIN_PASSWORD = "admin123"
DEMO_PRIMARY_EMAIL = "1mv23cs001@sirmvit.edu.in"

# 10 demo students for each of 3 colleges (30 total, all is_demo=True)
DEMO_STUDENTS_BY_COLLEGE = {
    "MVIT": [
        ("Aarav Sharma", "1mv23cs001@sirmvit.edu.in", "CS", 2023, "Yelahanka", "08:15", "any", "9876543210", "9845000001", 0.000, 0.000),
        ("Sneha Shetty", "1mv23is002@sirmvit.edu.in", "IS", 2023, "Yelahanka", "08:20", "female", "9876543211", "9845000002", 0.004, -0.003),
        ("Pavan Kulkarni", "1mv24cs003@sirmvit.edu.in", "CS", 2024, "Yelahanka", "08:10", "any", "9876543212", "9845000003", -0.005, 0.004),
        ("Diya Nair", "1mv23ec004@sirmvit.edu.in", "EC", 2023, "Yelahanka", "08:25", "female", "9876543213", "9845000004", 0.003, 0.005),
        ("Rohan Gowda", "1mv24ai005@sirmvit.edu.in", "AI", 2024, "Yelahanka", "08:05", "male", "9876543214", "9845000005", -0.003, -0.004),
        ("Ananya Rao", "1mv23cs006@sirmvit.edu.in", "CS", 2023, "Jakkur", "08:15", "female", "9876543215", "9845000006", 0.002, -0.002),
        ("Karthik Reddy", "1mv23ec007@sirmvit.edu.in", "EC", 2023, "Jakkur", "08:20", "any", "9876543216", "9845000007", -0.004, 0.003),
        ("Aditya Hegde", "1mv23cs008@sirmvit.edu.in", "CS", 2023, "Hebbal", "08:00", "any", "9876543218", "9845000008", 0.001, 0.003),
        ("Ishita Menon", "1mv23ec009@sirmvit.edu.in", "EC", 2023, "Thanisandra", "08:10", "female", "9876543221", "9845000009", 0.002, 0.002),
        ("Pranav Kamath", "1mv23cs010@sirmvit.edu.in", "CS", 2023, "Devanahalli", "08:15", "any", "9876543223", "9845000010", 0.002, -0.003),
    ],
    "RVCE": [
        ("Vivaan Joshi", "1rv23cs001@rvce.edu.in", "CS", 2023, "Kengeri", "08:15", "any", "9886000001", "9845100001", 0.001, 0.001),
        ("Saanvi Bhat", "1rv23is002@rvce.edu.in", "IS", 2023, "Kengeri", "08:20", "female", "9886000002", "9845100002", -0.003, 0.002),
        ("Arjun Verma", "1rv24ec003@rvce.edu.in", "EC", 2024, "Kengeri", "08:10", "male", "9886000003", "9845100003", 0.004, -0.002),
        ("Aadhya Iyer", "1rv23ai004@rvce.edu.in", "AI", 2023, "Vijayanagar", "08:00", "female", "9886000004", "9845100004", 0.002, 0.003),
        ("Varun Patel", "1rv24cs005@rvce.edu.in", "CS", 2024, "Vijayanagar", "08:10", "any", "9886000005", "9845100005", -0.002, -0.003),
        ("Pooja Desai", "1rv23ec006@rvce.edu.in", "EC", 2023, "Banashankari", "08:05", "female", "9886000006", "9845100006", 0.003, 0.001),
        ("Nikhil Kumar", "1rv24is007@rvce.edu.in", "IS", 2024, "Banashankari", "08:15", "any", "9886000007", "9845100007", -0.001, 0.004),
        ("Shreya Gupta", "1rv23cs008@rvce.edu.in", "CS", 2023, "Rajajinagar", "07:50", "female", "9886000008", "9845100008", 0.002, -0.002),
        ("Tejas Naidu", "1rv24ai009@rvce.edu.in", "AI", 2024, "Jayanagar", "07:55", "any", "9886000009", "9845100009", -0.003, 0.002),
        ("Kavya Pillai", "1rv23ec010@rvce.edu.in", "EC", 2023, "Malleshwaram", "07:45", "female", "9886000010", "9845100010", 0.001, 0.002),
    ],
    "BMSCE": [
        ("Siddharth Acharya", "1bm23cs001@bmsce.ac.in", "CS", 2023, "Basavanagudi", "08:20", "any", "9887000001", "9845200001", 0.000, 0.001),
        ("Nandini Prasad", "1bm23is002@bmsce.ac.in", "IS", 2023, "Basavanagudi", "08:25", "female", "9887000002", "9845200002", 0.003, -0.002),
        ("Harsha Srinivasan", "1bm24ec003@bmsce.ac.in", "EC", 2024, "Jayanagar", "08:15", "male", "9887000003", "9845200003", -0.002, 0.002),
        ("Ritika Mehta", "1bm23ai004@bmsce.ac.in", "AI", 2023, "Jayanagar", "08:20", "female", "9887000004", "9845200004", 0.002, 0.003),
        ("Vikram Mishra", "1bm24cs005@bmsce.ac.in", "CS", 2024, "JP Nagar", "08:10", "any", "9887000005", "9845200005", -0.003, -0.001),
        ("Tanvi Kamath", "1bm23ec006@bmsce.ac.in", "EC", 2023, "JP Nagar", "08:15", "female", "9887000006", "9845200006", 0.002, 0.002),
        ("Rahul Hegde", "1bm24is007@bmsce.ac.in", "IS", 2024, "Banashankari", "08:10", "any", "9887000007", "9845200007", 0.001, -0.003),
        ("Meera Kulkarni", "1bm23cs008@bmsce.ac.in", "CS", 2023, "BTM Layout", "08:00", "female", "9887000008", "9845200008", -0.002, 0.002),
        ("Akash Reddy", "1bm24ai009@bmsce.ac.in", "AI", 2024, "Koramangala", "07:55", "male", "9887000009", "9845200009", 0.003, 0.001),
        ("Divya Nair", "1bm23ec010@bmsce.ac.in", "EC", 2023, "Indiranagar", "07:45", "female", "9887000010", "9845200010", -0.002, -0.002),
    ],
}


def seed_areas(db) -> dict:
    area_map = {}
    added = 0
    for item in AREAS:
        existing = db.query(Area).filter(Area.name == item["name"]).first()
        if existing:
            area_map[item["name"]] = existing
            continue
        area = Area(
            name=item["name"],
            lat=float(item["lat"]),
            lng=float(item["lng"]),
            corridor=item.get("corridor"),
            has_metro=item["name"] in METRO_AREAS,
        )
        db.add(area)
        area_map[item["name"]] = area
        added += 1
    db.commit()
    print(f"  areas           : {len(AREAS)} (added {added})")
    return area_map


def seed_users_and_trips(db, area_map: dict) -> list[User]:
    colleges_by_short = {c.short_name: c for c in db.query(College).all()}
    mvit = colleges_by_short.get("MVIT")

    # Seed admin account
    if mvit and not db.query(User).filter(User.email == ADMIN_EMAIL).first():
        admin = User(
            name="CommuteBuddy Admin",
            email=ADMIN_EMAIL,
            password_hash=hash_password(ADMIN_PASSWORD),
            college_id=mvit.id,
            college=mvit.name,
            usn=None,
            branch="ADMIN",
            semester=8,
            home_area="Yelahanka",
            usual_departure="08:15",
            preferred_gender="any",
            phone="9800000000",
            phone_visible=False,
            emergency_contact="9800000001",
            verified=True,
            verification_status="verified_college",
            is_admin=True,
            role="admin",
            is_demo=False,
        )
        db.add(admin)
        db.flush()
        yelahanka = area_map.get("Yelahanka")
        if yelahanka:
            db.add(
                Trip(
                    user_id=admin.id,
                    college_id=mvit.id,
                    pickup_area=yelahanka.name,
                    pickup_lat=float(yelahanka.lat),
                    pickup_lng=float(yelahanka.lng),
                    drop_area=mvit.short_name,
                    drop_lat=float(mvit.lat),
                    drop_lng=float(mvit.lng),
                    departure_time="08:15",
                    days_of_week="Mon,Tue,Wed,Thu,Fri",
                    is_recurring=True,
                    start_date=date.today().isoformat(),
                    end_date=(date.today() + timedelta(days=90)).isoformat(),
                    is_active=True,
                )
            )

    created_users = []
    for short_name, students in DEMO_STUDENTS_BY_COLLEGE.items():
        col = colleges_by_short.get(short_name)
        if not col:
            continue
        for (
            name,
            email,
            branch,
            adm_year,
            home_area,
            dep,
            pref_gender,
            phone,
            emergency,
            dlat,
            dlng,
        ) in students:
            if db.query(User).filter(User.email == email.lower()).first():
                continue
            local = email.split("@", 1)[0].upper()
            user = User(
                name=name,
                email=email.lower(),
                password_hash=hash_password(DEMO_PASSWORD),
                college_id=col.id,
                college=col.name,
                usn=local,
                admission_year=adm_year,
                branch=branch,
                semester=estimate_semester(adm_year),
                home_area=home_area,
                usual_departure=dep,
                preferred_gender=pref_gender,
                phone=phone,
                phone_visible=False,
                emergency_contact=emergency,
                verified=True,
                verification_status="verified_college",
                is_admin=False,
                role="user",
                is_demo=True,
            )
            db.add(user)
            db.flush()

            area = area_map[home_area]
            trip = Trip(
                user_id=user.id,
                college_id=col.id,
                pickup_area=home_area,
                pickup_lat=round(float(area.lat) + dlat, 6),
                pickup_lng=round(float(area.lng) + dlng, 6),
                drop_area=col.short_name,
                drop_lat=float(col.lat),
                drop_lng=float(col.lng),
                departure_time=dep,
                days_of_week="Mon,Tue,Wed,Thu,Fri",
                is_recurring=True,
                start_date=date.today().isoformat(),
                end_date=(date.today() + timedelta(days=90)).isoformat(),
                is_active=True,
            )
            db.add(trip)
            created_users.append(user)

    db.commit()
    print(f"  demo students   : {len(created_users)} (10 per college across MVIT, RVCE, BMSCE)")
    return created_users


def seed_requests(db) -> None:
    if db.query(CarpoolRequest).count() > 0:
        return
    users = {u.email: u for u in db.query(User).all()}
    s1 = users.get(DEMO_PRIMARY_EMAIL)
    s2 = users.get("1mv23is002@sirmvit.edu.in")
    s3 = users.get("1mv24cs003@sirmvit.edu.in")
    s4 = users.get("1mv23ec004@sirmvit.edu.in")
    s5 = users.get("1mv24ai005@sirmvit.edu.in")

    reqs = []
    if s1 and s2 and s3 and s4 and s5:
        reqs.extend(
            [
                CarpoolRequest(
                    college_id=s1.college_id,
                    from_user_id=s2.id,
                    to_user_id=s1.id,
                    status="pending",
                    message="Hi Aarav! Leaving Yelahanka at 8:20 AM toward MVIT. Split a cab?",
                ),
                CarpoolRequest(
                    college_id=s1.college_id,
                    from_user_id=s4.id,
                    to_user_id=s1.id,
                    status="pending",
                    message="Hey! I'm near Yelahanka too and leave at 8:25 AM.",
                ),
                CarpoolRequest(
                    college_id=s1.college_id,
                    from_user_id=s1.id,
                    to_user_id=s3.id,
                    status="pending",
                    message="Leaving Yelahanka around 8:15 — want to share a cab to MVIT?",
                ),
                CarpoolRequest(
                    college_id=s1.college_id,
                    from_user_id=s5.id,
                    to_user_id=s1.id,
                    status="accepted",
                    message="Confirmed! Let's meet at Yelahanka NES stop at 8:10 AM.",
                ),
            ]
        )

    rv1 = users.get("1rv23cs001@rvce.edu.in")
    rv2 = users.get("1rv23is002@rvce.edu.in")
    if rv1 and rv2:
        reqs.append(
            CarpoolRequest(
                college_id=rv1.college_id,
                from_user_id=rv2.id,
                to_user_id=rv1.id,
                status="pending",
                message="Kengeri -> RVCE around 8:20 AM, share an auto?",
            )
        )

    if reqs:
        db.add_all(reqs)
        db.commit()
    print(f"  carpool requests: {len(reqs)}")


def seed() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        print("[seed] Seeding CommuteBuddy multi-college demo data...")
        col_info = seed_colleges_from_config(db)
        print(f"  colleges        : {db.query(College).count()} (newly added {col_info['created']})")
        area_map = seed_areas(db)
        seed_users_and_trips(db, area_map)
        seed_requests(db)
        print("[seed] Done.")
        print(f"       MVIT demo  : {DEMO_PRIMARY_EMAIL} / {DEMO_PASSWORD}")
        print(f"       RVCE demo  : 1rv23cs001@rvce.edu.in / {DEMO_PASSWORD}")
        print(f"       BMSCE demo : 1bm23cs001@bmsce.ac.in / {DEMO_PASSWORD}")
        print(f"       Admin      : {ADMIN_EMAIL} / {ADMIN_PASSWORD}")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
