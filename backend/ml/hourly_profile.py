"""Hourly traffic profile used to scale the daily Kaggle model across the day.

Priority order:
1. ``backend/data/traffic_real.csv`` — real hourly rows added by the user.
2. ``commute_logs`` rows in SQLite (>= 5 rows).
3. Clearly labelled ASSUMED default curve (peaks 8–10 AM and 5–8 PM).

Off-peak baseline is anchored at >= 1.0 so predicted travel time is never
faster than free-flow time. Supports direction ('to_college', 'from_college',
'general') and weekend softening so weekday/weekend and AM/PM directions
behave realistically.
"""

from __future__ import annotations

import hashlib
import json
import math
import os
from datetime import datetime
from typing import Optional

import pandas as pd
from sqlalchemy import inspect, text

from config import (
    BEST_TIME_FACTORS,
    HOURLY_PROFILE_META_PATH,
    HOURLY_PROFILE_MIN_LOGS,
    HOURLY_PROFILE_PATH,
    SLOT_STEP_MINUTES,
    TRAFFIC_REAL_PATH,
)

SOURCE_ASSUMED = "assumed"
SOURCE_USER = "user-logged"
SOURCE_REAL = "real"

NORMALISE_START = 6 * 60
NORMALISE_END = 21 * 60

_PROFILE_CACHE: Optional[list[dict]] = None
_PROFILE_MTIME: Optional[float] = None


def _file_sha256(path: str) -> Optional[str]:
    if not os.path.exists(path):
        return None
    h = hashlib.sha256()
    with open(path, "rb") as handle:
        for chunk in iter(lambda: handle.read(65536), b""):
            h.update(chunk)
    return h.hexdigest()


# ---------------------------------------------------------------------------
# Assumed curve (anchored at >= 1.0 off-peak baseline)
# ---------------------------------------------------------------------------
def _assumed_raw_multiplier(minute: int) -> float:
    """Smooth default curve: >= 1.0 off-peak, peaks 8-10 AM and 5-8 PM."""
    hour = minute / 60.0
    morning = 0.65 * math.exp(-((hour - 8.75) / 1.05) ** 2)
    evening = 0.72 * math.exp(-((hour - 18.25) / 1.15) ** 2)
    midday = 0.14 * math.exp(-((hour - 13.0) / 2.5) ** 2)
    return 1.0 + morning + evening + midday


def _all_slots() -> list[int]:
    return list(range(0, 24 * 60, SLOT_STEP_MINUTES))


def _anchor_offpeak(slots: list[int], raw: list[float], is_multiplier: bool = False) -> list[float]:
    """Ensure off-peak baseline in 06:00-21:00 is >= 1.0 (never faster than free-flow)."""
    active = sorted(
        value
        for minute, value in zip(slots, raw)
        if NORMALISE_START <= minute <= NORMALISE_END and value > 0
    )
    if not active:
        return [max(v, 1.0) for v in raw]

    if is_multiplier:
        return [max(1.0, min(float(v), 2.5)) for v in raw]

    # Use 10th percentile of daytime observations as 1.0x free-flow baseline
    idx = max(0, int(len(active) * 0.10))
    baseline = active[idx] or 1.0
    return [max(1.0, min(value / baseline, 2.5)) for value in raw]


def _assumed_profile() -> tuple[list[int], list[float]]:
    slots = _all_slots()
    raw = [_assumed_raw_multiplier(minute) for minute in slots]
    return slots, [round(max(1.0, v), 4) for v in raw]


# ---------------------------------------------------------------------------
# Real hourly CSV (route_id, origin, destination, weekday, hour, travel_minutes)
# ---------------------------------------------------------------------------
def _parse_hour_or_time(series: pd.Series) -> pd.Series:
    numeric = pd.to_numeric(series, errors="coerce")
    if numeric.notna().sum() >= len(series) * 0.5:
        return numeric * 60.0
    parsed = pd.to_datetime(series.astype(str), format="%H:%M", errors="coerce")
    return parsed.dt.hour * 60.0 + parsed.dt.minute


