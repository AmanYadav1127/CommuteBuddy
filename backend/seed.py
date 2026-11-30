"""
Seed SQLite with Sir MVIT areas and 25 realistic demo students + trips.

Run directly:
    cd backend
    ./venv/bin/python seed.py
"""

import random

import models  # noqa: F401
from auth import hash_password
from config import COLLEGE, METRO_AREAS
from data.areas import AREAS
from database import Base, SessionLocal, engine
from models import Area, CarpoolRequest, Trip, User
from utils import estimate_semester

random.seed(42)

DEMO_PASSWORD = "demo123"
DEMO_PRIMARY_EMAIL = "1mv23cs001@sirmvit.edu.in"

# 25 realistic MVIT demo students distributed across classmates' home areas.
# Emails follow VTU USN pattern: 1MV23CS0xx@sirmvit.edu.in (branches CS, IS, EC, AI).
DEMO_STUDENTS = [
    # Primary "Try demo" user + Yelahanka cluster (5 students near Yelahanka)
    ("Aarav Sharma", "1mv23cs001@sirmvit.edu.in", "CS", 2023, "Yelahanka", "08:15", "any", "9876543210", "9845000001", 0.000, 0.000),
    ("Sneha Shetty", "1mv23is002@sirmvit.edu.in", "IS", 2023, "Yelahanka", "08:20", "female", "9876543211", "9845000002", 0.004, -0.003),
    ("Pavan Kulkarni", "1mv24cs003@sirmvit.edu.in", "CS", 2024, "Yelahanka", "08:10", "any", "9876543212", "9845000003", -0.005, 0.004),
    ("Diya Nair", "1mv23ec004@sirmvit.edu.in", "EC", 2023, "Yelahanka", "08:25", "female", "9876543213", "9845000004", 0.003, 0.005),
    ("Rohan Gowda", "1mv24ai005@sirmvit.edu.in", "AI", 2024, "Yelahanka", "08:05", "male", "9876543214", "9845000005", -0.003, -0.004),

    # Jakkur cluster (3 students)
    ("Ananya Rao", "1mv23cs006@sirmvit.edu.in", "CS", 2023, "Jakkur", "08:15", "female", "9876543215", "9845000006", 0.002, -0.002),
    ("Karthik Reddy", "1mv23ec007@sirmvit.edu.in", "EC", 2023, "Jakkur", "08:20", "any", "9876543216", "9845000007", -0.004, 0.003),
    ("Meera Bhat", "1mv24is008@sirmvit.edu.in", "IS", 2024, "Jakkur", "08:30", "female", "9876543217", "9845000008", 0.005, 0.002),

    # Hebbal cluster (3 students)
    ("Aditya Hegde", "1mv23cs009@sirmvit.edu.in", "CS", 2023, "Hebbal", "08:00", "any", "9876543218", "9845000009", 0.001, 0.003),
    ("Kavya Iyer", "1mv24ai010@sirmvit.edu.in", "AI", 2024, "Hebbal", "08:10", "female", "9876543219", "9845000010", -0.003, -0.002),
    ("Nikhil Desai", "1mv23is011@sirmvit.edu.in", "IS", 2023, "Hebbal", "08:15", "male", "9876543220", "9845000011", 0.004, -0.004),

    # Thanisandra cluster (2 students)
    ("Ishita Menon", "1mv23ec012@sirmvit.edu.in", "EC", 2023, "Thanisandra", "08:10", "female", "9876543221", "9845000012", 0.002, 0.002),
    ("Varun Joshi", "1mv24cs013@sirmvit.edu.in", "CS", 2024, "Thanisandra", "08:20", "any", "9876543222", "9845000013", -0.003, 0.004),

    # Devanahalli cluster (2 students)
    ("Pranav Kamath", "1mv23cs014@sirmvit.edu.in", "CS", 2023, "Devanahalli", "08:15", "any", "9876543223", "9845000014", 0.002, -0.003),
    ("Tanvi Acharya", "1mv24is015@sirmvit.edu.in", "IS", 2024, "Devanahalli", "08:25", "female", "9876543224", "9845000015", -0.002, 0.002),

    # Yeshwanthpur cluster (2 students)
    ("Siddharth Verma", "1mv23ai016@sirmvit.edu.in", "AI", 2023, "Yeshwanthpur", "07:50", "any", "9876543225", "9845000016", 0.003, 0.001),
    ("Pooja Patel", "1mv24ec017@sirmvit.edu.in", "EC", 2024, "Yeshwanthpur", "08:00", "female", "9876543226", "9845000017", -0.002, -0.003),

    # Malleshwaram & Rajajinagar (3 students)
    ("Arjun Srinivasan", "1mv23cs018@sirmvit.edu.in", "CS", 2023, "Malleshwaram", "07:45", "male", "9876543227", "9845000018", 0.002, 0.002),
    ("Shreya Gupta", "1mv24is019@sirmvit.edu.in", "IS", 2024, "Malleshwaram", "07:55", "female", "9876543228", "9845000019", -0.003, 0.001),
    ("Tejas Kumar", "1mv23ec020@sirmvit.edu.in", "EC", 2023, "Rajajinagar", "07:50", "any", "9876543229", "9845000020", 0.002, -0.002),

    # Majestic, Indiranagar, Whitefield (5 students)
    ("Rahul Prasad", "1mv23ai021@sirmvit.edu.in", "AI", 2023, "Majestic", "07:45", "any", "9876543230", "9845000021", 0.001, 0.002),
    ("Nandini Mishra", "1mv24cs022@sirmvit.edu.in", "CS", 2024, "Indiranagar", "07:35", "female", "9876543231", "9845000022", -0.002, 0.003),
    ("Harsha Naidu", "1mv23is023@sirmvit.edu.in", "IS", 2023, "Indiranagar", "07:45", "any", "9876543232", "9845000023", 0.003, -0.002),
    ("Ritika Mehta", "1mv24ai024@sirmvit.edu.in", "AI", 2024, "Whitefield", "07:20", "female", "9876543233", "9845000024", 0.002, 0.002),
    ("Vikram Pillai", "1mv23ec025@sirmvit.edu.in", "EC", 2023, "Whitefield", "07:30", "male", "9876543234", "9845000025", -0.003, -0.002),
]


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
    users = []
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
    ) in DEMO_STUDENTS:
        local = email.split("@", 1)[0].upper()
        user = User(
            name=name,
            email=email.lower(),
            password_hash=hash_password(DEMO_PASSWORD),
            college=COLLEGE["name"],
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
            is_demo=True,
        )
        db.add(user)
        db.flush()

        area = area_map[home_area]
        trip = Trip(
            user_id=user.id,
            pickup_area=home_area,
            pickup_lat=round(float(area.lat) + dlat, 6),
            pickup_lng=round(float(area.lng) + dlng, 6),
            drop_area=COLLEGE["short_name"],
            drop_lat=float(COLLEGE["lat"]),
            drop_lng=float(COLLEGE["lng"]),
            departure_time=dep,
            days_of_week="Mon,Tue,Wed,Thu,Fri",
            is_active=True,
        )
        db.add(trip)
        users.append(user)

    db.commit()
    print(f"  demo students   : {len(users)} (is_demo=True)")
    return users


