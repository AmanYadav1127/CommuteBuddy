"""Trip clustering + carpool matching (multi-college scoped, optional cross-college corridor)."""

from datetime import date as date_cls
import math
from typing import Dict, List, Optional, Tuple

import numpy as np
from sklearn.cluster import DBSCAN
from sqlalchemy.orm import Session

from config import CARPOOL_SEATS, MATCHING_CONFIG, MODE_PARAMS, RIDE_LIMITS
from distance import get_road_distance
from fare_utils import (
    cab_or_auto_total,
    calculate_group_fare_breakdown,
    count_accepted_riders_for_trip,
    ride_fare_breakdown_for_trip,
)
from models import Area, CarpoolRequest, Chat, College, Trip, User, UserBlock
from moderation import restricted_user_ids
from schedule_utils import (
    dates_overlap,
    next_occurrence_for_trip,
    parse_iso_date,
    trip_occurs_on,
)
from utils import (
    display_name,
    haversine_km,
    mask_phone,
    minutes_since_midnight,
)

EARTH_RADIUS_KM = 6371.0


def _area_lookup(db: Session) -> Dict[str, Area]:
    return {a.name: a for a in db.query(Area).all()}


def _user_college(user: User, db: Session) -> Optional[College]:
    if user.college_id is not None:
        c = db.get(College, user.college_id)
        if c is not None:
            return c
    if user.college:
        return db.query(College).filter(College.name == user.college).first()
    return db.query(College).order_by(College.id.asc()).first()


def _active_trip_for(
    user: User,
    areas: Dict[str, Area],
    db: Session,
    target_date: Optional[date_cls] = None,
) -> Optional[dict]:
    trips = (
        db.query(Trip)
        .filter(Trip.user_id == user.id, Trip.is_active == True)
        .order_by(Trip.id.desc())
        .all()
    )
    trip = None
    if target_date is not None:
        for cand in trips:
            if trip_occurs_on(cand, target_date):
                trip = cand
                break
        if trip is None and trips:
            # Candidate has active trips, none running on target_date -> do not match
            return None
    elif trips:
        trip = trips[0]

    if trip is not None:
        days = {d.strip() for d in (trip.days_of_week or "").split(",") if d.strip()}
        occ_date = (
            target_date.isoformat()
            if target_date is not None
            else next_occurrence_for_trip(trip)
        )
        return {
            "raw_trip": trip,
            "trip_id": trip.id,
            "pickup_area": trip.pickup_area,
            "pickup_lat": float(trip.pickup_lat),
            "pickup_lng": float(trip.pickup_lng),
            "drop_area": trip.drop_area,
            "drop_lat": float(trip.drop_lat),
            "drop_lng": float(trip.drop_lng),
            "departure_time": trip.departure_time,
            "days": days or {"Mon", "Tue", "Wed", "Thu", "Fri"},
            "ride_date": occ_date,
            "is_recurring": bool(getattr(trip, "is_recurring", False)),
            "start_date": getattr(trip, "start_date", None),
            "end_date": getattr(trip, "end_date", None),
            "role": getattr(trip, "role", None) or "rider",
            "vehicle_type": getattr(trip, "vehicle_type", None),
            "seats_available": int(getattr(trip, "seats_available", None) or 1),
            "fuel_cost": getattr(trip, "fuel_cost", None),
        }

    area = areas.get(user.home_area)
    col = _user_college(user, db)
    p_lat = float(area.lat) if area else (float(col.lat) if col else 12.9716)
    p_lng = float(area.lng) if area else (float(col.lng) if col else 77.5946)
    return {
        "raw_trip": None,
        "trip_id": None,
        "pickup_area": user.home_area,
        "pickup_lat": p_lat,
        "pickup_lng": p_lng,
        "drop_area": col.short_name if col else user.college,
        "drop_lat": float(col.lat) if col else p_lat,
        "drop_lng": float(col.lng) if col else p_lng,
        "departure_time": user.usual_departure,
        "days": {"Mon", "Tue", "Wed", "Thu", "Fri"},
        "ride_date": (target_date.isoformat() if target_date else date_cls.today().isoformat()),
        "is_recurring": False,
        "start_date": None,
        "end_date": None,
        "role": "rider",
        "vehicle_type": None,
        "seats_available": 1,
        "fuel_cost": None,
    }