def _read_real_csv(path: str) -> Optional[tuple[list[int], list[float], int]]:
    if not os.path.exists(path):
        return None
    try:
        frame = pd.read_csv(path)
    except Exception:
        return None
    if frame.empty:
        return None

    columns = {c.lower().strip(): c for c in frame.columns}

    if "minute" in columns:
        minute = pd.to_numeric(frame[columns["minute"]], errors="coerce")
    elif "minute_slot" in columns:
        minute = pd.to_numeric(frame[columns["minute_slot"]], errors="coerce")
    elif "time" in columns:
        parsed = pd.to_datetime(frame[columns["time"]].astype(str), format="%H:%M", errors="coerce")
        minute = parsed.dt.hour * 60 + parsed.dt.minute
    elif "hour" in columns:
        minute = _parse_hour_or_time(frame[columns["hour"]])
    else:
        return None

    value_column = None
    for candidate in ("multiplier", "travel_minutes", "avg_minutes", "minutes"):
        if candidate in columns:
            value_column = columns[candidate]
            break
    if value_column is None:
        return None

    working = pd.DataFrame(
        {
            "minute": minute,
            "value": pd.to_numeric(frame[value_column], errors="coerce"),
        }
    )
    if "route_id" in columns:
        working["route_key"] = frame[columns["route_id"]].astype(str)
    elif "origin" in columns and "destination" in columns:
        working["route_key"] = (
            frame[columns["origin"]].astype(str)
            + "->"
            + frame[columns["destination"]].astype(str)
        )
    else:
        working["route_key"] = "default"

    working = working.dropna(subset=["minute", "value"])
    working = working[working["value"] > 0]
    if working.empty:
        return None

    is_mult = value_column == columns.get("multiplier")
    if not is_mult:
        route_base = working.groupby("route_key")["value"].transform(
            lambda s: max(float(s.quantile(0.10)), 1.0)
        )
        working["value"] = working["value"] / route_base

    working["minute"] = (
        (working["minute"] / SLOT_STEP_MINUTES).round() * SLOT_STEP_MINUTES
    ).astype(int) % (24 * 60)

    n_rows = int(len(working))
    grouped = working.groupby("minute", as_index=False)["value"].mean().sort_values("minute")
    grouped = grouped.set_index("minute").reindex(range(0, 24 * 60, SLOT_STEP_MINUTES))
    grouped["value"] = grouped["value"].interpolate(limit_direction="both")
    values = grouped["value"].tolist()
    if not any(v == v for v in values):
        return None

    slots = _all_slots()
    return slots, _anchor_offpeak(slots, values, is_multiplier=True), n_rows


# ---------------------------------------------------------------------------
# User-logged commutes from SQLite
# ---------------------------------------------------------------------------
def _read_db_logs(db=None) -> Optional[tuple[list[int], list[float], int]]:
    from database import SessionLocal

    own_session = db is None
    if own_session:
        db = SessionLocal()

    try:
        inspector = inspect(db.get_bind())
        if "commute_logs" not in inspector.get_table_names():
            return None
        columns = {c["name"] for c in inspector.get_columns("commute_logs")}
        if "travel_minutes" not in columns:
            return None
        time_column = "departure_time" if "departure_time" in columns else "departure_minute"
        has_pair = "origin_area" in columns and "destination_area" in columns
        if has_pair:
            rows = db.execute(
                text(
                    f"SELECT {time_column}, travel_minutes, origin_area, destination_area "
                    "FROM commute_logs"
                )
            ).fetchall()
        else:
            rows = db.execute(
                text(f"SELECT {time_column}, travel_minutes FROM commute_logs")
            ).fetchall()
    finally:
        if own_session:
            db.close()

    if len(rows) < HOURLY_PROFILE_MIN_LOGS:
        return None

    records = []
    for row in rows:
        departure, travel = row[0], row[1]
        pair = f"{row[2]}->{row[3]}" if len(row) >= 4 else "default"
        try:
            if isinstance(departure, str) and ":" in departure:
                hour, minute = departure.strip().split(":")[:2]
                total = int(hour) * 60 + int(minute)
            else:
                total = int(departure)
            t_val = float(travel)
            if t_val > 0:
                records.append({"minute": total, "value": t_val, "route_key": pair})
        except (TypeError, ValueError):
            continue

    if len(records) < HOURLY_PROFILE_MIN_LOGS:
        return None

    working = pd.DataFrame(records)
    route_base = working.groupby("route_key")["value"].transform(
        lambda s: max(float(s.quantile(0.10)), 1.0)
    )
    working["value"] = working["value"] / route_base
    working["minute"] = (
        (working["minute"] / SLOT_STEP_MINUTES).round() * SLOT_STEP_MINUTES
    ).astype(int) % (24 * 60)

    n_rows = int(len(working))
    grouped = working.groupby("minute", as_index=False)["value"].mean()
    grouped = grouped.set_index("minute").reindex(range(0, 24 * 60, SLOT_STEP_MINUTES))
    grouped["value"] = grouped["value"].interpolate(limit_direction="both")
    values = grouped["value"].tolist()
    slots = _all_slots()
    return slots, _anchor_offpeak(slots, values, is_multiplier=True), n_rows


