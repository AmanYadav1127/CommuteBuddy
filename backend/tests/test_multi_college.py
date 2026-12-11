"""Tests for Part B: Multi-college support, USN parsing, scoping, migration & admin."""

import os
import sqlite3
import sys
import tempfile

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from fastapi.testclient import TestClient
from sqlalchemy import create_engine

from database import SessionLocal
from main import app
from migrate_multi_college import run_migration
from models import College, User
from utils import parse_email_and_usn

client = TestClient(app)


def test_domain_detection_exact_uppercase_subdomain_unknown():
    db = SessionLocal()
    try:
        # Exact + uppercase
        p1 = parse_email_and_usn("1MV24IS013@MVIT.COM", db=db)
        assert p1["is_college_email"] is True
        assert p1["college_short_name"] == "MVIT"

        # Subdomain
        p2 = parse_email_and_usn("1rv23cs045@cs.rvce.edu.in", db=db)
        assert p2["is_college_email"] is True
        assert p2["college_short_name"] == "RVCE"

        # Unknown domain
        p3 = parse_email_and_usn("student@gmail.com", db=db)
        assert p3["is_college_email"] is False
        assert p3["college_id"] is None
        assert p3["college"] is None
    finally:
        db.close()


def test_usn_parsing_for_3_colleges():
    db = SessionLocal()
    try:
        mv = parse_email_and_usn("1MV24IS013@sirmvit.edu.in", db=db)
        assert mv["college_short_name"] == "MVIT"
        assert mv["college_code"] == "MV"
        assert mv["admission_year"] == 2024
        assert mv["branch"] == "IS"
        assert mv["roll"] == "013"

        rv = parse_email_and_usn("1rv23cs045@rvce.edu.in", db=db)
        assert rv["college_short_name"] == "RVCE"
        assert rv["college_code"] == "RV"
        assert rv["admission_year"] == 2023
        assert rv["branch"] == "CS"
        assert rv["roll"] == "045"

        bm = parse_email_and_usn("1bm22ec012@bmsce.ac.in", db=db)
        assert bm["college_short_name"] == "BMSCE"
        assert bm["college_code"] == "BM"
        assert bm["admission_year"] == 2022
        assert bm["branch"] == "EC"
        assert bm["roll"] == "012"
    finally:
        db.close()


def _login(email: str, password: str = "demo123") -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_college_scoping_isolation():
    mvit_token = _login("1mv23cs001@sirmvit.edu.in")
    rvce_token = _login("1rv23cs001@rvce.edu.in")
    bms_token = _login("1bm23cs001@bmsce.ac.in")

    r_mv = client.get("/api/matches?window=20", headers={"Authorization": f"Bearer {mvit_token}"})
    assert r_mv.status_code == 200
    mv_matches = r_mv.json()["matches"]
    assert len(mv_matches) > 0
    assert all("Visvesvaraya" in m["college"] and not m["is_other_college"] for m in mv_matches)

    r_rv = client.get("/api/matches?window=20", headers={"Authorization": f"Bearer {rvce_token}"})
    assert r_rv.status_code == 200
    rv_matches = r_rv.json()["matches"]
    assert len(rv_matches) > 0
    assert all("RV College" in m["college"] and not m["is_other_college"] for m in rv_matches)

    r_bm = client.get("/api/matches?window=20", headers={"Authorization": f"Bearer {bms_token}"})
    assert r_bm.status_code == 200
    bm_matches = r_bm.json()["matches"]
    assert len(bm_matches) > 0
    assert all("BMS" in m["college"] and not m["is_other_college"] for m in bm_matches)


