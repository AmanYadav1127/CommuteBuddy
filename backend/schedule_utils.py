"""Date and recurring-schedule helpers for CommuteBuddy rides and requests."""

from __future__ import annotations

from datetime import date, timedelta
from typing import Iterable, Optional, Set

ALL_WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"]


def parse_iso_date(value: Optional[str]) -> Optional[date]:
    if not value:
        return None
    cleaned = str(value).strip()[:10]
    try:
        return date.fromisoformat(cleaned)
    except ValueError:
        return None


def csv_dates_set(raw: Optional[str]) -> Set[str]:
    if not raw:
        return set()
    return {part.strip() for part in raw.split(",") if part.strip()}


def trip_days_set(days_csv: Optional[str]) -> Set[str]:
    if not days_csv:
        return set()
    return {d.strip() for d in days_csv.split(",") if d.strip()}


def trip_occurs_on(trip, target: date) -> bool:
    """Return True if an active single-day or repeating Trip runs on `target` date."""
    if not getattr(trip, "is_active", True):
        return False

    target_iso = target.isoformat()
    if target_iso in csv_dates_set(getattr(trip, "excluded_dates", None)):
        return False

    if getattr(trip, "is_recurring", False):
        s_date = parse_iso_date(getattr(trip, "start_date", None))
        e_date = parse_iso_date(getattr(trip, "end_date", None))
        if s_date and target < s_date:
            return False
        if e_date and target > e_date:
            return False
        days = trip_days_set(getattr(trip, "days_of_week", None))
        if not days:
            days = set(ALL_WEEKDAYS)
        return target.strftime("%a") in days

    # Single-day ride: fall back to created_at date for legacy rows without ride_date
    single = parse_iso_date(getattr(trip, "ride_date", None))
    if single is None and getattr(trip, "created_at", None) is not None:
        single = trip.created_at.date()
    if single is not None:
        return single == target
    return False


def next_occurrence_for_trip(trip, ref: Optional[date] = None) -> str:
    """Pick the nearest active date >= ref (or saved single-day date) for a trip."""
    base = ref or date.today()
    if not getattr(trip, "is_recurring", False):
        single = parse_iso_date(getattr(trip, "ride_date", None))
        if single is not None:
            return single.isoformat()
        if getattr(trip, "created_at", None) is not None:
            return trip.created_at.date().isoformat()
        return base.isoformat()

    s_date = parse_iso_date(getattr(trip, "start_date", None)) or base
    e_date = parse_iso_date(getattr(trip, "end_date", None)) or (s_date + timedelta(days=90))
    cursor = max(base, s_date)
    limit = min(e_date, cursor + timedelta(days=90))
    while cursor <= limit:
        if trip_occurs_on(trip, cursor):
            return cursor.isoformat()
        cursor += timedelta(days=1)
    return s_date.isoformat()


def trip_schedule_bounds(trip) -> tuple[Optional[date], Optional[date], Set[str]]:
    s_date = parse_iso_date(getattr(trip, "start_date", None))
    e_date = parse_iso_date(getattr(trip, "end_date", None))
    days = trip_days_set(getattr(trip, "days_of_week", None))
    return s_date, e_date, days


def dates_overlap(trip_a, trip_b, ref: Optional[date] = None) -> bool:
    """Return True if two trips share at least one upcoming/active occurrence date."""
    today = ref or date.today()
    a_rec = bool(getattr(trip_a, "is_recurring", False))
    b_rec = bool(getattr(trip_b, "is_recurring", False))

    if not a_rec:
        d_a = parse_iso_date(getattr(trip_a, "ride_date", None)) or (
            trip_a.created_at.date() if getattr(trip_a, "created_at", None) else today
        )
        return trip_occurs_on(trip_b, d_a)
    if not b_rec:
        d_b = parse_iso_date(getattr(trip_b, "ride_date", None)) or (
            trip_b.created_at.date() if getattr(trip_b, "created_at", None) else today
        )
        return trip_occurs_on(trip_a, d_b)

    # Both recurring: check up to 60 days forward from max(start_dates, today)
    sa, ea, _ = trip_schedule_bounds(trip_a)
    sb, eb, _ = trip_schedule_bounds(trip_b)
    start = max(x for x in (today, sa, sb) if x is not None)
    ends = [x for x in (ea, eb) if x is not None]
    end = min(ends) if ends else (start + timedelta(days=60))
    end = min(end, start + timedelta(days=60))
    cur = start
    while cur <= end:
        if trip_occurs_on(trip_a, cur) and trip_occurs_on(trip_b, cur):
            return True
        cur += timedelta(days=1)
    return False