# ---------------------------------------------------------------------------
# Build / save / load + automatic change detection
# ---------------------------------------------------------------------------
def _write_profile(
    slots: list[int],
    multipliers: list[float],
    source: str,
    note: str,
    sample_count: int = 0,
) -> dict:
    os.makedirs(os.path.dirname(HOURLY_PROFILE_PATH), exist_ok=True)
    frame = pd.DataFrame(
        {
            "minute": slots,
            "time": [f"{m // 60:02d}:{m % 60:02d}" for m in slots],
            "hour": [round(m / 60.0, 2) for m in slots],
            "multiplier": [round(value, 4) for value in multipliers],
            "source": [source] * len(slots),
        }
    )
    frame.to_csv(HOURLY_PROFILE_PATH, index=False)

    meta = {
        "source": source,
        "note": note,
        "sample_count": sample_count,
        "traffic_real_sha256": _file_sha256(TRAFFIC_REAL_PATH),
        "path": HOURLY_PROFILE_PATH,
        "slots": len(slots),
        "step_minutes": SLOT_STEP_MINUTES,
        "min_multiplier": round(min(multipliers), 4),
        "max_multiplier": round(max(multipliers), 4),
        "baseline": "off-peak >= 1.0",
        "generated_at": datetime.utcnow().isoformat(timespec="seconds") + "Z",
    }
    with open(HOURLY_PROFILE_META_PATH, "w", encoding="utf-8") as handle:
        json.dump(meta, handle, indent=2)
    return meta


def build_and_save(db=None) -> dict:
    """Rebuild the profile using the best available source and save it."""
    global _PROFILE_CACHE, _PROFILE_MTIME

    result = _read_real_csv(TRAFFIC_REAL_PATH)
    if result is not None:
        slots, values, count = result
        meta = _write_profile(
            slots,
            values,
            SOURCE_REAL,
            f"Built from {count} real hourly rows in backend/data/traffic_real.csv.",
            sample_count=count,
        )
    else:
        result = _read_db_logs(db)
        if result is not None:
            slots, values, count = result
            meta = _write_profile(
                slots,
                values,
                SOURCE_USER,
                f"Built from {count} user-logged commutes in the commute_logs table.",
                sample_count=count,
            )
        else:
            slots, values = _assumed_profile()
            meta = _write_profile(
                slots,
                values,
                SOURCE_ASSUMED,
                (
                    "ASSUMED default curve: off-peak baseline >= 1.0, peaks 8-10 AM and 5-8 PM. "
                    "No traffic_real.csv and fewer than "
                    f"{HOURLY_PROFILE_MIN_LOGS} user-logged commutes."
                ),
                sample_count=0,
            )

    _PROFILE_CACHE = None
    _PROFILE_MTIME = None
    return meta