def test_best_time_non_mvit_college_uses_its_drop_coordinates():
    db = SessionLocal()
    try:
        rvce = db.query(College).filter(College.short_name == "RVCE").first()
        mvit = db.query(College).filter(College.short_name == "MVIT").first()
        assert rvce is not None and mvit is not None
        rvce_id, mvit_id = rvce.id, mvit.id
    finally:
        db.close()

    res_rv = client.post(
        "/api/ml/best-time",
        json={
            "origin_area": "Kengeri",
            "college_id": rvce_id,
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:15",
        },
    )
    res_mv = client.post(
        "/api/ml/best-time",
        json={
            "origin_area": "Kengeri",
            "college_id": mvit_id,
            "date": "2026-12-01",
            "rain": False,
            "usual_departure": "08:15",
        },
    )
    assert res_rv.status_code == 200 and res_mv.status_code == 200
    d_rv = res_rv.json()
    d_mv = res_mv.json()
    assert "RV College" in d_rv["destination_area"]
    assert d_rv["college_id"] == rvce_id
    # Kengeri -> RVCE (~2-3 km) is much shorter than Kengeri -> Sir MVIT (~35+ km)
    assert d_rv["distance_km"] < d_mv["distance_km"]
    assert d_rv["usual_minutes"] < d_mv["usual_minutes"]


def test_migration_preserves_legacy_data():
    with tempfile.TemporaryDirectory() as tmpdir:
        legacy_db = os.path.join(tmpdir, "legacy.db")
        con = sqlite3.connect(legacy_db)
        con.executescript(
            """
            CREATE TABLE users (
                id INTEGER PRIMARY KEY,
                name VARCHAR NOT NULL,
                email VARCHAR UNIQUE NOT NULL,
                password_hash VARCHAR NOT NULL,
                college VARCHAR NOT NULL,
                usn VARCHAR,
                admission_year INTEGER,
                branch VARCHAR,
                semester INTEGER,
                home_area VARCHAR NOT NULL,
                usual_departure VARCHAR,
                preferred_gender VARCHAR,
                phone VARCHAR,
                phone_visible BOOLEAN,
                emergency_contact VARCHAR,
                verified BOOLEAN,
                verification_status VARCHAR,
                is_demo BOOLEAN,
                created_at DATETIME
            );
            CREATE TABLE trips (
                id INTEGER PRIMARY KEY,
                user_id INTEGER NOT NULL,
                pickup_area VARCHAR NOT NULL,
                pickup_lat FLOAT NOT NULL,
                pickup_lng FLOAT NOT NULL,
                drop_area VARCHAR NOT NULL,
                drop_lat FLOAT NOT NULL,
                drop_lng FLOAT NOT NULL,
                departure_time VARCHAR NOT NULL,
                days_of_week VARCHAR,
                is_active BOOLEAN,
                created_at DATETIME
            );
            CREATE TABLE carpool_requests (
                id INTEGER PRIMARY KEY,
                from_user_id INTEGER NOT NULL,
                to_user_id INTEGER NOT NULL,
                trip_id INTEGER,
                status VARCHAR,
                message VARCHAR,
                created_at DATETIME,
                responded_at DATETIME
            );
            CREATE TABLE commute_logs (
                id INTEGER PRIMARY KEY,
                user_id INTEGER,
                origin_area VARCHAR NOT NULL,
                destination_area VARCHAR NOT NULL,
                departure_time VARCHAR NOT NULL,
                arrival_time VARCHAR,
                travel_minutes FLOAT NOT NULL,
                mode VARCHAR,
                cost FLOAT,
                created_at DATETIME
            );
            CREATE TABLE distance_cache (
                id INTEGER PRIMARY KEY,
                origin_key VARCHAR NOT NULL,
                dest_key VARCHAR NOT NULL,
                distance_km FLOAT NOT NULL,
                duration_min FLOAT NOT NULL,
                source VARCHAR NOT NULL,
                created_at DATETIME
            );
            INSERT INTO users (id, name, email, password_hash, college, home_area, verified)
                VALUES (1, 'Legacy Student', 'legacy@sirmvit.edu.in', 'x$y', 'Sir MVIT', 'Yelahanka', 1);
            INSERT INTO trips (id, user_id, pickup_area, pickup_lat, pickup_lng, drop_area, drop_lat, drop_lng, departure_time, is_active)
                VALUES (1, 1, 'Yelahanka', 13.10, 77.59, 'MVIT', 13.15, 77.61, '08:15', 1);
            INSERT INTO commute_logs (id, user_id, origin_area, destination_area, departure_time, travel_minutes)
                VALUES (1, 1, 'Yelahanka', 'MVIT', '08:15', 32.0);
            """
        )
        con.close()

        eng = create_engine(f"sqlite:///{legacy_db}", connect_args={"check_same_thread": False})
        try:
            result = run_migration(target_engine=eng, db_file_path=legacy_db)
            assert result["colleges_created"] >= 10
            assert result["migrated_rows"]["users"] == 1
            assert result["migrated_rows"]["trips"] == 1
            assert result["migrated_rows"]["commute_logs"] == 1
            assert os.path.exists(legacy_db + ".pre_multicollege.bak")

            con2 = sqlite3.connect(legacy_db)
            try:
                row = con2.execute("SELECT name, college_id FROM users WHERE id = 1").fetchone()
                assert row == ("Legacy Student", result["mvit_id"])
            finally:
                con2.close()
        finally:
            eng.dispose()
            import gc
            gc.collect()