def _same_direction(t1: dict, t2: dict) -> bool:
    v1_lat = t1["drop_lat"] - t1["pickup_lat"]
    v1_lng = t1["drop_lng"] - t1["pickup_lng"]
    v2_lat = t2["drop_lat"] - t2["pickup_lat"]
    v2_lng = t2["drop_lng"] - t2["pickup_lng"]

    mag1 = math.hypot(v1_lat, v1_lng)
    mag2 = math.hypot(v2_lat, v2_lng)
    if mag1 < 1e-4 or mag2 < 1e-4:
        return True
    cos_sim = (v1_lat * v2_lat + v1_lng * v2_lng) / (mag1 * mag2)
    return cos_sim >= 0.5


def cluster_trips(trips_by_user: List[Tuple[int, dict]]) -> Dict[int, int]:
    if not trips_by_user:
        return {}
    if len(trips_by_user) == 1:
        return {trips_by_user[0][0]: 0}

    eps_km = float(MATCHING_CONFIG.get("dbscan_eps_km", 2.0))
    min_samples = int(MATCHING_CONFIG.get("dbscan_min_samples", 2))
    coords = np.array(
        [np.radians((t["pickup_lat"], t["pickup_lng"])) for _, t in trips_by_user],
        dtype=float,
    )
    eps = eps_km / EARTH_RADIUS_KM
    labels = DBSCAN(eps=eps, min_samples=min_samples, metric="haversine").fit_predict(
        coords
    )
    return {uid: int(label) for (uid, _), label in zip(trips_by_user, labels)}


def cab_total_for(distance_km: float) -> int:
    total, _, _ = cab_or_auto_total(distance_km, "cab", MODE_PARAMS)
    return total


