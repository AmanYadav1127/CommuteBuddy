"""
Security test suite using a completely isolated temporary SQLite database.
Verifies:
- Argon2id password hashing + PBKDF2 legacy rehash + password policy
- Generic login error, 15-min lockout after 5 failed logins, rate limiting
- Refresh token rotation & family revocation on reuse
- Immediate access token invalidation on /logout and /logout-all + Sessions CRUD
- Hashed single-use OTP expiry & 5-attempt cap (never returned in JSON)
- Role-based access (403 on admin routes for normal users) & object-level ownership
- Double-submit CSRF enforcement on cookie-authenticated mutations
- DEMO_MODE=false enforcement & security headers
"""

import os
import sys
import tempfile
from datetime import datetime, timedelta, timezone

import jwt
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config
from database import Base, get_db
from main import app
from models import Area, CarpoolRequest, College, OtpCode, Trip, User, UserSession
from security import hash_password, rate_limiter, sha256_hex, utcnow_naive


@pytest.fixture()
def sec_ctx():
    tmp = tempfile.NamedTemporaryFile(suffix=".db", delete=False)
    tmp.close()
    test_engine = create_engine(
        f"sqlite:///{tmp.name}",
        connect_args={"check_same_thread": False},
    )
    TestingSessionLocal = sessionmaker(
        bind=test_engine, autoflush=False, autocommit=False
    )
    Base.metadata.create_all(bind=test_engine)

    def override_get_db():
        db = TestingSessionLocal()
        try:
            yield db
        finally:
            db.close()

    app.dependency_overrides[get_db] = override_get_db
    rate_limiter.clear()

    # Seed isolated test fixtures
    db = TestingSessionLocal()
    try:
        mvit = College(
            name="Sir MVIT",
            short_name="MVIT",
            city="Bengaluru",
            area="Nellukunte",
            lat=13.151302,
            lng=77.609974,
            email_domains='["sirmvit.edu.in"]',
            usn_code="MV",
            is_active=True,
            source="test",
        )
        db.add(mvit)
        db.flush()

        yelahanka = Area(
            name="Yelahanka",
            lat=13.1007,
            lng=77.5963,
            corridor="Airport Road",
            has_metro=False,
        )
        db.add(yelahanka)
        db.flush()

        # Legacy PBKDF2 user to verify automatic upgrade to Argon2id on login
        import hashlib

        salt = os.urandom(16)
        pbkdf2 = hashlib.pbkdf2_hmac("sha256", b"StrongPass!2026", salt, 200_000)
        legacy_hash = f"{salt.hex()}${pbkdf2.hex()}"

        alice = User(
            name="Alice Student",
            email="alice@sirmvit.edu.in",
            password_hash=legacy_hash,
            college_id=mvit.id,
            college=mvit.name,
            branch="CS",
            semester=5,
            home_area="Yelahanka",
            usual_departure="08:15",
            verified=True,
            verification_status="verified_college",
            is_admin=False,
            role="user",
            is_demo=False,
        )
        bob = User(
            name="Bob Student",
            email="bob@sirmvit.edu.in",
            password_hash=hash_password("BobStrongPass!2026"),
            college_id=mvit.id,
            college=mvit.name,
            branch="IS",
            semester=5,
            home_area="Yelahanka",
            usual_departure="08:20",
            verified=True,
            verification_status="verified_college",
            is_admin=False,
            role="user",
            is_demo=False,
        )
        demo_user = User(
            name="Demo Student",
            email="demo@sirmvit.edu.in",
            password_hash=hash_password("DemoStrongPass!2026"),
            college_id=mvit.id,
            college=mvit.name,
            branch="CS",
            semester=3,
            home_area="Yelahanka",
            usual_departure="08:15",
            verified=True,
            verification_status="verified_college",
            is_admin=False,
            role="user",
            is_demo=True,
        )
        admin = User(
            name="Platform Admin",
            email="admin@commutebuddy.in",
            password_hash=hash_password("AdminStrongPass!2026"),
            college_id=mvit.id,
            college=mvit.name,
            branch="ADMIN",
            semester=8,
            home_area="Yelahanka",
            usual_departure="08:15",
            verified=True,
            verification_status="verified_college",
            is_admin=True,
            role="admin",
            is_demo=False,
        )
        db.add_all([alice, bob, demo_user, admin])
        db.flush()

        bob_trip = Trip(
            user_id=bob.id,
            college_id=mvit.id,
            pickup_area="Yelahanka",
            pickup_lat=13.1007,
            pickup_lng=77.5963,
            drop_area="MVIT",
            drop_lat=13.151302,
            drop_lng=77.609974,
            departure_time="08:20",
            days_of_week="Mon,Tue,Wed,Thu,Fri",
            is_active=True,
        )
        req_to_bob = CarpoolRequest(
            college_id=mvit.id,
            from_user_id=alice.id,
            to_user_id=bob.id,
            status="pending",
            message="Ride together?",
        )
        db.add_all([bob_trip, req_to_bob])
        db.commit()
        ids = {
            "alice_id": alice.id,
            "bob_id": bob.id,
            "bob_trip_id": bob_trip.id,
            "req_to_bob_id": req_to_bob.id,
            "admin_id": admin.id,
        }
    finally:
        db.close()

    yield TestingSessionLocal, ids

    app.dependency_overrides.clear()
    rate_limiter.clear()
    test_engine.dispose()
    try:
        os.unlink(tmp.name)
    except OSError:
        pass