def test_shared_vs_solo_route_options():
    res = client.post(
        "/api/route/compare",
        json={"home_area": "Yelahanka", "departure_time": "08:30", "rain": False},
    )
    assert res.status_code == 200
    data = res.json()
    by_mode = {o["mode"]: o for o in data["options"]}

    assert by_mode["auto"]["category"] == "shared"
    assert by_mode["auto"]["max_riders"] == 3
    assert by_mode["cab"]["category"] == "shared"
    assert by_mode["cab"]["max_riders"] == 4
    assert by_mode["own_car"]["category"] == "shared"

    for solo_mode in ("bus", "bike"):
        if solo_mode in by_mode:
            assert by_mode[solo_mode]["category"] == "solo"
            assert by_mode[solo_mode]["shared_riders"] == 1
            assert by_mode[solo_mode]["per_rider_cost"] == by_mode[solo_mode]["cost"]
    if "bus" in by_mode:
        assert by_mode["bus"]["travel_together_note"]


def _mark_driver_verified(email: str) -> None:
    from database import SessionLocal
    from models import User

    db = SessionLocal()
    try:
        u = db.query(User).filter(User.email == email).first()
        if u is not None:
            u.has_vehicle = True
            u.dl_verified = True
            u.dl_verification_status = "verified"
            u.dl_expiry_date = "2035-01-01"
            db.commit()
    finally:
        db.close()


def test_admin_excluded_from_matches_and_dashboard_carpool_share():
    _mark_driver_verified("1mv23cs001@sirmvit.edu.in")
    mv_login = client.post(
        "/api/auth/login",
        json={"email": "1mv23cs001@sirmvit.edu.in", "password": "demo123"},
    )
    assert mv_login.status_code == 200
    token = mv_login.json()["access_token"]
    headers = {"Authorization": f"Bearer {token}"}

    r_matches = client.get("/api/matches?window=60", headers=headers)
    assert r_matches.status_code == 200
    matches = r_matches.json()["matches"]
    assert all("admin" not in m["display_name"].lower() for m in matches)

    r_dash = client.get("/api/dashboard", headers=headers)
    assert r_dash.status_code == 200
    dash = r_dash.json()
    assert "carpool_share" in dash["summary"]["monthly_cost_by_mode"]
    assert all("admin" not in m["display_name"].lower() for m in dash["recent_matches"])

    # Verify creating an "Offer a seat" driver trip persists role & seats_available cleanly
    r_trip = client.post(
        "/api/trips",
        headers=headers,
        json={
            "pickup_area": "Yelahanka",
            "departure_time": "08:30",
            "days_of_week": ["Mon", "Tue", "Wed", "Thu", "Fri"],
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 3,
            "fuel_cost": 120,
        },
    )
    assert r_trip.status_code == 201
    trip_json = r_trip.json()
    assert trip_json["role"] == "driver"
    assert trip_json["vehicle_type"] == "car"
    assert trip_json["seats_available"] == 3
    assert trip_json["fuel_cost"] == 120.0

    # Restore rider default so demo student state stays clean
    r_restore = client.post(
        "/api/trips",
        headers=headers,
        json={
            "pickup_area": "Yelahanka",
            "departure_time": "08:30",
            "days_of_week": ["Mon", "Tue", "Wed", "Thu", "Fri"],
            "role": "rider",
            "seats_available": 1,
        },
    )
    assert r_restore.status_code == 201


