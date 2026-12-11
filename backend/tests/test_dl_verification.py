"""
Automated tests for HyperVerge Driving Licence verification and driver permissions.

Covers all 10 required scenarios using an isolated SQLite DB and mocked HyperVerge API responses.
"""

from datetime import date, timedelta
import os
import sys
import tempfile
from unittest.mock import MagicMock

import httpx
import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine
from sqlalchemy.orm import sessionmaker

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import config
import hyperverge_service
from database import Base, get_db
from main import app
from models import Area, College, DriverVerification, OtpCode, Trip, User
from security import hash_password, rate_limiter, sha256_hex, utcnow_naive


@pytest.fixture()
def dl_ctx(monkeypatch):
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
    monkeypatch.setattr(config, "HYPERVERGE_APP_ID", "test-app-id")
    monkeypatch.setattr(config, "HYPERVERGE_APP_KEY", "test-app-key")

    db = TestingSessionLocal()
    college = College(
        name="BMS College of Engineering (BMSCE)",
        short_name="BMSCE",
        city="Bengaluru",
        area="Basavanagudi",
        lat=12.9410,
        lng=77.5655,
        email_domains='["bmsce.ac.in"]',
        is_active=True,
    )
    area1 = Area(name="Indiranagar", lat=12.9784, lng=77.6408)
    area2 = Area(name="Koramangala", lat=12.9352, lng=77.6245)
    db.add_all([college, area1, area2])
    db.commit()
    db.close()

    client = TestClient(app)
    yield client, TestingSessionLocal

    app.dependency_overrides.clear()
    test_engine.dispose()
    if os.path.exists(tmp.name):
        os.unlink(tmp.name)


def _seed_otp(SessionLocal, email: str, code: str = "123456"):
    db = SessionLocal()
    db.add(
        OtpCode(
            email=email.lower(),
            code="",
            code_hash=sha256_hex(code),
            purpose="signup",
            expires_at=utcnow_naive() + timedelta(minutes=10),
            used=False,
        )
    )
    db.commit()
    db.close()


def _mock_hv_response(status_code: int, payload: dict, request_id: str = "req-hv-1"):
    resp = MagicMock()
    resp.status_code = status_code
    resp.json.return_value = payload
    resp.headers = {"x-request-id": request_id}
    return resp


def _patch_hyperverge_post(monkeypatch, handler):
    class FakeClient:
        def __init__(self, *args, **kwargs):
            pass

        def __enter__(self):
            return self

        def __exit__(self, exc_type, exc, tb):
            return False

        def post(self, *args, **kwargs):
            return handler(*args, **kwargs)

    monkeypatch.setattr(hyperverge_service.httpx, "Client", FakeClient)


def _future_hv_date(days: int = 365) -> str:
    return (date.today() + timedelta(days=days)).strftime("%d-%m-%Y")


def _past_hv_date(days: int = 30) -> str:
    return (date.today() - timedelta(days=days)).strftime("%d-%m-%Y")


def test_1_passenger_registration_without_vehicle(dl_ctx):
    client, SessionLocal = dl_ctx
    email = "1bm24cs010@bmsce.ac.in"
    _seed_otp(SessionLocal, email)

    res = client.post(
        "/api/auth/signup",
        json={
            "name": "Passenger Student",
            "email": email,
            "password": "StrongPassword#2026",
            "otp_code": "123456",
            "home_area": "Indiranagar",
            "usual_departure": "08:15",
            "has_vehicle": False,
        },
    )
    assert res.status_code == 201, res.text
    data = res.json()
    assert data["user"]["has_vehicle"] is False
    assert data["user"]["dl_verified"] is False
    assert data["user"]["dl_verification_status"] == "none"
    assert data["user"]["can_publish_rides"] is False


