"""Business logic for the multi-college route planner and dashboard estimates."""

from datetime import date, timedelta
from typing import Dict, Optional

from sqlalchemy.orm import Session

from config import (
    AVG_WORKING_DAYS,
    CO2_PER_KM,
    METRO_SLABS,
    MODE_PARAMS,
    get_fares_config,
    get_transit_config,
    nearest_transit_stops,
)
from distance import get_road_distance
from ml.hourly_profile import profile_badge, profile_source_label
from ml.predict import traffic_multiplier
from models import Area, College
from utils import minutes_since_midnight


def get_area(db: Session, name: str) -> Optional[Area]:
    return db.query(Area).filter(Area.name == name).first()


def resolve_college(db: Session, college_id: Optional[int] = None) -> College:
    if college_id is not None:
        col = db.get(College, college_id)
        if col is not None:
            return col
    col = db.query(College).filter(College.short_name == "MVIT").first()
    if col is not None:
        return col
    col = db.query(College).order_by(College.id.asc()).first()
    if col is None:
        raise ValueError("No colleges exist in database")
    return col


def _resolve_endpoint(
    db: Session,
    name: Optional[str],
    college: College,
) -> tuple[str, float, float, bool]:
    if not name or name.strip().lower() in (
        college.name.lower(),
        college.short_name.lower(),
        "my college",
        "college",
    ):
        return college.name, float(college.lat), float(college.lng), True

    matched_col = (
        db.query(College)
        .filter((College.name.ilike(name.strip())) | (College.short_name.ilike(name.strip())))
        .first()
    )
    if matched_col:
        return matched_col.name, float(matched_col.lat), float(matched_col.lng), True

    area = get_area(db, name)
    if area is None:
        raise ValueError(f"Unknown area: {name}")
    return area.name, float(area.lat), float(area.lng), False


def distance_to_college(area: Area, college: College, db: Optional[Session] = None) -> float:
    res = get_road_distance(
        area.lat,
        area.lng,
        float(college.lat),
        float(college.lng),
        db=db,
        college_id=college.id,
    )
    return float(res["distance_km"])


def metro_fare(distance_km: float) -> int:
    for slab in METRO_SLABS:
        if distance_km <= float(slab["max_km"]):
            return int(slab["fare"])
    return int(METRO_SLABS[-1]["fare"])


def _mode_estimate(
    mode: str, distance_km: float, multiplier: float
) -> Dict[str, float]:
    params = MODE_PARAMS[mode]
    if mode == "metro":
        fare = metro_fare(distance_km)
        effective_multiplier = 1 + (multiplier - 1) * 0.4
    else:
        fare = float(params["base"]) + float(params["per_km"]) * distance_km
        effective_multiplier = multiplier

    travel = distance_km / float(params["speed"]) * 60.0 * effective_multiplier
    travel += float(params["wait"])
    return {"cost": fare, "time": travel}