def test_same_route_broadcast_and_real_student_priority():
    from auth import hash_password
    from models import Trip

    db = SessionLocal()
    try:
        mvit = db.query(College).filter(College.short_name == "MVIT").first()
        assert mvit is not None

        alice = User(
            name="Real Student Alice",
            email="1mv24cs091@sirmvit.edu.in",
            password_hash=hash_password("RoutePass!2026"),
            college_id=mvit.id,
            college=mvit.name,
            home_area="Yelahanka",
            usual_departure="08:15",
            phone="9999900001",
            phone_visible=True,
            verified=True,
            verification_status="verified_college",
            role="user",
            is_demo=False,
        )
        bob = User(
            name="Real Student Bob",
            email="1mv24cs092@sirmvit.edu.in",
            password_hash=hash_password("RoutePass!2026"),
            college_id=mvit.id,
            college=mvit.name,
            home_area="Yelahanka",
            usual_departure="08:20",
            phone="9999900002",
            phone_visible=True,
            verified=True,
            verification_status="verified_college",
            role="user",
            is_demo=False,
        )
        charlie_far = User(
            name="Far Student Charlie",
            email="1mv24cs093@sirmvit.edu.in",
            password_hash=hash_password("RoutePass!2026"),
            college_id=mvit.id,
            college=mvit.name,
            home_area="Whitefield",
            usual_departure="08:15",
            phone="9999900003",
            verified=True,
            verification_status="verified_college",
            role="user",
            is_demo=False,
        )
        db.add_all([alice, bob, charlie_far])
        db.flush()

        for u, area, lat, lng, dep in [
            (alice, "Yelahanka", 13.1007, 77.5963, "08:15"),
            (bob, "Yelahanka", 13.1010, 77.5965, "08:20"),
            (charlie_far, "Whitefield", 12.9698, 77.7500, "08:15"),
        ]:
            db.add(
                Trip(
                    user_id=u.id,
                    college_id=mvit.id,
                    pickup_area=area,
                    pickup_lat=lat,
                    pickup_lng=lng,
                    drop_area="MVIT",
                    drop_lat=float(mvit.lat),
                    drop_lng=float(mvit.lng),
                    departure_time=dep,
                    days_of_week="Mon,Tue,Wed,Thu,Fri",
                    is_active=True,
                )
            )
        db.commit()
        bob_id = bob.id
        charlie_id = charlie_far.id
    finally:
        db.close()

    alice_token = _login("1mv24cs091@sirmvit.edu.in", "RoutePass!2026")
    bob_token = _login("1mv24cs092@sirmvit.edu.in", "RoutePass!2026")
    charlie_token = _login("1mv24cs093@sirmvit.edu.in", "RoutePass!2026")

    # 1. Real classmates on same route appear at top of matches
    m_res = client.get(
        "/api/matches?window=20",
        headers={"Authorization": f"Bearer {alice_token}"},
    )
    assert m_res.status_code == 200
    matches = m_res.json()["matches"]
    assert matches[0]["user_id"] == bob_id

    # 2. One-click broadcast sends request to everyone on same route (Bob yes, Charlie no)
    b_res = client.post(
        "/api/requests/broadcast",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={"window": 20, "cross_college": False, "include_unverified": False},
    )
    assert b_res.status_code == 201, b_res.text
    assert b_res.json()["sent_count"] >= 1
    assert any(r["to_user_id"] == bob_id for r in b_res.json()["requests"])
    assert all(r["to_user_id"] != charlie_id for r in b_res.json()["requests"])

    # 3. Bob receives incoming request with accurate route & departure time
    bob_reqs = client.get(
        "/api/requests",
        headers={"Authorization": f"Bearer {bob_token}"},
    )
    assert bob_reqs.status_code == 200
    incoming_from_alice = [
        r for r in bob_reqs.json()["incoming"] if r["from_name"] == "Real Student Alice"
    ]
    assert len(incoming_from_alice) == 1
    req_item = incoming_from_alice[0]
    assert req_item["from_area"] == "Yelahanka"
    assert req_item["to_area"] == "MVIT"
    assert req_item["departure_time"] in ("08:15", "08:20")
    assert req_item["partner_phone"] is None

    # Charlie (different route) did NOT receive Alice's request
    charlie_reqs = client.get(
        "/api/requests",
        headers={"Authorization": f"Bearer {charlie_token}"},
    )
    assert all(
        r["from_name"] != "Real Student Alice" for r in charlie_reqs.json()["incoming"]
    )

    # 4. Repeating broadcast does not send duplicate requests
    b2_res = client.post(
        "/api/requests/broadcast",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={"window": 20, "cross_college": False, "include_unverified": False},
    )
    assert b2_res.status_code == 201
    assert b2_res.json()["sent_count"] == 0

    # 5. Bob accepts -> phone number is revealed to both sides
    acc = client.post(
        f"/api/requests/{req_item['id']}/respond",
        headers={"Authorization": f"Bearer {bob_token}"},
        json={"status": "accepted"},
    )
    assert acc.status_code == 200
    assert acc.json()["status"] == "accepted"
    assert acc.json()["partner_phone"] == "9999900001"


