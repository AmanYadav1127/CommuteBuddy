"""Automated tests for CommuteBuddy audit fixes and validations."""
from datetime import datetime, timedelta
from zoneinfo import ZoneInfo

import pytest
from fastapi.testclient import TestClient

from database import SessionLocal
from hyperverge_service import normalize_dl_number
from main import app
from models import CarpoolRequest, College, Trip, User
from security import hash_password

client = TestClient(app)


def _ensure_test_user(email: str, name: str, home_area: str = "Yelahanka", phone_visible: bool = False) -> User:
    db = SessionLocal()
    try:
        user = db.query(User).filter(User.email == email).first()
        mvit = db.query(College).filter(College.short_name == "MVIT").first()
        assert mvit is not None
        if user is None:
            user = User(
                name=name,
                email=email,
                password_hash=hash_password("AuditPass!2026"),
                college_id=mvit.id,
                college=mvit.name,
                home_area=home_area,
                usual_departure="08:15",
                phone="9888877777",
                phone_visible=phone_visible,
                verified=True,
                verification_status="verified_college",
                has_vehicle=True,
                dl_verified=True,
                dl_verification_status="verified",
                dl_expiry_date="2035-01-01",
                role="user",
                is_demo=False,
            )
            db.add(user)
        else:
            user.phone_visible = phone_visible
            user.has_vehicle = True
            user.dl_verified = True
            user.dl_verification_status = "verified"
            user.dl_expiry_date = "2035-01-01"
            user.verified = True
        db.commit()
        db.refresh(user)
        return user
    finally:
        db.close()


def _login(email: str) -> str:
    res = client.post("/api/auth/login", json={"email": email, "password": "AuditPass!2026"})
    assert res.status_code == 200, res.text
    return res.json()["access_token"]


def test_dl_strict_validation_rejects_spaces_and_special_chars():
    assert normalize_dl_number("KA0120200012345") == "KA0120200012345"
    with pytest.raises(ValueError):
        normalize_dl_number("KA01 20200012345")
    with pytest.raises(ValueError):
        normalize_dl_number("KA01-20200012345")
    with pytest.raises(ValueError):
        normalize_dl_number("KA012020001234")  # too short
    with pytest.raises(ValueError):
        normalize_dl_number("120120200012345")  # missing state letters


def test_origin_destination_cannot_be_same():
    _ensure_test_user("1mv24cs701@sirmvit.edu.in", "Audit Rider One")
    token = _login("1mv24cs701@sirmvit.edu.in")
    headers = {"Authorization": f"Bearer {token}"}

    r_route = client.post(
        "/api/route/compare",
        json={"home_area": "Yelahanka", "destination_area": "Yelahanka", "departure_time": "09:00"},
    )
    assert r_route.status_code == 400

    r_best = client.post(
        "/api/ml/best-time",
        json={"origin_area": "Hebbal", "destination_area": "Hebbal"},
    )
    assert r_best.status_code == 400

    tomorrow = (datetime.now(ZoneInfo("Asia/Kolkata")) + timedelta(days=1)).date().isoformat()
    r_trip = client.post(
        "/api/trips",
        headers=headers,
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "Yelahanka",
            "departure_time": "09:00",
            "repeat_mode": "single",
            "ride_date": tomorrow,
            "role": "driver",
            "vehicle_type": "car",
            "seats_available": 3,
            "fuel_cost": 120,
        },
    )
    assert r_trip.status_code == 400
    db = SessionLocal()
    try:
        db.query(User).filter(User.email == "1mv24cs701@sirmvit.edu.in").delete()
        db.commit()
    finally:
        db.close()


def test_vehicle_seat_limits_and_past_time_enforced():
    _ensure_test_user("1mv24cs701@sirmvit.edu.in", "Audit Rider One")
    token = _login("1mv24cs701@sirmvit.edu.in")
    headers = {"Authorization": f"Bearer {token}"}

    now_ist = datetime.now(ZoneInfo("Asia/Kolkata"))
    today = now_ist.date().isoformat()
    tomorrow = (now_ist + timedelta(days=1)).date().isoformat()

    # Auto > 3 seats rejected
    r_auto = client.post(
        "/api/trips",
        headers=headers,
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "09:00",
            "repeat_mode": "single",
            "ride_date": tomorrow,
            "role": "driver",
            "vehicle_type": "auto",
            "seats_available": 4,
            "fuel_cost": 90,
        },
    )
    assert r_auto.status_code == 400

    # Cab > 4 seats rejected
    r_cab = client.post(
        "/api/trips",
        headers=headers,
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "09:00",
            "repeat_mode": "single",
            "ride_date": tomorrow,
            "role": "driver",
            "vehicle_type": "cab",
            "seats_available": 5,
            "fuel_cost": 150,
        },
    )
    assert r_cab.status_code == 400

    # Past time for today rejected (unless current IST time is 00:00)
    if now_ist.hour > 0 or now_ist.minute > 1:
        past_hhmm = (now_ist - timedelta(minutes=2)).strftime("%H:%M")
        r_past = client.post(
            "/api/trips",
            headers=headers,
            json={
                "pickup_area": "Yelahanka",
                "drop_area": "MVIT",
                "departure_time": past_hhmm,
                "repeat_mode": "single",
                "ride_date": today,
                "role": "driver",
                "vehicle_type": "car",
                "seats_available": 3,
                "fuel_cost": 120,
            },
        )
        assert r_past.status_code == 400