def seed_requests(db) -> None:
    users = {u.email: u for u in db.query(User).all()}
    s1 = users[DEMO_PRIMARY_EMAIL]
    s2 = users["1mv23is002@sirmvit.edu.in"]
    s3 = users["1mv24cs003@sirmvit.edu.in"]
    s4 = users["1mv23ec004@sirmvit.edu.in"]
    s5 = users["1mv24ai005@sirmvit.edu.in"]

    reqs = [
        CarpoolRequest(
            from_user_id=s2.id,
            to_user_id=s1.id,
            status="pending",
            message="Hi Aarav! Leaving Yelahanka at 8:20 AM toward MVIT. Split a cab?",
        ),
        CarpoolRequest(
            from_user_id=s4.id,
            to_user_id=s1.id,
            status="pending",
            message="Hey! I'm near Yelahanka too and leave at 8:25 AM.",
        ),
        CarpoolRequest(
            from_user_id=s1.id,
            to_user_id=s3.id,
            status="pending",
            message="Leaving Yelahanka around 8:15 — want to share an auto/cab to MVIT?",
        ),
        CarpoolRequest(
            from_user_id=s5.id,
            to_user_id=s1.id,
            status="accepted",
            message="Confirmed! Let's meet at Yelahanka NES stop at 8:10 AM.",
        ),
    ]
    db.add_all(reqs)
    db.commit()
    print(f"  carpool requests: {len(reqs)}")


def seed() -> None:
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()
    try:
        if db.query(User).count() > 0:
            print("[seed] Database already seeded - skipping.")
            return

        print("[seed] Seeding CommuteBuddy Sir MVIT demo data...")
        area_map = seed_areas(db)
        seed_users_and_trips(db, area_map)
        seed_requests(db)
        print("[seed] Done.")
        print(f"       Demo login: {DEMO_PRIMARY_EMAIL} / {DEMO_PASSWORD}")
    finally:
        db.close()


if __name__ == "__main__":
    seed()
