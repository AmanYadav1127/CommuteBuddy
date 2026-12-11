"""Tests for the shared group-size fare breakdown calculation and confirmed-rider highlight."""

from __future__ import annotations

import os
import sys
from datetime import date, timedelta

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

from auth import hash_password
from database import SessionLocal
from fare_utils import calculate_group_fare_breakdown
from main import app
from models import College, User
from security import rate_limiter

client = TestClient(app)


def test_group_fare_breakdown_exact_division_4_3_2_1():
    bd = calculate_group_fare_breakdown(total_fare=120, max_people=4, confirmed_people=1)
    assert bd["total_fare"] == 120
    assert bd["max_people"] == 4
    assert bd["confirmed_people"] == 1
    assert bd["best_case_per_person"] == 30
    assert bd["any_rounded"] is False
    assert bd["rounding_note"] is None
    assert bd["share_note"] == "Your share can go up if fewer people join."

    rows = {r["people"]: r for r in bd["rows"]}
    assert list(rows.keys()) == [4, 3, 2, 1]
    assert rows[4]["per_person"] == 30 and rows[4]["is_full"] is True and rows[4]["rounded"] is False
    assert rows[3]["per_person"] == 40 and rows[3]["rounded"] is False
    assert rows[2]["per_person"] == 60 and rows[2]["rounded"] is False
    assert rows[1]["per_person"] == 120 and rows[1]["is_current"] is True


def test_group_fare_breakdown_rounding_non_divisible_total():
    # Rs 100 across 4, 3, 2, 1 -> 25, 34 (rounded up from 33.33), 50, 100
    bd = calculate_group_fare_breakdown(total_fare=100, max_people=4, confirmed_people=3)
    assert bd["any_rounded"] is True
    assert bd["rounding_note"] is not None
    assert bd["current_per_person"] == 34

    rows = {r["people"]: r for r in bd["rows"]}
    assert [rows[n]["per_person"] for n in (4, 3, 2, 1)] == [25, 34, 50, 100]
    assert rows[4]["rounded"] is False
    assert rows[3]["rounded"] is True
    assert rows[3]["is_current"] is True
    assert rows[2]["rounded"] is False
    assert rows[1]["rounded"] is False
    # Total collected at every group size never falls short of total fare
    for n, row in rows.items():
        assert n * row["per_person"] >= 100


