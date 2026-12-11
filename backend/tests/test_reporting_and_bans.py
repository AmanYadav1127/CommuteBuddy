"""Tests for user reporting, warnings, auto-ban, manual ban, ban reversal, expiry, and admin access control."""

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
from migrate_reports import run_reports_migration
from models import (
    AuditLog,
    CarpoolRequest,
    Chat,
    College,
    Trip,
    User,
    UserNotice,
    UserReport,
    UserStatus,
    UserWarning,
)
from security import rate_limiter, utcnow_naive

client = TestClient(app)


def _create_user(db, college_id: int, college_name: str, name: str, email: str, area: str = "Yelahanka") -> User:
    u = db.query(User).filter(User.email == email).first()
    if u is None:
        u = User(
            name=name,
            email=email,
            password_hash=hash_password("ReportPass!2026"),
            college_id=college_id,
            college=college_name,
            home_area=area,
            usual_departure="08:30",
            phone="9876543210",
            verified=True,
            verification_status="verified_college",
            role="user",
            is_admin=False,
            is_demo=False,
        )
        db.add(u)
        db.flush()
        db.add(UserStatus(user_id=u.id, status="active"))
        db.commit()
        db.refresh(u)
    return u


def _login(email: str, password: str = "ReportPass!2026") -> tuple[str, dict]:
    rate_limiter.clear()
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    assert res.status_code == 200, res.text
    return res.json()["access_token"], res.json()


def _login_admin() -> str:
    rate_limiter.clear()
    res = client.post("/api/auth/admin-login", json={"email": "admin@commutebuddy.in", "password": "admin123"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def _link_users_via_trip_request(db, reporter: User, target: User, college_id: int, suffix: str = "1") -> tuple[int, int]:
    tomorrow = (date.today() + timedelta(days=2)).isoformat()
    trip = Trip(
        user_id=target.id,
        college_id=college_id,
        pickup_area="Yelahanka",
        pickup_lat=13.1007,
        pickup_lng=77.5963,
        drop_area="MVIT",
        drop_lat=13.151302,
        drop_lng=77.609974,
        departure_time="08:30",
        days_of_week="Mon,Tue,Wed,Thu,Fri",
        is_recurring=False,
        ride_date=tomorrow,
        role="driver",
        vehicle_type="car",
        seats_available=3,
        fuel_cost=120.0,
        is_active=True,
    )
    db.add(trip)
    db.flush()
    req = CarpoolRequest(
        college_id=college_id,
        from_user_id=reporter.id,
        to_user_id=target.id,
        trip_id=trip.id,
        ride_date=tomorrow,
        status="accepted",
        message=f"Link {suffix}",
    )
    db.add(req)
    chat = Chat(
        ride_id=trip.id,
        publisher_id=target.id,
        rider_id=reporter.id,
        college_id=college_id,
        ride_date=tomorrow,
        accepted_dates=tomorrow,
        is_recurring=False,
        status="active",
    )
    db.add(chat)
    db.commit()
    return trip.id, chat.id


def test_self_admin_stranger_and_duplicate_reports_refused():
    with TestClient(app):
        db = SessionLocal()
        try:
            mvit = db.query(College).filter(College.short_name == "MVIT").first()
            assert mvit is not None
            rep_u = _create_user(db, mvit.id, mvit.name, "Reporter One", "1mv24cs301@sirmvit.edu.in")
            target_u = _create_user(db, mvit.id, mvit.name, "Target One", "1mv24cs302@sirmvit.edu.in")
            stranger_u = _create_user(db, mvit.id, mvit.name, "Stranger One", "1mv24cs303@sirmvit.edu.in")
            admin_u = db.query(User).filter(User.email == "admin@commutebuddy.in").first()
            trip_id, chat_id = _link_users_via_trip_request(db, rep_u, target_u, mvit.id, "dup")
            rep_id, target_id, stranger_id, admin_id = rep_u.id, target_u.id, stranger_u.id, admin_u.id
        finally:
            db.close()

        rep_tok, _ = _login("1mv24cs301@sirmvit.edu.in")

        # 1. Self-report refused
        r_self = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={"user_id": rep_id, "reason": "spam", "source_type": "profile"},
        )
        assert r_self.status_code == 400

        # 2. Admin report refused
        r_adm = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={"user_id": admin_id, "reason": "spam", "source_type": "profile"},
        )
        assert r_adm.status_code == 403

        # 3. Stranger report refused (no shared ride, request, or chat)
        r_stranger = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={"user_id": stranger_id, "reason": "fake profile", "source_type": "profile"},
        )
        assert r_stranger.status_code == 403

        # 4. Normal user cannot open admin reports
        r_non_admin = client.get("/api/admin/reports", headers={"Authorization": f"Bearer {rep_tok}"})
        assert r_non_admin.status_code == 403

        # 5. Valid ride report succeeds once; second for same ride is refused
        ok_ride = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={
                "user_id": target_id,
                "reason": "no-show",
                "details": "Left 15m early",
                "source_type": "ride",
                "trip_id": trip_id,
            },
        )
        assert ok_ride.status_code == 201

        dup_ride = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={
                "user_id": target_id,
                "reason": "no-show",
                "source_type": "ride",
                "trip_id": trip_id,
            },
        )
        assert dup_ride.status_code == 400
        assert "already reported" in dup_ride.json()["detail"].lower()

        # 6. Chat report succeeds once; second for same chat is refused
        ok_chat = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={
                "user_id": target_id,
                "reason": "harassment",
                "source_type": "chat",
                "chat_id": chat_id,
            },
        )
        assert ok_chat.status_code == 201

        dup_chat = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={
                "user_id": target_id,
                "reason": "harassment",
                "source_type": "chat",
                "chat_id": chat_id,
            },
        )
        assert dup_chat.status_code == 400

        # 7. Admin reports page shows total_reports=2 but unique_reporters=1 (same person!)
        adm_tok = _login_admin()
        adm_res = client.get("/api/admin/reports", headers={"Authorization": f"Bearer {adm_tok}"})
        assert adm_res.status_code == 200
        grp = next(g for g in adm_res.json()["groups"] if g["reported_user_id"] == target_id)
        assert grp["total_reports"] == 2
        assert grp["unique_reporters"] == 1
        assert grp["active_unique_reporters"] == 1