def test_patch_trip_price_and_phone_privacy_consent():
    driver = _ensure_test_user("1mv24cs701@sirmvit.edu.in", "Audit Driver", phone_visible=False)
    rider = _ensure_test_user("1mv24cs702@sirmvit.edu.in", "Audit Rider", phone_visible=False)

    driver_token = _login("1mv24cs701@sirmvit.edu.in")
    rider_token = _login("1mv24cs702@sirmvit.edu.in")

    tomorrow = (datetime.now(ZoneInfo("Asia/Kolkata")) + timedelta(days=1)).date().isoformat()
    create_res = client.post(
        "/api/trips",
        headers={"Authorization": f"Bearer {driver_token}"},
        json={
            "pickup_area": "Yelahanka",
            "drop_area": "MVIT",
            "departure_time": "08:30",
            "repeat_mode": "single",
            "ride_date": tomorrow,
            "role": "driver",
            "vehicle_type": "auto",
            "seats_available": 3,
            "fuel_cost": 120,
        },
    )
    assert create_res.status_code == 201, create_res.text
    trip_id = create_res.json()["id"]

    # Unauthorized user cannot patch another user's trip
    unauth_patch = client.patch(
        f"/api/trips/{trip_id}",
        headers={"Authorization": f"Bearer {rider_token}"},
        json={"fuel_cost": 200},
    )
    assert unauth_patch.status_code == 403

    # Owner updates price to 180
    ok_patch = client.patch(
        f"/api/trips/{trip_id}",
        headers={"Authorization": f"Bearer {driver_token}"},
        json={"fuel_cost": 180},
    )
    assert ok_patch.status_code == 200, ok_patch.text
    assert ok_patch.json()["fuel_cost"] == 180.0

    # Phone number stays hidden even after request is accepted when phone_visible=False
    req_res = client.post(
        "/api/requests",
        headers={"Authorization": f"Bearer {rider_token}"},
        json={
            "to_user_id": driver.id,
            "trip_id": trip_id,
            "pickup_area": "Yelahanka",
            "ride_date": tomorrow,
            "message": "Audit join",
        },
    )
    assert req_res.status_code == 201, req_res.text
    req_id = req_res.json()["id"]

    acc_res = client.post(
        f"/api/requests/{req_id}/respond",
        headers={"Authorization": f"Bearer {driver_token}"},
        json={"status": "accepted"},
    )
    assert acc_res.status_code == 200, acc_res.text
    assert acc_res.json()["status"] == "accepted"
    assert acc_res.json()["partner_phone"] is None

    # Cleanup created test records and test users
    db = SessionLocal()
    try:
        db.query(CarpoolRequest).filter(CarpoolRequest.id == req_id).delete()
        db.query(Trip).filter(Trip.id == trip_id).delete()
        db.query(User).filter(
            User.email.in_(["1mv24cs701@sirmvit.edu.in", "1mv24cs702@sirmvit.edu.in"])
        ).delete(synchronize_session=False)
        db.commit()
    finally:
        db.close()


def test_retrain_requires_admin_and_ensure_bounds_enforced():
    _ensure_test_user("1mv24cs703@sirmvit.edu.in", "Audit Security User")
    token = _login("1mv24cs703@sirmvit.edu.in")
    headers = {"Authorization": f"Bearer {token}"}

    # Normal student must receive 403 on ML retrain
    retrain_res = client.post("/api/ml/retrain", headers=headers)
    assert retrain_res.status_code == 403

    # Out-of-Bengaluru coordinates rejected
    bad_area = client.post(
        "/api/areas/ensure",
        json={"name": "Fake Global Place", "lat": 40.7128, "lng": -74.0060},
    )
    assert bad_area.status_code == 422

    bad_col = client.post(
        "/api/colleges/ensure",
        json={"name": "Fake Global College", "lat": 51.5074, "lng": -0.1278},
    )
    assert bad_col.status_code == 422

    db = SessionLocal()
    try:
        db.query(User).filter(User.email == "1mv24cs703@sirmvit.edu.in").delete()
        db.commit()
    finally:
        db.close()