def test_published_ride_visible_to_all_same_destination_and_reviewable():
    # Alice creates a driver ride Hebbal -> MVIT; Charlie (Whitefield -> MVIT, same destination) sees it
    _mark_driver_verified("1mv24cs091@sirmvit.edu.in")
    _mark_driver_verified("1mv24cs093@sirmvit.edu.in")
    alice_token = _login("1mv24cs091@sirmvit.edu.in", "RoutePass!2026")
    charlie_token = _login("1mv24cs093@sirmvit.edu.in", "RoutePass!2026")

    pub = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Hebbal",
            "drop_area": "MVIT",
            "departure_time": "08:30",
            "days_of_week": ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"],
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 3,
            "fuel_cost": 160,
        },
    )
    assert pub.status_code == 201, pub.text
    pub_trip_id = pub.json()["id"]

    feed = client.get(
        "/api/trips/published?destination=MVIT",
        headers={"Authorization": f"Bearer {charlie_token}"},
    )
    assert feed.status_code == 200, feed.text
    rides = feed.json()["rides"]
    alice_rides = [r for r in rides if r["trip_id"] == pub_trip_id]
    assert len(alice_rides) == 1
    assert alice_rides[0]["pickup_area"] == "Hebbal"
    assert alice_rides[0]["drop_area"] == "MVIT"

    # Charlie requests to join Alice's published ride
    req = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {charlie_token}"},
        json={"to_user_id": alice_rides[0]["user_id"], "trip_id": pub_trip_id, "message": "Join from Whitefield?"},
    )
    assert req.status_code == 201, req.text
    req_id = req.json()["id"]

    # Alice reviews incoming requests and declines Charlie cleanly
    inc = client.get("/api/requests", headers={"Authorization": f"Bearer {alice_token}"})
    assert inc.status_code == 200
    assert any(r["id"] == req_id and r["from_area"] == "Hebbal" and r["to_area"] == "MVIT" for r in inc.json()["incoming"])

    dec = client.post(
        f"/api/requests/{req_id}/respond",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={"status": "declined"},
    )
    assert dec.status_code == 200
    assert dec.json()["status"] == "declined"