def find_matches(
    current_user: User,
    db: Session,
    window_min: Optional[int] = None,
    rain: bool = False,
    cross_college: bool = False,
    include_unverified: bool = False,
    origin: Optional[str] = None,
    destination: Optional[str] = None,
    match_date: Optional[str] = None,
    departure_time: Optional[str] = None,
    posted_only: bool = False,
) -> dict:
    """
    Match commuters using:
      1. College scoping:
         - Default (`cross_college=False`): strictly same `college_id`.
           Verified users match only verified same-college users.
         - Optional (`cross_college=True`): allows other colleges along the same
           route corridor and tags them `is_other_college=True`.
      2. Block exclusion (either direction)
      3. Pickup <= 2 km, Drop <= 2 km, departure within +/- 20 min, same direction
      4. Score = 40% pickup closeness + 40% drop closeness + 20% time closeness
    """
    pickup_radius = float(MATCHING_CONFIG.get("pickup_radius_km", 2.0))
    drop_radius = float(MATCHING_CONFIG.get("drop_radius_km", 2.0))
    win = int(window_min or MATCHING_CONFIG.get("time_window_minutes", 20))
    weights = MATCHING_CONFIG.get("weights", {"pickup": 0.4, "drop": 0.4, "time": 0.2})

    areas = _area_lookup(db)
    colleges_by_id = {c.id: c for c in db.query(College).all()}

    blocks = (
        db.query(UserBlock)
        .filter(
            (UserBlock.blocker_id == current_user.id)
            | (UserBlock.blocked_user_id == current_user.id)
        )
        .all()
    )
    blocked_ids = {
        b.blocked_user_id if b.blocker_id == current_user.id else b.blocker_id
        for b in blocks
    }

    # Exclude admins and demo-admin accounts from carpool matching
    query = db.query(User).filter(
        User.id != current_user.id,
        User.is_admin == False,
        ~User.email.ilike("admin@%"),
        ~User.name.ilike("%admin%"),
    )
    if not cross_college:
        if current_user.college_id is not None:
            query = query.filter(User.college_id == current_user.college_id)
        else:
            query = query.filter(User.college == current_user.college)

    if current_user.verified and not include_unverified:
        query = query.filter(User.verified == True)

    restricted_ids = restricted_user_ids(db)
    excluded_ids = blocked_ids | restricted_ids
    others = [u for u in query.all() if u.id not in excluded_ids]

    target_date = parse_iso_date(match_date)
    my_trip = _active_trip_for(current_user, areas, db, target_date=target_date)
    if my_trip is None:
        # Caller's active trips do not occur on target_date; build profile fallback for clustering
        my_trip = _active_trip_for(current_user, areas, db, target_date=None)

    if departure_time and departure_time.strip():
        my_trip["departure_time"] = departure_time.strip()
    if origin and origin.strip():
        o_name = origin.strip()
        o_area = areas.get(o_name)
        if o_area is not None:
            my_trip["pickup_area"] = o_area.name
            my_trip["pickup_lat"] = float(o_area.lat)
            my_trip["pickup_lng"] = float(o_area.lng)
    if destination and destination.strip():
        d_name = destination.strip()
        d_area = areas.get(d_name)
        if d_area is not None:
            my_trip["drop_area"] = d_area.name
            my_trip["drop_lat"] = float(d_area.lat)
            my_trip["drop_lng"] = float(d_area.lng)
        else:
            d_col = next(
                (
                    c
                    for c in colleges_by_id.values()
                    if c.name.lower() == d_name.lower()
                    or c.short_name.lower() == d_name.lower()
                ),
                None,
            )
            if d_col is not None:
                my_trip["drop_area"] = d_col.short_name
                my_trip["drop_lat"] = float(d_col.lat)
                my_trip["drop_lng"] = float(d_col.lng)

    # If no explicit date param was passed and caller's latest trip is a single-day dated ride,
    # filter candidate matches against that exact saved ride date so Mon rides never match Tue.
    effective_date = target_date
    if (
        effective_date is None
        and my_trip.get("raw_trip") is not None
        and not getattr(my_trip["raw_trip"], "is_recurring", False)
        and getattr(my_trip["raw_trip"], "ride_date", None)
    ):
        r_d = parse_iso_date(my_trip["raw_trip"].ride_date)
        if r_d is not None and r_d > date_cls.today():
            effective_date = r_d

    other_trips: Dict[int, dict] = {}
    matched_users = []
    for u in others:
        ot = _active_trip_for(u, areas, db, target_date=effective_date)
        if ot is None:
            continue
        other_trips[u.id] = ot
        matched_users.append(u)

    everyone_trips = [(current_user.id, my_trip)] + [
        (u.id, other_trips[u.id]) for u in matched_users
    ]
    labels = cluster_trips(everyone_trips)
    my_label = labels.get(current_user.id, -1)

    request_rows = (
        db.query(CarpoolRequest)
        .filter(
            (CarpoolRequest.from_user_id == current_user.id)
            | (CarpoolRequest.to_user_id == current_user.id),
            CarpoolRequest.status != "cancelled",
        )
        .order_by(CarpoolRequest.created_at.desc())
        .all()
    )
    trip_date_status: Dict[Tuple[int, str], str] = {}
    partner_status: Dict[int, str] = {}
    for r in request_rows:
        partner_id = r.to_user_id if r.from_user_id == current_user.id else r.from_user_id
        if r.trip_id is not None and getattr(r, "ride_date", None):
            k = (r.trip_id, r.ride_date)
            prev_td = trip_date_status.get(k)
            if prev_td != "accepted" and (r.status == "accepted" or prev_td is None):
                trip_date_status[k] = r.status
        else:
            prev = partner_status.get(partner_id)
            if prev != "accepted" and (r.status == "accepted" or prev is None):
                partner_status[partner_id] = r.status

    candidates = []
    my_raw = my_trip.get("raw_trip")
    for other in matched_users:
        ot = other_trips[other.id]
        if posted_only and ot["trip_id"] is None:
            continue
        other_raw = ot.get("raw_trip")
        if effective_date is not None and other_raw is not None:
            if not trip_occurs_on(other_raw, effective_date):
                continue
        elif my_raw is not None and other_raw is not None:
            if not dates_overlap(my_raw, other_raw):
                continue
        elif not (my_trip["days"] & ot["days"]):
            continue

        time_diff = abs(
            minutes_since_midnight(my_trip["departure_time"])
            - minutes_since_midnight(ot["departure_time"])
        )
        if time_diff > win:
            continue

        pickup_km = round(
            haversine_km(
                my_trip["pickup_lat"],
                my_trip["pickup_lng"],
                ot["pickup_lat"],
                ot["pickup_lng"],
            ),
            2,
        )
        drop_km = round(
            haversine_km(
                my_trip["drop_lat"],
                my_trip["drop_lng"],
                ot["drop_lat"],
                ot["drop_lng"],
            ),
            2,
        )
        if pickup_km > pickup_radius or drop_km > drop_radius:
            continue
        if not _same_direction(my_trip, ot):
            continue

        p_close = max(0.0, 1.0 - pickup_km / pickup_radius)
        d_close = max(0.0, 1.0 - drop_km / drop_radius)
        t_close = max(0.0, 1.0 - time_diff / max(win, 1))
        raw_score = (
            float(weights["pickup"]) * p_close
            + float(weights["drop"]) * d_close
            + float(weights["time"]) * t_close
        ) * 100.0
        match_score = int(round(max(1.0, min(raw_score, 100.0))))
        candidates.append((other, ot, pickup_km, drop_km, time_diff, match_score))

    # Prioritize real students above demo accounts, then highest route match score
    candidates.sort(key=lambda item: (0 if not item[0].is_demo else 1, -item[5]))
    candidates = candidates[:25]

    dist_info = get_road_distance(
        my_trip["pickup_lat"],
        my_trip["pickup_lng"],
        my_trip["drop_lat"],
        my_trip["drop_lng"],
        db=db,
        college_id=current_user.college_id,
    )
    cab_total, cab_badge, cab_source = cab_or_auto_total(
        max(dist_info["distance_km"], 1.0), "cab", MODE_PARAMS
    )
    seats = min(CARPOOL_SEATS, len(candidates) + 1)
    default_cab_breakdown = calculate_group_fare_breakdown(
        total_fare=cab_total,
        max_people=CARPOOL_SEATS,
        confirmed_people=1,
        include_solo=True,
    )
    per_person = int(default_cab_breakdown["best_case_per_person"])

    matches = []
    for other, ot, pickup_km, drop_km, time_diff, match_score in candidates:
        cand_date = effective_date.isoformat() if effective_date is not None else ot.get("ride_date")
        req_status = (
            trip_date_status.get((ot["trip_id"], cand_date), partner_status.get(other.id, "none"))
            if (ot.get("trip_id") is not None and cand_date)
            else partner_status.get(other.id, "none")
        )
        phone_val = (
            other.phone
            if (req_status == "accepted" and bool(other.phone_visible))
            else mask_phone(other.phone, False)
        )
        other_col = colleges_by_id.get(other.college_id) if other.college_id else None
        is_other = (
            current_user.college_id is not None
            and other.college_id is not None
            and other.college_id != current_user.college_id
        )
        other_role = ot.get("role", "rider")
        other_vehicle = ot.get("vehicle_type")
        other_seats = int(ot.get("seats_available") or 1)
        other_fuel = ot.get("fuel_cost")

        other_raw = ot.get("raw_trip")
        if other_raw is not None:
            accepted_riders = count_accepted_riders_for_trip(
                db, other_raw.id, other.id, cand_date
            )
            match_breakdown, fare_badge, fare_source = ride_fare_breakdown_for_trip(
                other_raw,
                distance_km=float(dist_info["distance_km"]),
                accepted_riders=accepted_riders,
                mode_params=MODE_PARAMS,
                carpool_seats=CARPOOL_SEATS,
                auto_max_riders=int(RIDE_LIMITS.get("auto_max_riders", 3)),
            )
            match_cost_split = int(match_breakdown["best_case_per_person"])
            match_total_fare = int(match_breakdown["total_fare"])
            match_max_people = int(match_breakdown["max_people"])
            match_confirmed = int(match_breakdown["confirmed_people"])
            match_seats = other_seats if other_role == "driver" else match_max_people
        else:
            match_breakdown = default_cab_breakdown
            fare_badge = cab_badge
            fare_source = cab_source
            match_cost_split = per_person
            match_total_fare = cab_total
            match_max_people = CARPOOL_SEATS
            match_confirmed = 1
            match_seats = seats

        chat_id = None
        if req_status == "accepted":
            chat_row = (
                db.query(Chat)
                .filter(
                    (
                        (Chat.publisher_id == other.id)
                        & (Chat.rider_id == current_user.id)
                    )
                    | (
                        (Chat.publisher_id == current_user.id)
                        & (Chat.rider_id == other.id)
                    )
                )
                .order_by(Chat.id.desc())
                .first()
            )
            chat_id = chat_row.id if chat_row else None

        matches.append(
            {
                "user_id": other.id,
                "trip_id": ot["trip_id"],
                "display_name": display_name(other.name),
                "college_id": other.college_id,
                "college": other.college,
                "college_short_name": other_col.short_name if other_col else None,
                "is_other_college": is_other,
                "branch": other.branch,
                "semester": other.semester,
                "home_area": ot["pickup_area"],
                "drop_area": ot["drop_area"],
                "departure_time": ot["departure_time"],
                "ride_date": cand_date,
                "is_recurring": bool(ot.get("is_recurring", False)),
                "start_date": ot.get("start_date"),
                "end_date": ot.get("end_date"),
                "distance_km": pickup_km,
                "pickup_km": pickup_km,
                "drop_km": drop_km,
                "time_diff_min": time_diff,
                "match_score": match_score,
                "cluster_id": int(labels.get(other.id, -1)),
                "verified": bool(other.verified),
                "verification_status": other.verification_status or (
                    "verified_college" if other.verified else "unverified"
                ),
                "phone": phone_val,
                "cost_split": match_cost_split,
                "cab_total": match_total_fare,
                "seats": match_seats,
                "max_people": match_max_people,
                "confirmed_people": match_confirmed,
                "fare_badge": fare_badge,
                "fare_source": fare_source,
                "fare_breakdown": match_breakdown,
                "role": other_role,
                "vehicle_type": other_vehicle,
                "seats_available": other_seats,
                "fuel_cost": other_fuel,
                "has_pending_request": req_status == "pending",
                "request_status": req_status,
                "chat_id": chat_id,
            }
        )

    cluster_count = len(
        {m["cluster_id"] for m in matches if m["cluster_id"] != -1}
    )
    if cluster_count == 0 and matches:
        cluster_count = 1

    return {
        "count": len(matches),
        "cluster_count": cluster_count,
        "time_window_min": win,
        "pickup_radius_km": pickup_radius,
        "drop_radius_km": drop_radius,
        "cross_college": cross_college,
        "cab_total": cab_total,
        "per_person_cost": per_person,
        "seats": seats,
        "matches": matches,
        "my_cluster": int(my_label),
        "viewer_verified": bool(current_user.verified),
    }