def _cookie_login(client: TestClient, email: str, password: str):
    res = client.post("/api/auth/login", json={"email": email, "password": password})
    return res


def test_login_cookies_and_argon2_rehash(sec_ctx):
    TestingSessionLocal, ids = sec_ctx
    c = TestClient(app)
    res = _cookie_login(c, "alice@sirmvit.edu.in", "StrongPass!2026")
    assert res.status_code == 200
    body = res.json()
    assert "password_hash" not in body["user"]
    assert "cb_access" in res.cookies
    assert "cb_refresh" in res.cookies
    assert "cb_csrf" in res.cookies

    set_cookies_hdr = "\n".join(res.headers.get_list("set-cookie"))
    assert "HttpOnly" in set_cookies_hdr
    assert "SameSite=lax" in set_cookies_hdr or "samesite=lax" in set_cookies_hdr.lower()

    db = TestingSessionLocal()
    try:
        alice = db.get(User, ids["alice_id"])
        assert alice.password_hash.startswith("$argon2")
    finally:
        db.close()


def test_wrong_password_generic_message_and_lockout(sec_ctx):
    c = TestClient(app)
    bad_user = _cookie_login(c, "unknown@sirmvit.edu.in", "WrongPassword123")
    assert bad_user.status_code == 401
    assert bad_user.json()["detail"] == "Invalid email or password"

    for i in range(4):
        r = _cookie_login(c, "bob@sirmvit.edu.in", f"WrongPass!{i}")
        assert r.status_code == 401
        assert r.json()["detail"] == "Invalid email or password"

    # 5th failed attempt locks for 15 minutes
    locked = _cookie_login(c, "bob@sirmvit.edu.in", "WrongPass!5")
    assert locked.status_code == 423
    assert "15 minute" in locked.json()["detail"]

    # Even the right password is blocked while locked
    still_locked = _cookie_login(c, "bob@sirmvit.edu.in", "BobStrongPass!2026")
    assert still_locked.status_code == 423


def test_rate_limiting(sec_ctx):
    c = TestClient(app)
    for _ in range(5):
        r = c.post("/api/auth/forgot-password", json={"email": "alice@sirmvit.edu.in"})
        assert r.status_code == 200
    r_limited = c.post("/api/auth/forgot-password", json={"email": "alice@sirmvit.edu.in"})
    assert r_limited.status_code == 429


def test_refresh_rotation_and_reuse_revokes_family(sec_ctx):
    c = TestClient(app)
    res = _cookie_login(c, "bob@sirmvit.edu.in", "BobStrongPass!2026")
    assert res.status_code == 200
    old_refresh = c.cookies.get("cb_refresh")
    csrf1 = c.cookies.get("cb_csrf")
    assert old_refresh and csrf1

    # Rotate once -> new refresh token s2
    rot = c.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf1})
    assert rot.status_code == 200
    new_refresh = c.cookies.get("cb_refresh")
    csrf2 = c.cookies.get("cb_csrf")
    assert new_refresh and new_refresh != old_refresh

    # Replay stolen/old refresh token -> 401 and family revoked!
    c_attacker = TestClient(app)
    c_attacker.cookies.set("cb_refresh", old_refresh)
    c_attacker.cookies.set("cb_csrf", csrf1)
    replay = c_attacker.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf1})
    assert replay.status_code == 401
    assert "reuse" in replay.json()["detail"].lower()

    # Now even legitimate s2 refresh token is revoked!
    after_reuse = c.post("/api/auth/refresh", headers={"X-CSRF-Token": csrf2})
    assert after_reuse.status_code == 401