def test_todays_active_rides_grouped_by_route():
    from datetime import datetime

    today_abbr = datetime.now().strftime("%a")
    other_day = "Sun" if today_abbr != "Sun" else "Sat"
    alice_token = _login("1mv24cs091@sirmvit.edu.in", "RoutePass!2026")
    bob_token = _login("1mv24cs092@sirmvit.edu.in", "RoutePass!2026")

    # Alice offers a ride running today
    pub_today = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "08:15",
            "days_of_week": [today_abbr],
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 2,
            "fuel_cost": 120,
        },
    )
    assert pub_today.status_code == 201
    today_id = pub_today.json()["id"]

    # Charlie has a ride NOT running today (replace trip)
    charlie_token = _login("1mv24cs093@sirmvit.edu.in", "RoutePass!2026")
    pub_other = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {charlie_token}"},
        json={
            "pickup_area": "Whitefield",
            "drop_area": "MVIT",
            "departure_time": "08:00",
            "days_of_week": [other_day],
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 2,
            "fuel_cost": 200,
        },
    )
    assert pub_other.status_code == 201
    other_id = pub_other.json()["id"]

    res = client.get(
        "/api/trips/published?today_only=true&origin=Yelahanka",
        headers={"Authorization": f"Bearer {bob_token}"},
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["today_day"] == today_abbr
    ride_ids = {r["trip_id"] for r in body["rides"]}
    assert today_id in ride_ids
    assert other_id not in ride_ids
    assert any(g["route_key"] == "Yelahanka → MVIT" and g["count"] >= 1 for g in body["grouped_routes"])


def test_official_bengaluru_fares_and_assembly_to_majestic():
    from seed import seed_areas

    db = SessionLocal()
    try:
        seed_areas(db)
    finally:
        db.close()

    res = client.post(
        "/api/route/compare",
        json={
            "home_area": "Assembly",
            "destination_area": "Majestic",
            "departure_time": "09:00",
            "weekday": 1,
            "rain": False,
        },
    )
    assert res.status_code == 200, res.text
    data = res.json()
    assert data["home_area"] == "Vidhana Soudha (Assembly)"
    assert data["destination_area"] == "Majestic"
    by_mode = {o["mode"]: o for o in data["options"]}

    # Official Bengaluru slabs + verified Assembly <-> Majestic override
    assert by_mode["auto"]["cost"] == 35
    assert by_mode["auto"]["data_badge"] == "Real data"
    assert by_mode["bus"]["data_badge"] == "Real data"
    assert by_mode["bus"]["cost"] in (10, 18, 25)
    assert by_mode["metro"]["data_badge"] == "Real data"
    assert by_mode["metro"]["cost"] in (11, 21)
    assert by_mode["cab"]["cost"] == 100
    assert by_mode["bike"]["data_badge"] == "Estimate"
    assert by_mode["own_car"]["data_badge"] == "Assumed"


def test_route_geometry_returns_polyline():
    res = client.get(
        "/api/route/geometry?lat1=13.1007&lng1=77.5963&lat2=13.151302&lng2=77.609974"
    )
    assert res.status_code == 200, res.text
    body = res.json()
    assert body["source"] in ("osrm", "haversine_fallback")
    assert len(body["points"]) >= 2
    assert len(body["points"][0]) == 2


def test_published_rides_in_sent_statuses():
    alice_token = _login("1mv24cs091@sirmvit.edu.in", "RoutePass!2026")
    bob_token = _login("1mv24cs092@sirmvit.edu.in", "RoutePass!2026")
    charlie_token = _login("1mv24cs093@sirmvit.edu.in", "RoutePass!2026")

    # Resolve Alice user ID from login response
    alice_login = client.post(
        "/api/auth/login",
        json={"email": "1mv24cs091@sirmvit.edu.in", "password": "RoutePass!2026"},
    ).json()
    alice_id = alice_login["user"]["id"]

    # 1. Alice publishes Ride A -> initially "open" in Sent
    r_pub_a = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "08:15",
            "repeat_mode": "daily",
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 3,
            "fuel_cost": 150,
        },
    )
    assert r_pub_a.status_code == 201
    trip_a = r_pub_a.json()["id"]

    sent_1 = client.get("/api/requests", headers={"Authorization": f"Bearer {alice_token}"}).json()
    pub_a_item = next(p for p in sent_1["published_rides"] if p["trip_id"] == trip_a)
    assert pub_a_item["status"] == "open"
    assert pub_a_item["seats_available"] == 3

    # Bob requests Ride A -> Bob has it in outgoing; Alice declines -> Ride A status becomes "rejected"
    r_req_bob = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {bob_token}"},
        json={"to_user_id": alice_id, "trip_id": trip_a, "message": "Seat please"},
    )
    assert r_req_bob.status_code == 201
    req_bob_id = r_req_bob.json()["id"]

    r_dec = client.post(
        f"/api/requests/{req_bob_id}/respond",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={"status": "declined"},
    )
    assert r_dec.status_code == 200

    sent_2 = client.get("/api/requests", headers={"Authorization": f"Bearer {alice_token}"}).json()
    assert next(p for p in sent_2["published_rides"] if p["trip_id"] == trip_a)["status"] == "rejected"

    # 2. Alice publishes Ride B, Charlie requests, Alice accepts -> "accepted"
    r_pub_b = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Hebbal",
            "drop_area": "MVIT",
            "departure_time": "08:30",
            "repeat_mode": "daily",
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 2,
        },
    )
    assert r_pub_b.status_code == 201
    trip_b = r_pub_b.json()["id"]

    r_req_ch = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {charlie_token}"},
        json={"to_user_id": alice_id, "trip_id": trip_b},
    )
    assert r_req_ch.status_code == 201
    req_ch_id = r_req_ch.json()["id"]

    r_acc = client.post(
        f"/api/requests/{req_ch_id}/respond",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={"status": "accepted"},
    )
    assert r_acc.status_code == 200
    sent_3 = client.get("/api/requests", headers={"Authorization": f"Bearer {alice_token}"}).json()
    assert next(p for p in sent_3["published_rides"] if p["trip_id"] == trip_b)["status"] == "accepted"

    # 3. Cancel Ride B -> "cancelled"
    r_del = client.delete(f"/api/trips/{trip_b}", headers={"Authorization": f"Bearer {alice_token}"})
    assert r_del.status_code == 200
    sent_4 = client.get("/api/requests", headers={"Authorization": f"Bearer {alice_token}"}).json()
    assert next(p for p in sent_4["published_rides"] if p["trip_id"] == trip_b)["status"] == "cancelled"


