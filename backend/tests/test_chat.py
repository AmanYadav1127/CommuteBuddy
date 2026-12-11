"""Tests for 1-to-1 ride chats: lifecycle, permissions, safety, unread counts, and expiry."""

from __future__ import annotations

import os
import sys
from datetime import date, timedelta

from fastapi.testclient import TestClient

sys.path.insert(0, os.path.abspath(os.path.join(os.path.dirname(__file__), "..")))

import config
from auth import hash_password
from database import SessionLocal
from main import app
from migrate_chat import run_chat_migration
from models import CarpoolRequest, Chat, College, Trip, User, UserBlock
from security import rate_limiter

client = TestClient(app)


def _ensure_chat_users(db):
    mvit = db.query(College).filter(College.short_name == "MVIT").first()
    if mvit is None:
        from migrate_multi_college import run_migration

        run_migration()
        mvit = db.query(College).filter(College.short_name == "MVIT").first()

    specs = [
        ("Chat Publisher", "1mv24cs201@sirmvit.edu.in", "Yelahanka"),
        ("Chat Rider", "1mv24cs202@sirmvit.edu.in", "Yelahanka"),
        ("Chat Outsider", "1mv24cs203@sirmvit.edu.in", "Hebbal"),
    ]
    out = {}
    for name, email, area in specs:
        u = db.query(User).filter(User.email == email).first()
        if u is None:
            u = User(
                name=name,
                email=email,
                password_hash=hash_password("ChatPass!2026"),
                college_id=mvit.id,
                college=mvit.name,
                home_area=area,
                usual_departure="08:30",
                phone="9876500111",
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
        out[email] = u.id
    db.commit()
    return mvit.id, out


def _login(email: str) -> str:
    rate_limiter.clear()
    res = client.post("/api/auth/login", json={"email": email, "password": "ChatPass!2026"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_chat_created_only_on_acceptance_and_not_on_pending_or_decline():
    with TestClient(app):
        db = SessionLocal()
        try:
            _, uids = _ensure_chat_users(db)
            pub_id = uids["1mv24cs201@sirmvit.edu.in"]
        finally:
            db.close()

        pub_tok = _login("1mv24cs201@sirmvit.edu.in")
        rider_tok = _login("1mv24cs202@sirmvit.edu.in")
        tomorrow = (date.today() + timedelta(days=1)).isoformat()

        trip_res = client.post(
            "/api/trips",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={
                "pickup_area": "Yelahanka",
                "drop_area": "MVIT",
                "departure_time": "08:30",
                "repeat_mode": "single",
                "ride_date": tomorrow,
                "role": "driver",
                "seats_available": 2,
            },
        )
        assert trip_res.status_code == 201
        trip_id = trip_res.json()["id"]

        # Rider sends request -> pending, so NO chat exists
        req1 = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": trip_id, "ride_date": tomorrow},
        )
        assert req1.status_code == 201
        assert req1.json()["chat_id"] is None

        # Publisher declines -> still NO chat created
        dec = client.post(
            f"/api/requests/{req1.json()['id']}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "declined"},
        )
        assert dec.status_code == 200
        assert dec.json()["chat_id"] is None

        # New request for same ride -> accepted -> chat created automatically
        req2 = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": trip_id, "ride_date": tomorrow},
        )
        assert req2.status_code == 201
        acc = client.post(
            f"/api/requests/{req2.json()['id']}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "accepted"},
        )
        assert acc.status_code == 200
        chat_id = acc.json()["chat_id"]
        assert isinstance(chat_id, int)

        # Both participants can open the chat immediately; no phone exposed in chat payload
        for tok in (pub_tok, rider_tok):
            det = client.get(f"/api/chats/{chat_id}", headers={"Authorization": f"Bearer {tok}"})
            assert det.status_code == 200
            raw = det.text
            assert "9876500111" not in raw
            assert det.json()["chat"]["status"] == "active"


def test_third_user_blocked_and_unread_notifications_work():
    with TestClient(app):
        db = SessionLocal()
        try:
            _, uids = _ensure_chat_users(db)
            pub_id = uids["1mv24cs201@sirmvit.edu.in"]
        finally:
            db.close()

        pub_tok = _login("1mv24cs201@sirmvit.edu.in")
        rider_tok = _login("1mv24cs202@sirmvit.edu.in")
        outsider_tok = _login("1mv24cs203@sirmvit.edu.in")

        d1 = (date.today() + timedelta(days=2)).isoformat()
        d2 = (date.today() + timedelta(days=3)).isoformat()
        d4 = (date.today() + timedelta(days=4)).isoformat()

        # Repeating ride accepted across 2 dates -> keeps reusing SAME chat
        trip_res = client.post(
            "/api/trips",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={
                "pickup_area": "Yelahanka",
                "drop_area": "MVIT",
                "departure_time": "08:45",
                "repeat_mode": "daily",
                "start_date": d1,
                "end_date": d4,
                "role": "driver",
                "seats_available": 3,
            },
        )
        assert trip_res.status_code == 201
        trip_id = trip_res.json()["id"]

        r_d1 = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": trip_id, "ride_date": d1},
        ).json()
        chat_d1 = client.post(
            f"/api/requests/{r_d1['id']}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "accepted"},
        ).json()["chat_id"]

        r_d2 = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": trip_id, "ride_date": d2},
        ).json()
        chat_d2 = client.post(
            f"/api/requests/{r_d2['id']}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "accepted"},
        ).json()["chat_id"]
        assert chat_d1 == chat_d2

        # Third user CANNOT read or send in this chat
        assert client.get(
            f"/api/chats/{chat_d1}", headers={"Authorization": f"Bearer {outsider_tok}"}
        ).status_code == 403
        assert client.post(
            f"/api/chats/{chat_d1}/messages",
            headers={"Authorization": f"Bearer {outsider_tok}"},
            json={"body": "Sneaking in"},
        ).status_code == 403

        # Message length limit & rate limit respected
        over_len = "x" * (int(config.CHAT_CONFIG["max_message_length"]) + 10)
        assert client.post(
            f"/api/chats/{chat_d1}/messages",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"body": over_len},
        ).status_code == 400

        # Rider sends 2 messages tagged with dates -> Publisher gets unread_count = 2
        rate_limiter.clear()
        m1 = client.post(
            f"/api/chats/{chat_d1}/messages",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"body": "See you at gate on day 1", "ride_date": d1},
        )
        assert m1.status_code == 201
        assert m1.json()["ride_date"] == d1

        m2 = client.post(
            f"/api/chats/{chat_d1}/messages",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"body": "Also day 2!", "ride_date": d2},
        )
        assert m2.status_code == 201

        pub_chats = client.get("/api/chats", headers={"Authorization": f"Bearer {pub_tok}"}).json()
        this_chat = next(c for c in pub_chats["chats"] if c["id"] == chat_d1)
        assert this_chat["unread_count"] == 2
        assert d1 in this_chat["accepted_dates"] and d2 in this_chat["accepted_dates"]

        # Reading chat clears unread_count to 0
        det = client.get(f"/api/chats/{chat_d1}", headers={"Authorization": f"Bearer {pub_tok}"})
        assert det.status_code == 200
        pub_chats_after = client.get("/api/chats", headers={"Authorization": f"Bearer {pub_tok}"}).json()
        this_chat_after = next(c for c in pub_chats_after["chats"] if c["id"] == chat_d1)
        assert this_chat_after["unread_count"] == 0