def build_route_options(
    db: Session,
    home_area_name: str,
    departure_time: str,
    weekday: int,
    rain: bool,
    destination_area_name: Optional[str] = None,
    college_id: Optional[int] = None,
) -> dict:
    college = resolve_college(db, college_id)
    origin_name, origin_lat, origin_lng, origin_is_col = _resolve_endpoint(
        db, home_area_name, college
    )
    dest_name, dest_lat, dest_lng, dest_is_col = _resolve_endpoint(
        db, destination_area_name, college
    )

    dist_info = get_road_distance(
        origin_lat,
        origin_lng,
        dest_lat,
        dest_lng,
        db=db,
        college_id=college.id,
    )
    distance_km = float(dist_info["distance_km"])
    distance_source = dist_info["source"]
    osrm_base_minutes = float(dist_info["duration_min"])

    hour = minutes_since_midnight(departure_time) / 60.0
    trip_date = date.today() + timedelta(
        days=(weekday - date.today().weekday()) % 7
    )
    origin_point = {
        "name": origin_name,
        "lat": origin_lat,
        "lng": origin_lng,
        "is_college": origin_is_col,
    }
    dest_point = {
        "name": dest_name,
        "lat": dest_lat,
        "lng": dest_lng,
        "is_college": dest_is_col,
    }

    multiplier = traffic_multiplier(
        origin_point,
        dest_point,
        hour,
        trip_date,
        rain,
        distance_km,
        db=db,
        college_id=college.id,
        college_coords=(float(college.lat), float(college.lng)),
    )

    origin_transit = nearest_transit_stops(origin_lat, origin_lng)
    dest_transit = nearest_transit_stops(dest_lat, dest_lng)
    transit_cfg = get_transit_config()
    fares_cfg = get_fares_config()

    metro_available = bool(
        origin_transit["has_metro_nearby"] and dest_transit["has_metro_nearby"]
    )
    bus_available = bool(
        origin_transit["has_bus_nearby"] and dest_transit["has_bus_nearby"]
    )

    raw_options = []
    for mode in ["bus", "metro", "auto", "cab", "bike"]:
        if mode == "metro" and not metro_available:
            continue
        if mode == "bus" and not bus_available:
            continue

        params = MODE_PARAMS[mode]
        estimate = _mode_estimate(mode, distance_km, multiplier)
        raw_options.append(
            {
                "mode": mode,
                "label": params.get("label", mode.title()),
                "time_minutes": int(round(estimate["time"])),
                "cost": int(round(estimate["cost"])),
                "distance_km": distance_km,
                "available": True,
                "best_for": [],
                "notes": params.get("notes", ""),
                "data_badge": params.get("data_badge", "Estimate"),
                "source": params.get("source", "placeholder estimate - verify"),
            }
        )

    cheapest = min(raw_options, key=lambda o: o["cost"])
    fastest = min(raw_options, key=lambda o: o["time_minutes"])

    def balanced_score(option: dict) -> float:
        max_cost = max(o["cost"] for o in raw_options) or 1
        max_time = max(o["time_minutes"] for o in raw_options) or 1
        return (option["cost"] / max_cost) * 0.55 + (
            option["time_minutes"] / max_time
        ) * 0.45

    balanced = min(raw_options, key=balanced_score)
    cheapest["best_for"].append("cheapest")
    fastest["best_for"].append("fastest")
    balanced["best_for"].append("balanced")

    metro_reason = None
    if not metro_available:
        o_m = origin_transit.get("nearest_metro")
        d_m = dest_transit.get("nearest_metro")
        if not dest_transit["has_metro_nearby"] and d_m:
            metro_reason = (
                f"No Namma Metro within 2 km of {dest_name} "
                f"(nearest: {d_m['name']}, {d_m['distance_km']} km away)."
            )
        elif o_m:
            metro_reason = (
                f"No Namma Metro within 2 km of {origin_name} "
                f"(nearest: {o_m['name']}, {o_m['distance_km']} km away)."
            )

    airport_corridor = None
    corridors = transit_cfg.get("corridors", [])
    if corridors:
        c = corridors[0]
        if origin_name in c.get("stops", []) or college.short_name == "MVIT":
            if origin_name in c.get("stops", []) or dest_name in c.get("stops", []):
                airport_corridor = c

    return {
        "home_area": origin_name,
        "college": college.name,
        "college_id": college.id,
        "destination_area": dest_name,
        "departure_time": departure_time,
        "weekday": weekday,
        "rain": rain,
        "distance_km": distance_km,
        "distance_source": distance_source,
        "osrm_base_minutes": osrm_base_minutes,
        "traffic_multiplier": multiplier,
        "options": raw_options,
        "recommended_mode": balanced["mode"],
        "transit_info": {
            "metro_available": metro_available,
            "bus_available": bus_available,
            "metro_reason": metro_reason,
            "origin_nearest_metro": origin_transit.get("nearest_metro"),
            "dest_nearest_metro": dest_transit.get("nearest_metro"),
            "origin_nearest_bus": origin_transit.get("nearest_bus"),
            "dest_nearest_bus": dest_transit.get("nearest_bus"),
            "airport_corridor": airport_corridor,
            "source": transit_cfg.get("source"),
            "data_badge": transit_cfg.get("data_badge"),
        },
        "data_badges": {
            "distance": "Real data" if distance_source == "osrm" else "Assumed",
            "traffic_model": "Real data",
            "hourly_profile": profile_badge(),
            "hourly_profile_label": profile_source_label(),
            "fares": fares_cfg.get("data_badge", "Estimate"),
            "transit": transit_cfg.get("data_badge", "Estimate"),
        },
        "disclaimer": (
            "Fares and transit stops are placeholder estimates (verify locally) "
            "and are not live BMTC / Namma Metro / cab feeds."
        ),
    }


def monthly_cost_for_mode(
    db: Session,
    area_name: str,
    departure_time: str,
    mode: str,
    weekday: int = 0,
    college_id: Optional[int] = None,
) -> int:
    try:
        result = build_route_options(
            db, area_name, departure_time, weekday, False, college_id=college_id
        )
    except ValueError:
        return 0
    option = next((o for o in result["options"] if o["mode"] == mode), None)
    if not option:
        return 0
    return int(option["cost"] * 2 * AVG_WORKING_DAYS)


def co2_saved_kg(distance_km: float, mode_from: str, mode_to: str) -> float:
    return max(CO2_PER_KM.get(mode_from, 0.1) - CO2_PER_KM.get(mode_to, 0.05), 0) * distance_km