def sync_if_real_csv_changed(db=None) -> bool:
    current_hash = _file_sha256(TRAFFIC_REAL_PATH)
    if not os.path.exists(HOURLY_PROFILE_META_PATH):
        build_and_save(db)
        return True
    try:
        with open(HOURLY_PROFILE_META_PATH, "r", encoding="utf-8") as handle:
            meta = json.load(handle)
    except Exception:
        build_and_save(db)
        return True

    if meta.get("traffic_real_sha256") != current_hash:
        build_and_save(db)
        return True
    return False


def _read_profile_file() -> list[dict]:
    if not os.path.exists(HOURLY_PROFILE_PATH):
        build_and_save()
    frame = pd.read_csv(HOURLY_PROFILE_PATH)
    return frame.to_dict(orient="records")


def load_profile() -> list[dict]:
    global _PROFILE_CACHE, _PROFILE_MTIME

    sync_if_real_csv_changed()
    if not os.path.exists(HOURLY_PROFILE_PATH):
        build_and_save()

    mtime = os.path.getmtime(HOURLY_PROFILE_PATH)
    if _PROFILE_CACHE is None or _PROFILE_MTIME != mtime:
        _PROFILE_CACHE = _read_profile_file()
        _PROFILE_MTIME = mtime
    return _PROFILE_CACHE


def invalidate_cache() -> None:
    global _PROFILE_CACHE, _PROFILE_MTIME
    _PROFILE_CACHE = None
    _PROFILE_MTIME = None


def multiplier_for_minute(minute: int) -> float:
    """Return base hourly multiplier (>= 1.0) for the nearest 15-minute slot."""
    minute = int(minute) % (24 * 60)
    snapped = int(round(minute / SLOT_STEP_MINUTES)) * SLOT_STEP_MINUTES
    snapped %= 24 * 60
    profile = load_profile()
    for row in profile:
        if int(row["minute"]) == snapped:
            return max(1.0, float(row["multiplier"]))
    closest = min(profile, key=lambda r: abs(int(r["minute"]) - snapped))
    return max(1.0, float(closest["multiplier"]))


def multiplier_for_slot(
    minute: int,
    is_weekend: bool = False,
    direction: str = "general",
) -> float:
    """Apply direction (to_college / from_college) and weekend peak scaling."""
    base = multiplier_for_minute(minute)
    bump = max(0.0, base - 1.0)

    if is_weekend:
        bump *= float(BEST_TIME_FACTORS.get("weekend_peak_scale", 0.45))

    is_morning = (minute % (24 * 60)) < 12 * 60
    if direction == "to_college":
        factor = float(
            BEST_TIME_FACTORS.get(
                "direction_am_inbound_boost" if is_morning else "direction_pm_inbound_relief",
                1.12 if is_morning else 0.85,
            )
        )
        bump *= factor
    elif direction == "from_college":
        factor = float(
            BEST_TIME_FACTORS.get(
                "direction_am_outbound_relief" if is_morning else "direction_pm_outbound_boost",
                0.85 if is_morning else 1.15,
            )
        )
        bump *= factor

    return round(max(1.0, min(1.0 + bump, 2.5)), 4)


def profile_metadata() -> dict:
    sync_if_real_csv_changed()
    if not os.path.exists(HOURLY_PROFILE_META_PATH):
        build_and_save()
    with open(HOURLY_PROFILE_META_PATH, "r", encoding="utf-8") as handle:
        return json.load(handle)


def profile_source() -> str:
    return profile_metadata().get("source", SOURCE_ASSUMED)


def profile_source_label(source: Optional[str] = None) -> str:
    source = source or profile_source()
    if source == SOURCE_REAL:
        return "real hourly data"
    if source == SOURCE_USER:
        return "user-logged"
    return "assumed"


def profile_badge(source: Optional[str] = None) -> str:
    source = source or profile_source()
    if source == SOURCE_REAL:
        return "Real data"
    if source == SOURCE_USER:
        return "Estimate"
    return "Assumed"


def hourly_average_multiplier(hour: int) -> float:
    values = [
        multiplier_for_minute(hour * 60 + offset)
        for offset in (0, 15, 30, 45)
    ]
    return sum(values) / len(values)


if __name__ == "__main__":
    print(json.dumps(build_and_save(), indent=2))