def test_ride_dates_tomorrow_repeating_per_date_and_past_blocking():
    from datetime import date, timedelta

    from migrate_ride_dates import run_ride_dates_migration
    from models import Trip

    today = date.today()
    yesterday_iso = (today - timedelta(days=1)).isoformat()
    today_iso = today.isoformat()
    tomorrow_iso = (today + timedelta(days=1)).isoformat()
    day2_iso = (today + timedelta(days=2)).isoformat()
    day3_iso = (today + timedelta(days=3)).isoformat()
    day4_iso = (today + timedelta(days=4)).isoformat()
    day6_iso = (today + timedelta(days=6)).isoformat()

    alice_token = _login("1mv24cs091@sirmvit.edu.in", "RoutePass!2026")
    bob_token = _login("1mv24cs092@sirmvit.edu.in", "RoutePass!2026")
    alice_id = client.post(
        "/api/auth/login",
        json={"email": "1mv24cs091@sirmvit.edu.in", "password": "RoutePass!2026"},
    ).json()["user"]["id"]

    # 1. Past dates are blocked when publishing and requesting
    past_pub = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "08:15",
            "repeat_mode": "single",
            "ride_date": yesterday_iso,
            "role": "driver",
            "seats_available": 2,
        },
    )
    assert past_pub.status_code == 400

    # 2. Book-tomorrow single-day ride
    tmr_pub = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "08:15",
            "repeat_mode": "single",
            "ride_date": tomorrow_iso,
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 2,
            "fuel_cost": 140,
        },
    )
    assert tmr_pub.status_code == 201, tmr_pub.text
    tmr_trip_id = tmr_pub.json()["id"]
    assert tmr_pub.json()["ride_date"] == tomorrow_iso
    assert tmr_pub.json()["is_recurring"] is False

    # Should NOT appear in Today's Active Rides, MUST appear for tomorrow's date
    today_list = client.get(
        "/api/trips/published?today_only=true&origin=Yelahanka",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert tmr_trip_id not in {r["trip_id"] for r in today_list["rides"]}

    tmr_list = client.get(
        f"/api/trips/published?date={tomorrow_iso}&origin=Yelahanka",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert tmr_trip_id in {r["trip_id"] for r in tmr_list["rides"]}

    # Requesting tomorrow's ride for day2 (wrong date) must be rejected; requesting tomorrow succeeds
    wrong_date_req = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {bob_token}"},
        json={"to_user_id": alice_id, "trip_id": tmr_trip_id, "ride_date": day2_iso},
    )
    assert wrong_date_req.status_code == 400

    ok_tmr_req = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {bob_token}"},
        json={"to_user_id": alice_id, "trip_id": tmr_trip_id, "ride_date": tomorrow_iso},
    )
    assert ok_tmr_req.status_code == 201, ok_tmr_req.text
    assert ok_tmr_req.json()["ride_date"] == tomorrow_iso

    # 3. Repeating daily ride: today + 6 days
    rep_pub = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Hebbal",
            "drop_area": "MVIT",
            "departure_time": "08:30",
            "repeat_mode": "daily",
            "start_date": today_iso,
            "end_date": day6_iso,
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 3,
            "fuel_cost": 180,
        },
    )
    assert rep_pub.status_code == 201, rep_pub.text
    rep_trip_id = rep_pub.json()["id"]
    assert rep_pub.json()["is_recurring"] is True

    # Today's occurrence appears in Today's Active Rides
    today_after = client.get(
        "/api/trips/published?today_only=true&origin=Hebbal",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert rep_trip_id in {r["trip_id"] for r in today_after["rides"]}

    # Matching on day2 matches rep_trip_id (when Bob aligns time/origin or via published)
    # Bob sends two separate per-date requests on the SAME repeating series
    req_d2 = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {bob_token}"},
        json={"to_user_id": alice_id, "trip_id": rep_trip_id, "ride_date": day2_iso},
    )
    assert req_d2.status_code == 201, req_d2.text

    req_d3 = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {bob_token}"},
        json={"to_user_id": alice_id, "trip_id": rep_trip_id, "ride_date": day3_iso},
    )
    assert req_d3.status_code == 201, req_d3.text

    # Cancel ONLY day3 occurrence on the repeating series -> rest of series stays active
    cancel_occ = client.delete(
        f"/api/trips/{rep_trip_id}?ride_date={day3_iso}",
        headers={"Authorization": f"Bearer {alice_token}"},
    )
    assert cancel_occ.status_code == 200
    assert cancel_occ.json()["status"] == "occurrence_cancelled"

    list_d3 = client.get(
        f"/api/trips/published?date={day3_iso}",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert rep_trip_id not in {r["trip_id"] for r in list_d3["rides"]}

    list_d4 = client.get(
        f"/api/trips/published?date={day4_iso}",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert rep_trip_id in {r["trip_id"] for r in list_d4["rides"]}

    # 4. Matching respects date: a ride scheduled only on `day4` does NOT match `?date=tomorrow`
    # Bob creates a single-day ride for tomorrow, Alice already has single-day ride on `tmr_trip_id` + repeating `rep_trip_id`
    # Check Monday vs Tuesday isolation cleanly with explicit single-day trip vs query date
    alice_only_day4 = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {alice_token}"},
        json={
            "pickup_area": "Jakkur",
            "drop_area": "MVIT",
            "departure_time": "08:15",
            "repeat_mode": "single",
            "ride_date": day4_iso,
            "role": "driver",
            "seats_available": 2,
        },
    )
    assert alice_only_day4.status_code == 201
    day4_id = alice_only_day4.json()["id"]
    tmr_jakkur = client.get(
        f"/api/trips/published?date={tomorrow_iso}",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert day4_id not in {r["trip_id"] for r in tmr_jakkur["rides"]}

    # Verify /api/matches?date=... returns Jakkur match on day4 and NOT on tomorrow
    m_tmr = client.get(
        f"/api/matches?window=20&origin=Jakkur&date={tomorrow_iso}&posted_only=true",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert alice_id not in {m["user_id"] for m in m_tmr["matches"]}
    m_d4 = client.get(
        f"/api/matches?window=20&origin=Jakkur&date={day4_iso}&posted_only=true",
        headers={"Authorization": f"Bearer {bob_token}"},
    ).json()
    assert alice_id in {m["user_id"] for m in m_d4["matches"]}
    alice_match_d4 = next(m for m in m_d4["matches"] if m["user_id"] == alice_id)
    assert alice_match_d4["ride_date"] == day4_iso

    # 5. Migration preserves legacy rides as single-day rides on saved date
    db = SessionLocal()
    try:
        t_row = db.get(Trip, tmr_trip_id)
        assert t_row is not None
        assert t_row.ride_date == tomorrow_iso
    finally:
        db.close()
    mig_res = run_ride_dates_migration()
    assert "added_columns" in mig_res





