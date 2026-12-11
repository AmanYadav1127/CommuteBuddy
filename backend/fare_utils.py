"""Shared group-size fare split calculator used across routes, matching, rides, and chat."""

from __future__ import annotations

import math
from typing import Dict, List, Optional


def calculate_group_fare_breakdown(
    total_fare: float,
    max_people: int,
    confirmed_people: int = 1,
    include_solo: bool = True,
) -> Dict[str, object]:
    """
    Compute per-person share for every possible group size from `max_people` down to `1` (or `2`).

    - Price per person = ceil(total_fare / people) so the collected sum never falls short.
    - `confirmed_people` is clamped to [1, max_people] and marks the currently active row.
    """
    total_val = max(0, int(round(float(total_fare or 0.0))))
    cap = max(1, int(max_people or 1))
    current = max(1, min(int(confirmed_people or 1), cap))
    min_people = 1 if include_solo else min(2, cap)

    rows: List[Dict[str, object]] = []
    any_rounded = False
    for count in range(cap, min_people - 1, -1):
        per_person = int(math.ceil(total_val / count)) if count > 0 else total_val
        rounded = (total_val % count) != 0
        if rounded:
            any_rounded = True
        rows.append(
            {
                "people": count,
                "per_person": per_person,
                "rounded": rounded,
                "is_current": count == current,
                "is_full": count == cap,
            }
        )

    best_case = int(math.ceil(total_val / cap)) if cap > 0 else total_val
    current_share = int(math.ceil(total_val / current)) if current > 0 else total_val

    return {
        "total_fare": total_val,
        "max_people": cap,
        "confirmed_people": current,
        "best_case_per_person": best_case,
        "current_per_person": current_share,
        "any_rounded": any_rounded,
        "share_note": "Your share can go up if fewer people join.",
        "rounding_note": (
            "Rounded up to the next whole rupee so the total never falls short."
            if any_rounded
            else None
        ),
        "rows": rows,
    }


def cab_or_auto_total(distance_km: float, vehicle_type: Optional[str], mode_params: dict) -> tuple[int, str, str]:
    """Compute official tariff total for auto or cab (returns total_fare, badge, source)."""
    mode_key = "auto" if (vehicle_type or "").lower() == "auto" else "cab"
    cfg = mode_params.get(mode_key, mode_params["cab"])
    d = max(float(distance_km), 1.0)
    if "min_km" in cfg and "min_fare" in cfg:
        raw = float(cfg["min_fare"]) + max(0.0, d - float(cfg["min_km"])) * float(cfg["per_km"])
    else:
        raw = float(cfg["base"]) + float(cfg["per_km"]) * d
    total = int(round(raw / 10.0) * 10) if mode_key == "cab" else int(round(raw))
    badge = str(cfg.get("data_badge", "Estimate"))
    source = str(cfg.get("source", "official tariff"))
    return total, badge, source


def count_accepted_riders_for_trip(
    db,
    trip_id: Optional[int],
    publisher_id: int,
    ride_date: Optional[str] = None,
) -> int:
    """Count distinct accepted riders on a specific ride (and date if provided)."""
    if trip_id is None:
        return 0
    from models import CarpoolRequest

    q = db.query(CarpoolRequest).filter(
        CarpoolRequest.trip_id == trip_id,
        CarpoolRequest.to_user_id == publisher_id,
        CarpoolRequest.status == "accepted",
    )
    if ride_date:
        q = q.filter(
            (CarpoolRequest.ride_date == ride_date) | (CarpoolRequest.ride_date == None)
        )
    rows = q.all()
    return len({r.from_user_id for r in rows if r.from_user_id != publisher_id})


def ride_fare_breakdown_for_trip(
    trip,
    distance_km: float,
    accepted_riders: int,
    mode_params: dict,
    carpool_seats: int = 4,
    auto_max_riders: int = 3,
) -> tuple[Dict[str, object], str, str]:
    """Compute unified group fare breakdown + Real/Estimate badge + source for a Trip."""
    seats = max(int(getattr(trip, "seats_available", None) or 1), 1)
    role = (getattr(trip, "role", None) or "rider").lower()
    vtype = (getattr(trip, "vehicle_type", None) or "").lower()
    fuel = getattr(trip, "fuel_cost", None)

    if role == "driver":
        max_people = min(6, seats + 1)
        if fuel is not None and float(fuel) > 0:
            total_fare = int(round(float(fuel)))
            badge = "Estimate"
            source = "Saved driver fuel/toll fare estimate"
        else:
            total_fare, badge, source = cab_or_auto_total(
                distance_km, vtype or "cab", mode_params
            )
    else:
        default_cap = auto_max_riders if vtype == "auto" else carpool_seats
        max_people = max(default_cap, min(6, seats + 1))
        total_fare, badge, source = cab_or_auto_total(
            distance_km, vtype or "cab", mode_params
        )

    confirmed_people = min(max_people, 1 + max(0, int(accepted_riders or 0)))
    breakdown = calculate_group_fare_breakdown(
        total_fare=total_fare,
        max_people=max_people,
        confirmed_people=confirmed_people,
        include_solo=True,
    )
    return breakdown, badge, source