def test_2_and_6_driver_registration_with_valid_dl_and_publish_ride(dl_ctx, monkeypatch):
    client, SessionLocal = dl_ctx
    valid_expiry = _future_hv_date(730)

    def fake_post(*args, **kwargs):
        return _mock_hv_response(
            200,
            {
                "status": "success",
                "statusCode": "200",
                "result": {
                    "details": {
                        "dlNumber": "KA0120200012345",
                        "dob": "15-08-2003",
                        "validity": {"nonTransport": valid_expiry},
                    }
                },
            },
            request_id="hv-valid-001",
        )

    _patch_hyperverge_post(monkeypatch, fake_post)

    verify_res = client.post(
        "/api/dl/verify",
        json={"dl_number": "KA0120200012345", "dob": "2003-08-15", "consent": True},
    )
    assert verify_res.status_code == 200, verify_res.text
    vdata = verify_res.json()
    assert vdata["verified"] is True
    assert vdata["status"] == "verified"
    assert vdata["verification_token"]
    assert vdata["dl_masked"] == "KA01•••••••2345"

    email = "1bm24cs011@bmsce.ac.in"
    _seed_otp(SessionLocal, email)
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "name": "Driver Student",
            "email": email,
            "password": "StrongPassword#2026",
            "otp_code": "123456",
            "home_area": "Indiranagar",
            "usual_departure": "08:15",
            "has_vehicle": True,
            "dl_verification_token": vdata["verification_token"],
        },
    )
    assert signup_res.status_code == 201, signup_res.text
    sdata = signup_res.json()
    assert sdata["user"]["has_vehicle"] is True
    assert sdata["user"]["dl_verified"] is True
    assert sdata["user"]["can_publish_rides"] is True

    # Verified driver can publish a ride
    trip_res = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {sdata['access_token']}"},
        json={
            "pickup_area": "Indiranagar",
            "departure_time": "08:15",
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 3,
            "ride_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert trip_res.status_code == 201, trip_res.text
    assert trip_res.json()["role"] == "driver"


def test_3_invalid_dl_and_http200_without_details(dl_ctx, monkeypatch):
    client, _ = dl_ctx

    # Case A: HyperVerge returns 404 / failure
    _patch_hyperverge_post(
        monkeypatch,
        lambda *a, **kw: _mock_hv_response(
            404,
            {"status": "failure", "statusCode": "404", "error": {"message": "DL not found"}},
        ),
    )
    res_a = client.post(
        "/api/dl/verify",
        json={"dl_number": "KA0100000000000", "dob": "2003-08-15", "consent": True},
    )
    assert res_a.status_code == 200
    assert res_a.json()["verified"] is False
    assert res_a.json()["status"] == "invalid"
    assert res_a.json()["verification_token"] is None

    # Case B: HTTP 200 without genuine success/details must NOT verify
    _patch_hyperverge_post(
        monkeypatch,
        lambda *a, **kw: _mock_hv_response(200, {"status": "success", "result": {}}),
    )
    res_b = client.post(
        "/api/dl/verify",
        json={"dl_number": "KA0100000000001", "dob": "2003-08-15", "consent": True},
    )
    assert res_b.status_code == 200
    assert res_b.json()["verified"] is False
    assert res_b.json()["status"] == "invalid"


def test_4_expired_dl_blocked_until_reverified(dl_ctx, monkeypatch):
    client, SessionLocal = dl_ctx
    expired_str = _past_hv_date(15)

    _patch_hyperverge_post(
        monkeypatch,
        lambda *a, **kw: _mock_hv_response(
            200,
            {
                "status": "success",
                "statusCode": "200",
                "result": {
                    "details": {
                        "dlNumber": "KA0120100099999",
                        "dob": "15-08-1999",
                        "validity": {"nonTransport": expired_str},
                    }
                },
            },
        ),
    )
    res = client.post(
        "/api/dl/verify",
        json={"dl_number": "KA0120100099999", "dob": "1999-08-15", "consent": True},
    )
    assert res.status_code == 200
    assert res.json()["verified"] is False
    assert res.json()["status"] == "expired"
    assert res.json()["verification_token"] is None

    # Create user whose persisted DL has expired
    db = SessionLocal()
    user = User(
        name="Expired Driver",
        email="1bm24cs012@bmsce.ac.in",
        password_hash=hash_password("StrongPassword#2026"),
        college_id=1,
        college="BMS College of Engineering (BMSCE)",
        home_area="Indiranagar",
        usual_departure="08:15",
        verified=True,
        verification_status="verified_college",
        has_vehicle=True,
        dl_verified=True,
        dl_verification_status="verified",
        dl_expiry_date=(date.today() - timedelta(days=1)).isoformat(),
    )
    db.add(user)
    db.commit()
    db.close()

    login_res = client.post(
        "/api/auth/login",
        json={"email": "1bm24cs012@bmsce.ac.in", "password": "StrongPassword#2026"},
    )
    assert login_res.status_code == 200
    token = login_res.json()["access_token"]
    assert login_res.json()["user"]["can_publish_rides"] is False
    assert login_res.json()["user"]["dl_verification_status"] == "expired"

    # Cannot publish ride
    pub_res = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {token}"},
        json={
            "pickup_area": "Indiranagar",
            "departure_time": "08:15",
            "role": "driver",
            "ride_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert pub_res.status_code == 403


def test_5_hyperverge_unavailable_never_fakes_success(dl_ctx, monkeypatch):
    client, _ = dl_ctx

    # Case A: Missing credentials
    monkeypatch.setattr(config, "HYPERVERGE_APP_ID", "")
    monkeypatch.setattr(config, "HYPERVERGE_APP_KEY", "")
    res_missing = client.post(
        "/api/dl/verify",
        json={"dl_number": "KA0120200012345", "dob": "2003-08-15", "consent": True},
    )
    assert res_missing.status_code == 200
    assert res_missing.json()["verified"] is False
    assert res_missing.json()["status"] == "unavailable"
    assert res_missing.json()["code"] == "CREDENTIALS_NOT_CONFIGURED"

    # Case B: Network failure
    monkeypatch.setattr(config, "HYPERVERGE_APP_ID", "test-app-id")
    monkeypatch.setattr(config, "HYPERVERGE_APP_KEY", "test-app-key")

    def raise_net(*args, **kwargs):
        raise httpx.ConnectError("connection failed")

    _patch_hyperverge_post(monkeypatch, raise_net)
    res_net = client.post(
        "/api/dl/verify",
        json={"dl_number": "KA0120200012345", "dob": "2003-08-15", "consent": True},
    )
    assert res_net.status_code == 200
    assert res_net.json()["verified"] is False
    assert res_net.json()["status"] == "unavailable"


def test_7_and_8_unverified_cannot_publish_but_can_join_rides(dl_ctx):
    client, SessionLocal = dl_ctx

    # Create verified driver with an active published ride, and an unverified passenger
    db = SessionLocal()
    driver = User(
        name="Verified Driver",
        email="1bm24cs020@bmsce.ac.in",
        password_hash=hash_password("StrongPassword#2026"),
        college_id=1,
        college="BMS College of Engineering (BMSCE)",
        home_area="Indiranagar",
        usual_departure="08:15",
        verified=True,
        verification_status="verified_college",
        has_vehicle=True,
        dl_verified=True,
        dl_verification_status="verified",
        dl_expiry_date=(date.today() + timedelta(days=365)).isoformat(),
    )
    passenger = User(
        name="Unverified Passenger",
        email="1bm24cs021@bmsce.ac.in",
        password_hash=hash_password("StrongPassword#2026"),
        college_id=1,
        college="BMS College of Engineering (BMSCE)",
        home_area="Koramangala",
        usual_departure="08:15",
        verified=True,
        verification_status="verified_college",
        has_vehicle=False,
        dl_verified=False,
        dl_verification_status="none",
    )
    db.add_all([driver, passenger])
    db.flush()

    ride = Trip(
        user_id=driver.id,
        college_id=1,
        pickup_area="Indiranagar",
        pickup_lat=12.9784,
        pickup_lng=77.6408,
        drop_area="BMSCE",
        drop_lat=12.9410,
        drop_lng=77.5655,
        departure_time="08:15",
        days_of_week="Mon,Tue,Wed,Thu,Fri",
        ride_date=(date.today() + timedelta(days=1)).isoformat(),
        role="driver",
        vehicle_type="car",
        seats_available=3,
        is_active=True,
    )
    db.add(ride)
    db.commit()
    driver_id = driver.id
    ride_id = ride.id
    db.close()

    p_login = client.post(
        "/api/auth/login",
        json={"email": "1bm24cs021@bmsce.ac.in", "password": "StrongPassword#2026"},
    ).json()
    p_token = p_login["access_token"]

    # 7. Unverified student attempting to publish a driver ride gets 403
    pub_res = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {p_token}"},
        json={
            "pickup_area": "Koramangala",
            "departure_time": "08:15",
            "role": "driver",
            "ride_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert pub_res.status_code == 403

    # 8. Unverified student CAN browse published rides and join/request a ride
    browse_res = client.get(
        "/api/trips/published",
        headers={"Authorization": f"Bearer {p_token}"},
    )
    assert browse_res.status_code == 200
    assert browse_res.json()["total_rides"] >= 1

    join_res = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {p_token}"},
        json={
            "to_user_id": driver_id,
            "trip_id": ride_id,
            "ride_date": (date.today() + timedelta(days=1)).isoformat(),
            "message": "Can I join your ride?",
        },
    )
    assert join_res.status_code == 201, join_res.text


def test_9_and_10_unauthorized_tampering_and_existing_login(dl_ctx):
    client, SessionLocal = dl_ctx

    # Cannot forge dl_verification_token on signup
    email = "1bm24cs030@bmsce.ac.in"
    _seed_otp(SessionLocal, email)
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "name": "Tamper Attempt",
            "email": email,
            "password": "StrongPassword#2026",
            "otp_code": "123456",
            "home_area": "Indiranagar",
            "usual_departure": "08:15",
            "has_vehicle": True,
            "dl_verification_token": "forged.jwt.token",
        },
    )
    assert signup_res.status_code == 201
    sdata = signup_res.json()
    assert sdata["user"]["dl_verified"] is False
    assert sdata["user"]["can_publish_rides"] is False

    # Cannot manually flip dl_verified via PUT /api/me
    patch_res = client.put(
        "/api/me",
        headers={"Authorization": f"Bearer {sdata['access_token']}"},
        json={"name": "Tamper Updated", "dl_verified": True, "can_publish_rides": True},
    )
    assert patch_res.status_code == 200
    assert patch_res.json()["dl_verified"] is False
    assert patch_res.json()["can_publish_rides"] is False

    # Existing login still works
    login_res = client.post(
        "/api/auth/login",
        json={"email": email, "password": "StrongPassword#2026"},
    )
    assert login_res.status_code == 200
    assert login_res.json()["user"]["email"] == email