def test_thresholds_dismiss_expiry_autoban_consequences_and_unban():
    cfg = config.get_moderation_config()
    warn_thr = int(cfg["warning_threshold_unique_reporters"])
    ban_thr = int(cfg["auto_ban_threshold_unique_reporters"])
    expiry_days = int(cfg["report_expiry_days"])

    with TestClient(app):
        db = SessionLocal()
        try:
            mvit = db.query(College).filter(College.short_name == "MVIT").first()
            target = _create_user(db, mvit.id, mvit.name, "Bad Actor", "1mv24cs400@sirmvit.edu.in")
            target_id = target.id

            # Create an old expired report (> expiry_days old) + 1 dismissed report
            exp_reporter = _create_user(db, mvit.id, mvit.name, "Old Reporter", "1mv24cs490@sirmvit.edu.in")
            _link_users_via_trip_request(db, exp_reporter, target, mvit.id, "old")
            db.add(
                UserReport(
                    reporter_id=exp_reporter.id,
                    reported_user_id=target_id,
                    reason="spam",
                    source_type="profile",
                    status="new",
                    created_at=utcnow_naive() - timedelta(days=expiry_days + 5),
                )
            )

            # Create 15 distinct reporters linked to target
            reporter_emails = []
            links = []
            for i in range(ban_thr + 1):
                ru = _create_user(
                    db,
                    mvit.id,
                    mvit.name,
                    f"Reporter {i}",
                    f"1mv24cs{401 + i}@sirmvit.edu.in",
                )
                trip_id, chat_id = _link_users_via_trip_request(db, ru, target, mvit.id, str(i))
                reporter_emails.append(ru.email)
                links.append((ru.id, ru.email, trip_id, chat_id))

            # Also create an active ride + pending outgoing request for target so we verify ban cancels them
            tomorrow = (date.today() + timedelta(days=3)).isoformat()
            extra_rider = _create_user(db, mvit.id, mvit.name, "Extra Rider", "1mv24cs488@sirmvit.edu.in")
            active_trip = Trip(
                user_id=target_id,
                college_id=mvit.id,
                pickup_area="Yelahanka",
                pickup_lat=13.1007,
                pickup_lng=77.5963,
                drop_area="MVIT",
                drop_lat=13.151302,
                drop_lng=77.609974,
                departure_time="08:30",
                ride_date=tomorrow,
                role="driver",
                seats_available=2,
                is_active=True,
            )
            db.add(active_trip)
            db.flush()
            pending_in = CarpoolRequest(
                college_id=mvit.id,
                from_user_id=extra_rider.id,
                to_user_id=target_id,
                trip_id=active_trip.id,
                ride_date=tomorrow,
                status="pending",
                message="Can I join?",
            )
            outgoing_req = CarpoolRequest(
                college_id=mvit.id,
                from_user_id=target_id,
                to_user_id=extra_rider.id,
                ride_date=tomorrow,
                status="pending",
                message="Pick me up",
            )
            db.add_all([pending_in, outgoing_req])
            db.commit()
            active_trip_id = active_trip.id
            extra_rider_id = extra_rider.id
            outgoing_req_id = outgoing_req.id
        finally:
            db.close()

        adm_tok = _login_admin()
        target_tok, _ = _login("1mv24cs400@sirmvit.edu.in")

        # Confirm expired report did NOT trigger warning yet
        w0 = client.get("/api/safety/warnings/active", headers={"Authorization": f"Bearer {target_tok}"})
        assert w0.status_code == 200
        assert len(w0.json()) == 0

        # Submit (warn_thr - 1) reports, plus 1 report that gets dismissed -> still NO warning
        for idx in range(warn_thr - 1):
            tok, _ = _login(links[idx][1])
            res = client.post(
                "/api/safety/report",
                headers={"Authorization": f"Bearer {tok}"},
                json={"user_id": target_id, "reason": "unsafe behaviour", "source_type": "ride", "trip_id": links[idx][2]},
            )
            assert res.status_code == 201

        tok_dis, _ = _login(links[warn_thr][1])
        res_dis = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {tok_dis}"},
            json={"user_id": target_id, "reason": "other", "source_type": "ride", "trip_id": links[warn_thr][2]},
        )
        assert res_dis.status_code == 201
        dis_id = res_dis.json()["id"]

        # Warning WAS triggered on the 5th active report, let's also test dismissing a report stops counting for next user/cycle:
        # First verify warning appeared and `seen_at` gets recorded when target opens the app
        w1 = client.get("/api/safety/warnings/active", headers={"Authorization": f"Bearer {target_tok}"})
        assert w1.status_code == 200
        assert len(w1.json()) == 1
        assert w1.json()[0]["seen_at"] is not None

        ack = client.post(
            f"/api/safety/warnings/{w1.json()[0]['id']}/acknowledge",
            headers={"Authorization": f"Bearer {target_tok}"},
        )
        assert ack.status_code == 200

        # Dismiss report #5 -> active unique reporters drops to 4!
        dis_resp = client.post(
            f"/api/admin/reports/{dis_id}/dismiss",
            headers={"Authorization": f"Bearer {adm_tok}"},
            json={"note": "Not enough evidence"},
        )
        assert dis_resp.status_code == 200
        assert dis_resp.json()["active_unique_reporters"] == warn_thr - 1

        # Wait: earlier loop 1 submitted 0..3 (4), and dismissed index 5 -> 4 active.
        # Submitting index 4 and 6..15 submits 11 more -> 4 + 11 = 15 active unique reporters!
        for idx in [warn_thr - 1, *range(warn_thr + 1, ban_thr + 1)]:
            tok, _ = _login(links[idx][1])
            res = client.post(
                "/api/safety/report",
                headers={"Authorization": f"Bearer {tok}"},
                json={
                    "user_id": target_id,
                    "reason": "harassment",
                    "details": "<script>alert('xss')</script> rude behaviour",
                    "source_type": "ride",
                    "trip_id": links[idx][2],
                },
            )
            assert res.status_code == 201, res.text

        # Target should now be AUTO-BANNED!
        # 1. Existing session stops working immediately
        me_after = client.get("/api/me", headers={"Authorization": f"Bearer {target_tok}"})
        assert me_after.status_code == 401

        # 2. Cannot log in; error shows reason category and admin contact without naming reporters
        rate_limiter.clear()
        login_banned = client.post(
            "/api/auth/login",
            json={"email": "1mv24cs400@sirmvit.edu.in", "password": "ReportPass!2026"},
        )
        assert login_banned.status_code == 403
        detail = login_banned.json()["detail"]
        assert "banned" in detail.lower()
        assert cfg["admin_contact"] in detail
        assert "Reporter" not in detail

        # 3. Rides cancelled, riders notified, outgoing requests cancelled, chats read-only, excluded from matches/published
        rider_tok, _ = _login("1mv24cs488@sirmvit.edu.in")
        notices_res = client.get("/api/safety/notices", headers={"Authorization": f"Bearer {rider_tok}"})
        assert notices_res.status_code == 200
        assert any(n["kind"] == "ride_cancelled" for n in notices_res.json())

        matches_res = client.get("/api/matches", headers={"Authorization": f"Bearer {rider_tok}"})
        assert matches_res.status_code == 200
        assert all(m["user_id"] != target_id for m in matches_res.json()["matches"])

        pub_res = client.get("/api/trips/published", headers={"Authorization": f"Bearer {rider_tok}"})
        assert pub_res.status_code == 200
        assert all(r["user_id"] != target_id for r in pub_res.json()["rides"])

        chat_res = client.get(f"/api/chats/{links[0][3]}", headers={"Authorization": f"Bearer {links[0][1] and _login(links[0][1])[0]}"})
        assert chat_res.status_code == 200
        assert chat_res.json()["chat"]["status"] == "read_only"
        assert chat_res.json()["chat"]["is_writable"] is False

        db = SessionLocal()
        try:
            assert db.get(Trip, active_trip_id).is_active is False
            assert db.get(CarpoolRequest, outgoing_req_id).status == "cancelled"
            assert db.query(User).filter(User.id == target_id).first() is not None
        finally:
            db.close()

        # 4. Target appears at the TOP of /api/admin/reports marked Auto-banned
        rep_page = client.get("/api/admin/reports", headers={"Authorization": f"Bearer {adm_tok}"}).json()
        assert rep_page["groups"][0]["reported_user_id"] == target_id
        assert rep_page["groups"][0]["auto_banned"] is True
        assert rep_page["groups"][0]["needs_admin_review"] is True

        # 5. Admin reverses ban -> active count resets, audit log records admin name, user can log in again!
        unban_res = client.post(
            f"/api/admin/users/{target_id}/unban",
            headers={"Authorization": f"Bearer {adm_tok}"},
            json={"note": "Reviewed and cleared after hearing both sides"},
        )
        assert unban_res.status_code == 200
        assert unban_res.json()["ban_reversed"] is True

        rep_after_unban = client.get("/api/admin/reports", headers={"Authorization": f"Bearer {adm_tok}"}).json()
        grp_after = next(g for g in rep_after_unban["groups"] if g["reported_user_id"] == target_id)
        assert grp_after["active_unique_reporters"] == 0
        assert grp_after["account_status"] == "active"

        target_tok2, _ = _login("1mv24cs400@sirmvit.edu.in")
        assert client.get("/api/me", headers={"Authorization": f"Bearer {target_tok2}"}).status_code == 200

        # Audit log recorded admin name & reverse_ban
        db = SessionLocal()
        try:
            rev_log = (
                db.query(AuditLog)
                .filter(AuditLog.action == "reverse_ban")
                .order_by(AuditLog.id.desc())
                .first()
            )
            assert rev_log is not None
            assert "Admin" in (rev_log.details or "")
            assert extra_rider_id > 0
        finally:
            db.close()

        # Migration idempotency check
        mig = run_reports_migration()
        assert "seeded_user_statuses" in mig


