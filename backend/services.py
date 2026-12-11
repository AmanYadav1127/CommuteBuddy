"""Business logic for the multi-college route planner and dashboard estimates."""

import math
from datetime import date, timedelta
from typing import Dict, Optional

from sqlalchemy.orm import Session

from config import (
    AVG_WORKING_DAYS,
    BUS_SLABS,
    CO2_PER_KM,
    METRO_SLABS,
    MODE_PARAMS,
    RIDE_LIMITS,
    get_areas_config,
    get_fares_config,
    get_transit_config,
    nearest_transit_stops,
)
from distance import get_road_distance
from fare_utils import calculate_group_fare_breakdown
from ml.hourly_profile import profile_badge, profile_source_label
from ml.predict import traffic_multiplier
from models import Area, College
from utils import minutes_since_midnight


def get_area(db: Session, name: str) -> Optional[Area]:
    cleaned = (name or "").strip()
    if not cleaned:
        return None
    row = db.query(Area).filter(Area.name == cleaned).first()
    if row is not None:
        return row
    row = db.query(Area).filter(Area.name.ilike(cleaned)).first()
    if row is not None:
        return row
    low = cleaned.lower()
    for item in get_areas_config().get("areas", []):
        aliases = [str(a).strip().lower() for a in (item.get("aliases") or [])]
        if low in aliases:
            return db.query(Area).filter(Area.name == item["name"]).first()
    return None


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


def _slab_fare(slabs: list, distance_km: float) -> int:
    for slab in slabs:
        if distance_km <= float(slab["max_km"]):
            return int(slab["fare"])
    return int(slabs[-1]["fare"]) if slabs else 0


def metro_fare(distance_km: float) -> int:
    slabs = get_fares_config().get("metro_slabs", METRO_SLABS)
    return _slab_fare(slabs, distance_km)


def bus_fare(distance_km: float) -> int:
    slabs = get_fares_config().get("bus_slabs", BUS_SLABS)
    if slabs:
        return _slab_fare(slabs, distance_km)
    params = MODE_PARAMS["bus"]
    return int(round(float(params["base"]) + float(params["per_km"]) * distance_km))


def _route_override(
    origin_name: Optional[str],
    dest_name: Optional[str],
    mode: str,
    fares_cfg: dict,
) -> Optional[dict]:
    if not origin_name or not dest_name:
        return None
    o_low = origin_name.strip().lower()
    d_low = dest_name.strip().lower()
    for ov in fares_cfg.get("route_overrides", []):
        origins = [str(x).strip().lower() for x in ov.get("origins", [])]
        dests = [str(x).strip().lower() for x in ov.get("destinations", [])]
        fwd = o_low in origins and d_low in dests
        rev = bool(ov.get("bidirectional", True)) and (d_low in origins and o_low in dests)
        if fwd or rev:
            mode_ov = (ov.get("modes") or {}).get(mode)
            if isinstance(mode_ov, dict) and "fare" in mode_ov:
                return mode_ov
    return None