def test_logout_invalidates_access_token_immediately_and_logout_all(sec_ctx):
    c1 = TestClient(app)
    r1 = _cookie_login(c1, "alice@sirmvit.edu.in", "StrongPass!2026")
    assert r1.status_code == 200
    token1 = r1.json()["access_token"]
    csrf1 = c1.cookies.get("cb_csrf")

    c2 = TestClient(app)
    r2 = _cookie_login(c2, "alice@sirmvit.edu.in", "StrongPass!2026")
    assert r2.status_code == 200
    csrf2 = c2.cookies.get("cb_csrf")

    # 2 sessions listed
    sess_res = c1.get("/api/auth/sessions")
    assert sess_res.status_code == 200
    assert len(sess_res.json()) == 2

    # Logout c1 -> previously issued access token stops working immediately!
    out1 = c1.post("/api/auth/logout", headers={"X-CSRF-Token": csrf1})
    assert out1.status_code == 200
    probe = c1.get("/api/me", headers={"Authorization": f"Bearer {token1}"})
    assert probe.status_code == 401

    # c2 still works, then logout-all kills c2 too
    assert c2.get("/api/me").status_code == 200
    out_all = c2.post("/api/auth/logout-all", headers={"X-CSRF-Token": csrf2})
    assert out_all.status_code == 200
    assert c2.get("/api/me").status_code == 401


def test_expired_access_token_rejected(sec_ctx):
    c = TestClient(app)
    expired = jwt.encode(
        {
            "sub": "1",
            "role": "user",
            "iat": datetime.now(timezone.utc) - timedelta(hours=2),
            "exp": datetime.now(timezone.utc) - timedelta(hours=1),
        },
        config.JWT_SECRET,
        algorithm=config.ALGORITHM,
    )
    res = c.get("/api/me", headers={"Authorization": f"Bearer {expired}"})
    assert res.status_code == 401


def test_password_policy_and_change_password(sec_ctx):
    c = TestClient(app)
    _cookie_login(c, "bob@sirmvit.edu.in", "BobStrongPass!2026")
    csrf = c.cookies.get("cb_csrf")

    for bad_pw in ["short123", "bob@sirmvit.edu.in", "password1234"]:
        r = c.post(
            "/api/auth/change-password",
            headers={"X-CSRF-Token": csrf},
            json={"current_password": "BobStrongPass!2026", "new_password": bad_pw},
        )
        assert r.status_code == 400

    ok = c.post(
        "/api/auth/change-password",
        headers={"X-CSRF-Token": csrf},
        json={
            "current_password": "BobStrongPass!2026",
            "new_password": "EvenStrongerPass!99",
        },
    )
    assert ok.status_code == 200

    c_new = TestClient(app)
    assert _cookie_login(c_new, "bob@sirmvit.edu.in", "EvenStrongerPass!99").status_code == 200


