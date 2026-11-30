"""Hourly traffic profile used to scale the daily Kaggle model across the day.

The Kaggle dataset is DAILY only, so it cannot tell us how traffic changes
between 8 AM and 8 PM. This module builds a 15-minute multiplier profile from
the best available source, in this priority order:

1. ``backend/data/traffic_real.csv`` — real hourly rows added by the user.
   Expected columns: ``route_id, origin, destination, weekday, hour, travel_minutes``
   (also supports ``minute``/``time`` and ``multiplier``).
2. ``commute_logs`` rows in SQLite (user-logged commutes, >= 5 rows).
3. A clearly labelled ASSUMED default curve (peaks 8–10 AM and 5–8 PM).

Automatically detects changes to ``traffic_real.csv`` via file hash/mtime and
rebuilds ``backend/data/hourly_profile.csv`` + ``hourly_profile_meta.json``.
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
    HOURLY_PROFILE_META_PATH,
    HOURLY_PROFILE_MIN_LOGS,
    HOURLY_PROFILE_PATH,
    SLOT_STEP_MINUTES,
    TRAFFIC_REAL_PATH,
)

SOURCE_ASSUMED = "assumed"
SOURCE_USER = "user-logged"
SOURCE_REAL = "real"

# Minutes 06:00–21:00 are used to normalise the profile to a mean of 1.0.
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
# Assumed curve
# ---------------------------------------------------------------------------
def _assumed_raw_multiplier(minute: int) -> float:
    """Smooth default curve: low off-peak, morning peak 8-10 AM, evening peak 5-8 PM."""
    hour = minute / 60.0
    morning = 0.78 * math.exp(-((hour - 8.75) / 1.1) ** 2)
    evening = 0.84 * math.exp(-((hour - 18.25) / 1.25) ** 2)
    midday = 0.12 * math.exp(-((hour - 13.0) / 2.8) ** 2)
    return 0.72 + morning + evening + midday


def _all_slots() -> list[int]:
    return list(range(0, 24 * 60, SLOT_STEP_MINUTES))


def _normalise(slots: list[int], raw: list[float]) -> list[float]:
    """Scale values so the mean over 06:00–21:00 is exactly 1.0."""
    active = [
        value
        for minute, value in zip(slots, raw)
        if NORMALISE_START <= minute <= NORMALISE_END
    ]
    mean = sum(active) / len(active) if active else 1.0
    if mean <= 0:
        mean = 1.0
    return [max(value / mean, 0.05) for value in raw]


def _assumed_profile() -> tuple[list[int], list[float]]:
    slots = _all_slots()
    raw = [_assumed_raw_multiplier(minute) for minute in slots]
    return slots, _normalise(slots, raw)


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

    # Normalise each route by its own mean before aggregating across routes
    if value_column != columns.get("multiplier"):
        route_means = working.groupby("route_key")["value"].transform("mean")
        working["value"] = working["value"] / route_means.replace(0, 1.0)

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
    return slots, _normalise(slots, values), n_rows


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
    route_means = working.groupby("route_key")["value"].transform("mean")
    working["value"] = working["value"] / route_means.replace(0, 1.0)
    working["minute"] = (
        (working["minute"] / SLOT_STEP_MINUTES).round() * SLOT_STEP_MINUTES
    ).astype(int) % (24 * 60)

    n_rows = int(len(working))
    grouped = working.groupby("minute", as_index=False)["value"].mean()
    grouped = grouped.set_index("minute").reindex(range(0, 24 * 60, SLOT_STEP_MINUTES))
    grouped["value"] = grouped["value"].interpolate(limit_direction="both")
    values = grouped["value"].tolist()
    slots = _all_slots()
    return slots, _normalise(slots, values), n_rows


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
        "normalised_window": "06:00-21:00 mean = 1.0",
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
                    "ASSUMED default curve: peaks 8-10 AM and 5-8 PM. "
                    "No traffic_real.csv and fewer than "
                    f"{HOURLY_PROFILE_MIN_LOGS} user-logged commutes."
                ),
                sample_count=0,
            )

    _PROFILE_CACHE = None
    _PROFILE_MTIME = None
    return meta


def sync_if_real_csv_changed(db=None) -> bool:
    """Automatically rebuild if traffic_real.csv appeared, changed, or was removed."""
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
    """Load the saved profile, rebuilding if missing or traffic_real.csv changed."""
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
    """Return the multiplier for the nearest 15-minute slot."""
    minute = int(minute) % (24 * 60)
    snapped = int(round(minute / SLOT_STEP_MINUTES)) * SLOT_STEP_MINUTES
    snapped %= 24 * 60
    profile = load_profile()
    for row in profile:
        if int(row["minute"]) == snapped:
            return float(row["multiplier"])
    closest = min(profile, key=lambda r: abs(int(r["minute"]) - snapped))
    return float(closest["multiplier"])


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
        return "Real data (traffic_real.csv)"
    if source == SOURCE_USER:
        return "User-logged commutes"
    return "Assumed curve"


def profile_badge(source: Optional[str] = None) -> str:
    source = source or profile_source()
    if source == SOURCE_REAL:
        return "Real data"
    if source == SOURCE_USER:
        return "Estimate"
    return "Assumed"


def hourly_average_multiplier(hour: int) -> float:
    """Average multiplier across the four 15-minute slots in an hour."""
    values = [
        multiplier_for_minute(hour * 60 + offset)
        for offset in (0, 15, 30, 45)
    ]
    return sum(values) / len(values)


if __name__ == "__main__":
    print(json.dumps(build_and_save(), indent=2))