def _mode_estimate(
    mode: str,
    distance_km: float,
    multiplier: float,
    origin_name: Optional[str] = None,
    dest_name: Optional[str] = None,
    fares_cfg: Optional[dict] = None,
) -> Dict[str, object]:
    cfg = fares_cfg or get_fares_config()
    params = cfg.get("modes", MODE_PARAMS)[mode]
    override = _route_override(origin_name, dest_name, mode, cfg)

    effective_multiplier = 1 + (multiplier - 1) * 0.4 if mode == "metro" else multiplier
    travel = distance_km / float(params["speed"]) * 60.0 * effective_multiplier
    travel += float(params["wait"])

    if override is not None:
        return {
            "cost": float(override["fare"]),
            "time": travel,
            "source": override.get("source", params.get("source")),
            "data_badge": override.get("data_badge", "Real data"),
            "notes": override.get("notes", params.get("notes", "")),
        }

    slab_key = params.get("use_slabs")
    if mode == "metro" or slab_key == "metro_slabs":
        fare = float(metro_fare(distance_km))
    elif mode == "bus" or slab_key == "bus_slabs":
        fare = float(bus_fare(distance_km))
    elif "min_km" in params and "min_fare" in params:
        min_km = float(params["min_km"])
        min_fare = float(params["min_fare"])
        fare = min_fare + max(0.0, distance_km - min_km) * float(params["per_km"])
    else:
        fare = float(params["base"]) + float(params["per_km"]) * distance_km

    return {
        "cost": fare,
        "time": travel,
        "source": params.get("source", "placeholder estimate - verify"),
        "data_badge": params.get("data_badge", "Estimate"),
        "notes": params.get("notes", ""),
    }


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

    auto_max = int(RIDE_LIMITS.get("auto_max_riders", 3))
    cab_max = int(RIDE_LIMITS.get("cab_max_riders", 4))
    own_car_seats = int(RIDE_LIMITS.get("own_car_default_seats", 3))
    own_car_rate = float(RIDE_LIMITS.get("own_car_per_km", 8.5))

    raw_options = []
    for mode in ["bus", "metro", "auto", "cab", "bike"]:
        if mode == "metro" and not metro_available:
            continue
        if mode == "bus" and not bus_available:
            continue

        params = fares_cfg.get("modes", MODE_PARAMS)[mode]
        estimate = _mode_estimate(
            mode,
            distance_km,
            multiplier,
            origin_name=origin_name,
            dest_name=dest_name,
            fares_cfg=fares_cfg,
        )
        total_cost = int(round(float(estimate["cost"])))

        if mode in ("auto", "cab"):
            category = "shared"
            max_riders = auto_max if mode == "auto" else cab_max
            shared_riders = max_riders
            fare_breakdown = calculate_group_fare_breakdown(
                total_fare=total_cost,
                max_people=shared_riders,
                confirmed_people=1,
                include_solo=True,
            )
            per_rider_cost = int(fare_breakdown["best_case_per_person"])
            travel_together_note = None
        else:
            category = "solo"
            max_riders = 1
            shared_riders = 1
            per_rider_cost = total_cost
            fare_breakdown = None
            travel_together_note = (
                "Travel together: coordinate stop & departure time (₹0 split — individual ticket)"
                if mode in ("bus", "metro")
                else None
            )

        raw_options.append(
            {
                "mode": mode,
                "label": params.get("label", mode.title()),
                "category": category,
                "time_minutes": int(round(estimate["time"])),
                "cost": total_cost,
                "per_rider_cost": per_rider_cost,
                "max_riders": max_riders,
                "shared_riders": shared_riders,
                "distance_km": distance_km,
                "available": True,
                "best_for": [],
                "notes": str(estimate.get("notes") or params.get("notes", "")),
                "travel_together_note": travel_together_note,
                "data_badge": str(estimate.get("data_badge") or params.get("data_badge", "Estimate")),
                "source": str(estimate.get("source") or params.get("source", "placeholder estimate - verify")),
                "fare_breakdown": fare_breakdown,
            }
        )

    # Add Own Car (driver-offered carpool) under Shared rides
    cab_opt = next((o for o in raw_options if o["mode"] == "cab"), None)
    own_car_total = int(round(max(20.0, distance_km * own_car_rate)))
    own_car_riders = own_car_seats + 1  # driver + offered seats
    own_car_breakdown = calculate_group_fare_breakdown(
        total_fare=own_car_total,
        max_people=own_car_riders,
        confirmed_people=1,
        include_solo=True,
    )
    raw_options.append(
        {
            "mode": "own_car",
            "label": "Own Car Pool",
            "category": "shared",
            "time_minutes": cab_opt["time_minutes"] if cab_opt else int(round(distance_km / 38.0 * 60.0 * multiplier)),
            "cost": own_car_total,
            "per_rider_cost": int(own_car_breakdown["best_case_per_person"]),
            "max_riders": own_car_seats,
            "shared_riders": own_car_riders,
            "distance_km": distance_km,
            "available": True,
            "best_for": [],
            "notes": f"Estimated fuel split across driver + {own_car_seats} offered seat(s); exact split depends on driver's post.",
            "travel_together_note": None,
            "data_badge": "Assumed",
            "source": RIDE_LIMITS.get("source", "own car fuel & seat split assumption"),
            "fare_breakdown": own_car_breakdown,
        }
    )

    cheapest = min(raw_options, key=lambda o: o["per_rider_cost"] if o["category"] == "shared" else o["cost"])
    fastest = min(raw_options, key=lambda o: o["time_minutes"])

    def balanced_score(option: dict) -> float:
        eff_cost = option["per_rider_cost"] if option["category"] == "shared" else option["cost"]
        max_cost = max((o["per_rider_cost"] if o["category"] == "shared" else o["cost"]) for o in raw_options) or 1
        max_time = max(o["time_minutes"] for o in raw_options) or 1
        return (eff_cost / max_cost) * 0.55 + (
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
        "ride_limits": RIDE_LIMITS,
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
            "BMTC Bus, Namma Metro, Auto & Cab tariffs use verified public Bengaluru slabs "
            "(last verified 2026-12-10); Bike fuel cost, Own Car fuel split, and some area coordinates remain estimates."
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
