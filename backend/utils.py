"""Shared helpers (distance maths, time parsing, multi-college USN parsing, anonymisation)."""

import json
import math
import re
from datetime import date
from typing import Optional, Tuple

from config import ROAD_FACTOR

EARTH_RADIUS_KM = 6371.0

# Generic VTU-style USN pattern: e.g. 1MV24IS013, 1RV23CS045, 1BM22EC012
GENERIC_USN_PATTERN = re.compile(
    r"^[1-4]([A-Z]{2})(\d{2})([A-Z]{2,3})(\d{3})$", re.IGNORECASE
)


def haversine_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Great-circle distance between two points in kilometres."""
    dlat = math.radians(lat2 - lat1)
    dlng = math.radians(lng2 - lng1)
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(math.radians(lat1))
        * math.cos(math.radians(lat2))
        * math.sin(dlng / 2) ** 2
    )
    return 2 * EARTH_RADIUS_KM * math.asin(math.sqrt(a))


def road_distance_km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Straight-line distance multiplied by a road-factor (fallback)."""
    return round(max(haversine_km(lat1, lng1, lat2, lng2) * ROAD_FACTOR, 1.0), 2)


def parse_hhmm(value: str) -> Tuple[int, int]:
    """Parse '08:30' -> (8, 30). Falls back to 08:30 on bad input."""
    try:
        hour, minute = value.strip().split(":")
        h, m = int(hour), int(minute)
        if 0 <= h <= 23 and 0 <= m <= 59:
            return h, m
    except (ValueError, AttributeError):
        pass
    return 8, 30


def minutes_since_midnight(value: str) -> int:
    h, m = parse_hhmm(value)
    return h * 60 + m


def minutes_to_hhmm(total_minutes: float) -> str:
    total = int(round(total_minutes)) % (24 * 60)
    return f"{total // 60:02d}:{total % 60:02d}"


def slot_label(total_minutes: int) -> str:
    return minutes_to_hhmm(total_minutes)


def display_name(full_name: str) -> str:
    """Anonymise a name: 'Aarav Sharma' -> 'Aarav S.'."""
    parts = full_name.strip().split()
    if len(parts) == 1:
        return parts[0]
    return f"{parts[0]} {parts[-1][0]}."


def mask_phone(phone: Optional[str], visible: bool) -> Optional[str]:
    if not phone:
        return None
    if visible:
        return phone
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) < 4:
        return "••••"
    return f"••••••{digits[-4:]}"


def estimate_semester(admission_year: int, today: Optional[date] = None) -> int:
    """Estimate current semester (1-8) from admission year and today's date."""
    ref = today or date.today()
    years_elapsed = ref.year - admission_year
    if years_elapsed < 0:
        return 1
    if ref.month >= 8:
        sem = years_elapsed * 2 + 1
    else:
        sem = years_elapsed * 2
    return max(1, min(8, sem))


def _match_college_domain(domain: str, college_domains: list[str]) -> bool:
    """Match exact domain or subdomain (e.g. cs.rvce.edu.in matches rvce.edu.in)."""
    d = domain.strip().lower()
    for allowed in college_domains:
        a = str(allowed).strip().lower()
        if not a:
            continue
        if d == a or d.endswith("." + a):
            return True
    return False


def _extract_usn(local_part: str, college_obj=None, today: Optional[date] = None) -> dict:
    empty = {
        "usn": None,
        "college_code": None,
        "admission_year": None,
        "branch": None,
        "roll": None,
        "estimated_semester": None,
    }
    raw = local_part.strip()
    if not raw:
        return empty

    pattern = None
    if college_obj is not None and getattr(college_obj, "usn_pattern", None):
        try:
            pattern = re.compile(college_obj.usn_pattern, re.IGNORECASE)
        except re.error:
            pattern = None

    m = pattern.match(raw) if pattern else None
    if m:
        groups = m.groups()
        if len(groups) == 3:
            yy, branch, roll = groups
            code = (getattr(college_obj, "usn_code", None) or "").upper() or None
        elif len(groups) >= 4:
            code, yy, branch, roll = groups[0].upper(), groups[1], groups[2], groups[3]
        else:
            return empty
    else:
        gm = GENERIC_USN_PATTERN.match(raw)
        if not gm:
            return empty
        code, yy, branch, roll = gm.groups()
        code = code.upper()
        # If college specifies a usn_code, verify it matches when matched by domain
        if college_obj is not None and getattr(college_obj, "usn_code", None):
            if code != str(college_obj.usn_code).upper():
                return empty

    year = 2000 + int(yy)
    return {
        "usn": raw.upper(),
        "college_code": code,
        "admission_year": year,
        "branch": branch.upper(),
        "roll": roll,
        "estimated_semester": estimate_semester(year, today=today),
    }


def parse_email_and_usn(email: str, db=None, today: Optional[date] = None) -> dict:
    """Detect college from email domain (active Colleges table) and parse USN."""
    cleaned = email.strip().lower()
    if "@" not in cleaned:
        return {
            "email": cleaned,
            "domain": "",
            "is_college_email": False,
            "college_id": None,
            "college": None,
            "college_short_name": None,
            "usn": None,
            "college_code": None,
            "admission_year": None,
            "branch": None,
            "roll": None,
            "estimated_semester": None,
        }

    local_part, domain = cleaned.split("@", 1)

    from database import SessionLocal
    from models import College

    own_db = db is None
    if own_db:
        db = SessionLocal()

    matched_college = None
    try:
        active_colleges = db.query(College).filter(College.is_active == True).all()
        for col in active_colleges:
            try:
                domains = json.loads(col.email_domains or "[]")
            except Exception:
                domains = []
            if _match_college_domain(domain, domains):
                matched_college = col
                break
    finally:
        if own_db:
            db.close()

    usn_data = _extract_usn(local_part, college_obj=matched_college, today=today)

    return {
        "email": cleaned,
        "domain": domain,
        "is_college_email": matched_college is not None,
        "college_id": matched_college.id if matched_college else None,
        "college": matched_college.name if matched_college else None,
        "college_short_name": matched_college.short_name if matched_college else None,
        **usn_data,
    }