def test_cancelled_blocked_and_expired_chats_become_readonly():
    with TestClient(app):
        db = SessionLocal()
        try:
            _, uids = _ensure_chat_users(db)
            pub_id = uids["1mv24cs201@sirmvit.edu.in"]
            rider_id = uids["1mv24cs202@sirmvit.edu.in"]
            # Clean any leftover blocks between them first
            db.query(UserBlock).filter(
                ((UserBlock.blocker_id == pub_id) & (UserBlock.blocked_user_id == rider_id))
                | ((UserBlock.blocker_id == rider_id) & (UserBlock.blocked_user_id == pub_id))
            ).delete()
            db.commit()
        finally:
            db.close()

        pub_tok = _login("1mv24cs201@sirmvit.edu.in")
        rider_tok = _login("1mv24cs202@sirmvit.edu.in")
        d5 = (date.today() + timedelta(days=5)).isoformat()

        # Case A: Ride cancellation makes chat read-only
        t_cancel = client.post(
            "/api/trips",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={
                "pickup_area": "Yelahanka",
                "drop_area": "MVIT",
                "departure_time": "09:00",
                "repeat_mode": "single",
                "ride_date": d5,
                "role": "driver",
                "seats_available": 2,
            },
        ).json()["id"]
        req_c = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": t_cancel, "ride_date": d5},
        ).json()["id"]
        chat_c = client.post(
            f"/api/requests/{req_c}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "accepted"},
        ).json()["chat_id"]

        client.delete(f"/api/trips/{t_cancel}", headers={"Authorization": f"Bearer {pub_tok}"})
        send_cancelled = client.post(
            f"/api/chats/{chat_c}/messages",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"body": "Still going?"},
        )
        assert send_cancelled.status_code == 400
        assert "cancelled" in send_cancelled.json()["detail"].lower()

        # Case B: Blocking inside chat closes it for both people & silences notifications
        d6 = (date.today() + timedelta(days=6)).isoformat()
        t_blk = client.post(
            "/api/trips",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={
                "pickup_area": "Yelahanka",
                "drop_area": "MVIT",
                "departure_time": "09:10",
                "repeat_mode": "single",
                "ride_date": d6,
                "role": "driver",
                "seats_available": 2,
            },
        ).json()["id"]
        req_b = client.post(
            "/api/requests",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"to_user_id": pub_id, "trip_id": t_blk, "ride_date": d6},
        ).json()["id"]
        chat_b = client.post(
            f"/api/requests/{req_b}/respond",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"status": "accepted"},
        ).json()["chat_id"]

        rep = client.post(
            f"/api/chats/{chat_b}/report",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"reason": "No show", "details": "Did not reply"},
        )
        assert rep.status_code == 201

        blk = client.post(
            f"/api/chats/{chat_b}/block",
            headers={"Authorization": f"Bearer {rider_tok}"},
        )
        assert blk.status_code == 200

        # Neither participant can send messages once blocked
        assert client.post(
            f"/api/chats/{chat_b}/messages",
            headers={"Authorization": f"Bearer {pub_tok}"},
            json={"body": "Hello?"},
        ).status_code == 400
        assert client.post(
            f"/api/chats/{chat_b}/messages",
            headers={"Authorization": f"Bearer {rider_tok}"},
            json={"body": "Hello?"},
        ).status_code == 400

        # Clean up block for subsequent tests
        client.delete(f"/api/safety/block/{pub_id}", headers={"Authorization": f"Bearer {rider_tok}"})

        # Case C: Past date -> read_only during grace period, archived after grace_days
        grace = int(config.CHAT_CONFIG.get("read_only_grace_days", 2))
        db = SessionLocal()
        try:
            c_obj = db.get(Chat, chat_b)
            assert c_obj is not None
            c_obj.ride_date = (date.today() - timedelta(days=1)).isoformat()
            c_obj.accepted_dates = c_obj.ride_date
            t_obj = db.get(Trip, t_blk)
            t_obj.ride_date = c_obj.ride_date
            db.commit()
        finally:
            db.close()

        det_ro = client.get(f"/api/chats/{chat_b}", headers={"Authorization": f"Bearer {rider_tok}"}).json()
        assert det_ro["chat"]["status"] == "read_only"
        assert det_ro["chat"]["is_writable"] is False

        db = SessionLocal()
        try:
            c_obj = db.get(Chat, chat_b)
            c_obj.ride_date = (date.today() - timedelta(days=grace + 2)).isoformat()
            c_obj.accepted_dates = c_obj.ride_date
            db.commit()
        finally:
            db.close()

        lst_default = client.get("/api/chats", headers={"Authorization": f"Bearer {rider_tok}"}).json()
        assert all(c["id"] != chat_b for c in lst_default["chats"])
        lst_arch = client.get(
            "/api/chats?include_archived=true", headers={"Authorization": f"Bearer {rider_tok}"}
        ).json()
        arch_item = next(c for c in lst_arch["chats"] if c["id"] == chat_b)
        assert arch_item["status"] == "archived"

        # Migration smoke check
        mig = run_chat_migration()
        assert "backfilled_chats" in mig