def test_11_dl_image_upload_and_admin_approval_workflow(dl_ctx):
    client, SessionLocal = dl_ctx

    # Tiny valid 1x1 PNG bytes
    png_bytes = (
        b"\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR\x00\x00\x00\x01\x00\x00\x00\x01"
        b"\x08\x02\x00\x00\x00\x90wS\xde\x00\x00\x00\x0cIDATx\x9cc```\x00\x00"
        b"\x00\x04\x00\x01\xf6\x178U\x00\x00\x00\x00IEND\xaeB`\x82"
    )
    future_exp = (date.today() + timedelta(days=365)).isoformat()

    # Non-image file is rejected
    bad_res = client.post(
        "/api/dl/submit-review",
        data={
            "dl_number": "KA0120200055555",
            "dob": "2003-08-15",
            "expiry_date": future_exp,
            "consent": "true",
        },
        files={"dl_image": ("fake.png", b"not-an-image", "image/png")},
    )
    assert bad_res.status_code == 400

    # Valid DL image upload during signup
    sub_res = client.post(
        "/api/dl/submit-review",
        data={
            "dl_number": "KA0120200055555",
            "dob": "2003-08-15",
            "expiry_date": future_exp,
            "consent": "true",
        },
        files={"dl_image": ("dl.png", png_bytes, "image/png")},
    )
    assert sub_res.status_code == 200, sub_res.text
    s_json = sub_res.json()
    assert s_json["status"] == "pending_review"
    assert s_json["verified"] is False
    assert s_json["pending_review_token"]

    email = "1bm24cs050@bmsce.ac.in"
    _seed_otp(SessionLocal, email)
    signup_res = client.post(
        "/api/auth/signup",
        json={
            "name": "Image Review Driver",
            "email": email,
            "password": "StrongPassword#2026",
            "otp_code": "123456",
            "home_area": "Indiranagar",
            "usual_departure": "08:15",
            "has_vehicle": True,
            "dl_pending_review_token": s_json["pending_review_token"],
        },
    )
    assert signup_res.status_code == 201, signup_res.text
    user_token = signup_res.json()["access_token"]
    assert signup_res.json()["user"]["dl_verification_status"] == "pending_review"
    assert signup_res.json()["user"]["can_publish_rides"] is False

    # Cannot publish before admin approval
    pre_pub = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {user_token}"},
        json={
            "pickup_area": "Indiranagar",
            "departure_time": "08:15",
            "role": "driver",
            "ride_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert pre_pub.status_code == 403

    # Create admin user
    db = SessionLocal()
    admin = User(
        name="Admin User",
        email="admin@commutebuddy.in",
        password_hash=hash_password("AdminPass#2026"),
        college_id=1,
        college="BMS College of Engineering (BMSCE)",
        home_area="Indiranagar",
        usual_departure="08:00",
        verified=True,
        verification_status="verified_college",
        is_admin=True,
        role="admin",
    )
    db.add(admin)
    db.commit()
    db.close()

    admin_token = client.post(
        "/api/auth/admin-login",
        json={"email": "admin@commutebuddy.in", "password": "AdminPass#2026"},
    ).json()["access_token"]

    # Admin lists pending DLs and views image; normal student gets 403
    assert (
        client.get(
            "/api/admin/dl-verifications",
            headers={"Authorization": f"Bearer {user_token}"},
        ).status_code
        == 403
    )
    list_res = client.get(
        "/api/admin/dl-verifications",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert list_res.status_code == 200
    items = list_res.json()
    assert len(items) >= 1
    vid = items[0]["id"]

    img_res = client.get(
        f"/api/admin/dl-verifications/{vid}/image",
        headers={"Authorization": f"Bearer {admin_token}"},
    )
    assert img_res.status_code == 200
    assert img_res.content.startswith(b"\x89PNG")

    # Admin approves
    app_res = client.post(
        f"/api/admin/dl-verifications/{vid}/review",
        headers={"Authorization": f"Bearer {admin_token}"},
        json={"decision": "approve", "notes": "Verified against Parivahan"},
    )
    assert app_res.status_code == 200
    assert app_res.json()["verification_status"] == "verified"

    # Now student can publish a driver ride
    post_pub = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {user_token}"},
        json={
            "pickup_area": "Indiranagar",
            "departure_time": "08:15",
            "role": "driver",
            "ride_date": (date.today() + timedelta(days=1)).isoformat(),
        },
    )
    assert post_pub.status_code == 201, post_pub.text