def test_manual_ban_admin_warn_review_filters_and_daily_rate_limit():
    cfg = config.get_moderation_config()
    daily_limit = int(cfg["max_reports_per_day"])

    with TestClient(app):
        db = SessionLocal()
        try:
            mvit = db.query(College).filter(College.short_name == "MVIT").first()
            reporter = _create_user(db, mvit.id, mvit.name, "Rate Reporter", "1mv24cs500@sirmvit.edu.in")
            target = _create_user(db, mvit.id, mvit.name, "Manual Ban Target", "1mv24cs501@sirmvit.edu.in")
            rep_id, target_id = reporter.id, target.id
            trips_for_rate = []
            for i in range(daily_limit + 2):
                tid, _ = _link_users_via_trip_request(db, reporter, target, mvit.id, f"rate-{i}")
                trips_for_rate.append(tid)
        finally:
            db.close()

        rep_tok, _ = _login("1mv24cs500@sirmvit.edu.in")
        target_tok, _ = _login("1mv24cs501@sirmvit.edu.in")
        adm_tok = _login_admin()

        # Submit up to daily_limit reports -> succeeds, next report -> 429 rate limit
        created_rep_id = None
        for i in range(daily_limit):
            r = client.post(
                "/api/safety/report",
                headers={"Authorization": f"Bearer {rep_tok}"},
                json={
                    "user_id": target_id,
                    "reason": "spam",
                    "details": f"Spam ride #{i}",
                    "source_type": "ride",
                    "trip_id": trips_for_rate[i],
                },
            )
            assert r.status_code == 201, r.text
            created_rep_id = r.json()["id"]

        over_limit = client.post(
            "/api/safety/report",
            headers={"Authorization": f"Bearer {rep_tok}"},
            json={
                "user_id": target_id,
                "reason": "spam",
                "source_type": "ride",
                "trip_id": trips_for_rate[daily_limit],
            },
        )
        assert over_limit.status_code == 429

        # Filters work on /api/admin/reports
        today_str = date.today().isoformat()
        filtered = client.get(
            f"/api/admin/reports?status=new&reason=spam&date_from={today_str}&date_to={today_str}&q=Manual+Ban+Target",
            headers={"Authorization": f"Bearer {adm_tok}"},
        )
        assert filtered.status_code == 200
        assert len(filtered.json()["groups"]) == 1

        # Admin marks a report reviewed with a note
        rev = client.post(
            f"/api/admin/reports/{created_rep_id}/review",
            headers={"Authorization": f"Bearer {adm_tok}"},
            json={"note": "Checked spam listings"},
        )
        assert rev.status_code == 200

        # Admin sends manual warning -> user sees it and seen_at is recorded
        warn = client.post(
            f"/api/admin/users/{target_id}/warn",
            headers={"Authorization": f"Bearer {adm_tok}"},
            json={"note": "Please stop posting duplicate rides", "reason": "spam"},
        )
        assert warn.status_code == 200
        w_list = client.get("/api/safety/warnings/active", headers={"Authorization": f"Bearer {target_tok}"})
        assert w_list.status_code == 200
        assert any("duplicate rides" in w["message"] for w in w_list.json())

        # Admin manually bans target before threshold -> immediate lockout + audit log
        ban = client.post(
            f"/api/admin/users/{target_id}/ban",
            headers={"Authorization": f"Bearer {adm_tok}"},
            json={"reason_category": "spam", "note": "Repeated spam violations"},
        )
        assert ban.status_code == 200
        assert client.get("/api/me", headers={"Authorization": f"Bearer {target_tok}"}).status_code == 401
        assert rep_id > 0