def test_otp_hashed_single_use_expiry_and_attempts(sec_ctx):
    TestingSessionLocal, _ = sec_ctx
    c = TestClient(app)

    otp_res = c.post("/api/auth/request-otp", json={"email": "newstudent@sirmvit.edu.in"})
    assert otp_res.status_code == 200
    assert otp_res.json()["dev_otp"] is None

    db = TestingSessionLocal()
    try:
        row = (
            db.query(OtpCode)
            .filter(OtpCode.email == "newstudent@sirmvit.edu.in")
            .order_by(OtpCode.id.desc())
            .first()
        )
        assert row is not None
        assert row.code == ""
        assert row.code_hash and len(row.code_hash) == 64

        # Insert known OTP to verify single-use + expiry + attempt exhaustion
        row.used = True
        fresh = OtpCode(
            email="newstudent@sirmvit.edu.in",
            code="",
            code_hash=sha256_hex("654321"),
            purpose="signup",
            attempts=0,
            expires_at=utcnow_naive() + timedelta(minutes=10),
            used=False,
        )
        db.add(fresh)
        db.commit()
    finally:
        db.close()

    # 5 wrong attempts invalidate the OTP
    for _ in range(5):
        bad = c.post(
            "/api/auth/signup",
            json={
                "name": "New Student",
                "email": "newstudent@sirmvit.edu.in",
                "password": "ValidPassword!2026",
                "otp_code": "000000",
                "home_area": "Yelahanka",
            },
        )
        assert bad.status_code == 400

    # Correct OTP now rejected because 5 attempts already used up the OTP!
    exhausted = c.post(
        "/api/auth/signup",
        json={
            "name": "New Student",
            "email": "newstudent@sirmvit.edu.in",
            "password": "ValidPassword!2026",
            "otp_code": "654321",
            "home_area": "Yelahanka",
        },
    )
    assert exhausted.status_code == 400

    # Expired OTP rejected
    db = TestingSessionLocal()
    try:
        db.add(
            OtpCode(
                email="newstudent@sirmvit.edu.in",
                code="",
                code_hash=sha256_hex("777888"),
                purpose="signup",
                attempts=0,
                expires_at=utcnow_naive() - timedelta(minutes=1),
                used=False,
            )
        )
        db.commit()
    finally:
        db.close()

    expired = c.post(
        "/api/auth/signup",
        json={
            "name": "New Student",
            "email": "newstudent@sirmvit.edu.in",
            "password": "ValidPassword!2026",
            "otp_code": "777888",
            "home_area": "Yelahanka",
        },
    )
    assert expired.status_code == 400


def test_admin_403_for_user_and_200_for_admin_audit_logs(sec_ctx):
    c_user = TestClient(app)
    _cookie_login(c_user, "alice@sirmvit.edu.in", "StrongPass!2026")
    assert c_user.get("/api/admin/colleges").status_code == 403
    assert c_user.get("/api/admin/audit-logs").status_code == 403

    c_admin = TestClient(app)
    assert _cookie_login(c_admin, "admin@commutebuddy.in", "AdminStrongPass!2026").status_code == 200
    assert c_admin.get("/api/admin/colleges").status_code == 200
    logs = c_admin.get("/api/admin/audit-logs")
    assert logs.status_code == 200
    assert any(row["action"] == "login" for row in logs.json())


def test_object_level_ownership_and_csrf_required(sec_ctx):
    _, ids = sec_ctx
    c_alice = TestClient(app)
    _cookie_login(c_alice, "alice@sirmvit.edu.in", "StrongPass!2026")
    csrf = c_alice.cookies.get("cb_csrf")

    # Alice cannot delete Bob's trip or respond to a request addressed to Bob
    assert c_alice.delete(
        f"/api/trips/{ids['bob_trip_id']}",
        headers={"X-CSRF-Token": csrf},
    ).status_code == 404
    assert c_alice.post(
        f"/api/requests/{ids['req_to_bob_id']}/respond",
        headers={"X-CSRF-Token": csrf},
        json={"status": "accepted"},
    ).status_code == 403

    # Mutating cookie request WITHOUT CSRF token -> 403
    no_csrf = c_alice.post(
        "/api/trips",
        json={"pickup_area": "Yelahanka", "departure_time": "08:30"},
    )
    assert no_csrf.status_code == 403
    assert "csrf" in no_csrf.json()["detail"].lower()

    # With matching X-CSRF-Token -> 201
    with_csrf = c_alice.post(
        "/api/trips",
        headers={"X-CSRF-Token": csrf},
        json={"pickup_area": "Yelahanka", "departure_time": "08:30", "repeat_mode": "daily"},
    )
    assert with_csrf.status_code == 201


def test_demo_mode_flag_and_security_headers(sec_ctx):
    c = TestClient(app)
    orig = config.DEMO_MODE
    try:
        config.DEMO_MODE = False
        blocked = _cookie_login(c, "demo@sirmvit.edu.in", "DemoStrongPass!2026")
        assert blocked.status_code == 403
    finally:
        config.DEMO_MODE = orig

    health = c.get("/api/health")
    assert health.status_code == 200
    assert health.headers.get("x-content-type-options") == "nosniff"
    assert health.headers.get("x-frame-options") == "DENY"
    assert "frame-ancestors 'none'" in (health.headers.get("content-security-policy") or "")
