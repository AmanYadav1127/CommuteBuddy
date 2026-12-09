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


def test_admin_excluded_from_matches_and_dashboard_carpool_share():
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
    assert req_item["departure_time"] == "08:15"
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