def test_confirmed_people_highlight_updates_on_accept_and_cancel_and_route_compare():
    with TestClient(app):
        db = SessionLocal()
        try:
            mvit = db.query(College).filter(College.short_name == "MVIT").first()
            if mvit is None:
                from migrate_multi_college import run_migration

                run_migration()
                mvit = db.query(College).filter(College.short_name == "MVIT").first()

            specs = [
                ("Fare Pub", "1mv24cs211@sirmvit.edu.in"),
                ("Fare Rider", "1mv24cs212@sirmvit.edu.in"),
            ]
            ids = {}
            for name, email in specs:
                u = db.query(User).filter(User.email == email).first()
                if u is None:
                    u = User(
                        name=name,
                        email=email,
                        password_hash=hash_password("FarePass!2026"),
                        college_id=mvit.id,
                        college=mvit.name,
                        home_area="Yelahanka",
                        usual_departure="08:30",
                        phone="9876500222",
                        verified=True,
                        verification_status="verified_college",
                        has_vehicle=True,
                        dl_verified=True,
                        dl_verification_status="verified",
                        dl_expiry_date="2035-01-01",
                        role="user",
                        is_demo=False,
                    )
                    db.add(u)
                    db.flush()
                ids[email] = u.id
            db.commit()
            pub_id = ids["1mv24cs211@sirmvit.edu.in"]
        finally:
            db.close()

        rate_limiter.clear()
        pub_tok = client.post(
            "/api/auth/login",
            json={"email": "1mv24cs211@sirmvit.edu.in", "password": "FarePass!2026"},
        ).json()["access_token"]
        rider_tok = client.post(
            "/api/auth/login",
            json={"email": "1mv24cs212@sirmvit.edu.in", "password": "FarePass!2026"},
        ).json()["access_token"]

        tomorrow = (date.today() + timedelta(days=1)).isoformat()

        # Route compare shared options carry fare_breakdown
        cmp_res = client.post(
            "/api/route/compare",
            json={"home_area": "Yelahanka", "departure_time": "08:30", "weekday": 1, "rain": False},
        )
        assert cmp_res.status_code == 200
        shared_opts = [o for o in cmp_res.json()["options"] if o["category"] == "shared"]
        assert len(shared_opts) >= 2
        for opt in shared_opts:
            assert opt["fare_breakdown"] is not None
            assert opt["fare_breakdown"]["best_case_per_person"] == opt["per_rider_cost"]

        # Publisher posts driver ride: Rs 120, 3 offered seats -> max 4 people, Rs 30 best-case
        t_res = client.post(
            "/api/trips",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={
                "pickup_area": "Yelahanka",
                "drop_area": "MVIT",
                "departure_time": "08:30",
                "repeat_mode": "single",
                "ride_date": tomorrow,
                "role": "driver",
                "vehicle_type": "car",
                "seats_available": 3,
                "fuel_cost": 120,
            },
        )
        assert t_res.status_code == 201
        tid = t_res.json()["id"]

        # Before acceptance: confirmed_people == 1
        pub_before = client.get(
            f"/api/trips/published?date={tomorrow}",
            headers={"Authorization": f"Bearer {rider_tok}"},
        ).json()
        r_before = next(r for r in pub_before["rides"] if r["trip_id"] == tid)
        assert r_before["total_fare"] == 120
        assert r_before["max_people"] == 4
        assert r_before["confirmed_people"] == 1
        assert r_before["cost_split"] == 30
        assert [row["per_person"] for row in r_before["fare_breakdown"]["rows"]] == [30, 40, 60, 120]
        assert next(row for row in r_before["fare_breakdown"]["rows"] if row["is_current"])["people"] == 1

        # Rider requests & publisher accepts -> confirmed_people becomes 2
        req_id = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": tid, "ride_date": tomorrow},
        ).json()["id"]
        acc = client.post(
            f"/api/requests/{req_id}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "accepted"},
        ).json()
        chat_id = acc["chat_id"]

        pub_acc = client.get(
            f"/api/trips/published?date={tomorrow}",
            headers={"Authorization": f"Bearer {rider_tok}"},
        ).json()
        r_acc = next(r for r in pub_acc["rides"] if r["trip_id"] == tid)
        assert r_acc["confirmed_people"] == 2
        assert next(row for row in r_acc["fare_breakdown"]["rows"] if row["is_current"])["people"] == 2

        # Matches & Chat detail report identical confirmed_people == 2
        m_res = client.get(
            f"/api/matches?origin=Yelahanka&date={tomorrow}&posted_only=true",
            headers={"Authorization": f"Bearer {rider_tok}"},
        ).json()
        m_pub = next(m for m in m_res["matches"] if m["user_id"] == pub_id)
        assert m_pub["confirmed_people"] == 2

        c_det = client.get(
            f"/api/chats/{chat_id}",
            headers={"Authorization": f"Bearer {rider_tok}"},
        ).json()
        assert c_det["chat"]["fare_breakdown"]["confirmed_people"] == 2

        # Rider cancels -> confirmed_people returns to 1
        assert client.delete(
            f"/api/requests/{req_id}",
            headers={"Authorization": f"Bearer {rider_tok}"},
        ).status_code == 200
        pub_cancel = client.get(
            f"/api/trips/published?date={tomorrow}",
            headers={"Authorization": f"Bearer {rider_tok}"},
        ).json()
        r_cancel = next(r for r in pub_cancel["rides"] if r["trip_id"] == tid)
        assert r_cancel["confirmed_people"] == 1
        assert next(row for row in r_cancel["fare_breakdown"]["rows"] if row["is_current"])["people"] == 1
