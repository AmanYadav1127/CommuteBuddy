"""Small shared helpers (distance maths, time parsing, USN parsing, anonymisation)."""

import math
import re
from datetime import date
from typing import Optional, Tuple

from config import ROAD_FACTOR, get_college, get_email_domains_config

EARTH_RADIUS_KM = 6371.0

# Matches VTU USN format like 1MV24IS013 (case-insensitive)
USN_PATTERN = re.compile(r"^(\d)([a-z]{2})(\d{2})([a-z]{2,4})(\d{2,4})$", re.IGNORECASE)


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
    """Estimate current VTU semester (1-8) from admission year and today's date."""
    ref = today or date.today()
    years_elapsed = ref.year - admission_year
    if years_elapsed < 0:
        return 1
    # Academic year starts ~August: Aug-Dec -> odd sem, Jan-Jul -> even sem
    if ref.month >= 8:
        sem = years_elapsed * 2 + 1
    else:
        sem = years_elapsed * 2
    return max(1, min(8, sem))


def parse_email_and_usn(email: str, today: Optional[date] = None) -> dict:
    """Inspect an email address against allowed college domains and parse VTU USN.

    Example: 1MV24IS013@mvit.com ->
      is_college_email=True, college='Sir M Visvesvaraya Institute of Technology (Sir MVIT)',
      usn='1MV24IS013', college_code='MV', admission_year=2024, branch='IS',
      roll='013', estimated_semester=5 (as of Dec 2026)
    """
    cleaned = email.strip().lower()
    if "@" not in cleaned:
        return {
            "email": cleaned,
            "is_college_email": False,
            "domain": "",
            "college": None,
            "usn": None,
            "college_code": None,
            "admission_year": None,
            "branch": None,
            "roll": None,
            "estimated_semester": None,
        }

    local_part, domain = cleaned.split("@", 1)
    domains_cfg = get_email_domains_config()
    allowed = [d.strip().lower() for d in domains_cfg.get("domains", [])]
    expected_code = str(domains_cfg.get("usn_college_code", "MV")).upper()
    is_college = domain in allowed
    college_obj = get_college(domains_cfg.get("college_id", "mvit"))

    usn_data = {
        "usn": None,
        "college_code": None,
        "admission_year": None,
        "branch": None,
        "roll": None,
        "estimated_semester": None,
    }

    match = USN_PATTERN.match(local_part)
    if match:
        _, code, yy, branch, roll = match.groups()
        code_up = code.upper()
        if not is_college or code_up == expected_code:
            year = 2000 + int(yy)
            usn_data = {
                "usn": local_part.upper(),
                "college_code": code_up,
                "admission_year": year,
                "branch": branch.upper(),
                "roll": roll,
                "estimated_semester": estimate_semester(year, today=today),
            }

    return {
        "email": cleaned,
        "domain": domain,
        "is_college_email": is_college,
        "college": college_obj["name"] if is_college else None,
        **usn_data,
    }
