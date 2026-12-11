"""Area, college, live Bengaluru place/pincode search, and config endpoints."""

from collections import Counter
import json
import re
import time
from typing import Optional
import urllib.parse
import urllib.request

from fastapi import APIRouter, Depends, HTTPException, Query, Request
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from auth import get_optional_current_user
from config import get_areas_config, get_config_summary
from database import get_db
from models import Area, College, User
from schemas import AreaOut
from security import client_ip, rate_limiter
from serializers import college_to_out
from services import resolve_college

router = APIRouter(prefix="/api", tags=["areas"])

# Simple in-memory cache for free India Post & OSM Nominatim lookups (TTL 1 hour)
_SEARCH_CACHE: dict[str, tuple[float, list[dict]]] = {}
_CACHE_TTL_SECONDS = 3600


class AreaSearchResult(BaseModel):
    name: str
    lat: float
    lng: float
    corridor: Optional[str] = None
    pincode: Optional[str] = None
    source: str = "local"


class EnsureAreaPayload(BaseModel):
    name: str = Field(min_length=2, max_length=140)
    lat: float = Field(ge=12.4, le=13.7)
    lng: float = Field(ge=77.1, le=78.1)
    corridor: Optional[str] = Field(default=None, max_length=100)
    has_metro: bool = False


def _fetch_json(url: str, timeout: float = 4.0):
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": "CommuteBuddy/1.0 (Bengaluru Student Commute App)",
            "Accept": "application/json",
        },
    )
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return json.loads(resp.read().decode("utf-8", errors="ignore"))


def _search_indiapost_pincode(pincode: str) -> list[dict]:
    try:
        data = _fetch_json(f"https://api.postalpincode.in/pincode/{pincode}")
        if not isinstance(data, list) or not data:
            return []
        offices = data[0].get("PostOffice") or []
        results: list[dict] = []
        seen: set[str] = set()
        for po in offices:
            name = (po.get("Name") or "").strip()
            district = (po.get("District") or "").strip()
            block = (po.get("Block") or "").strip()
            if not name:
                continue
            label = f"{name} ({pincode})" if pincode not in name else name
            if label.lower() in seen:
                continue
            seen.add(label.lower())
            results.append(
                {
                    "name": label,
                    "lat": 12.9716,
                    "lng": 77.5946,
                    "corridor": block or district or "Bengaluru",
                    "pincode": pincode,
                    "source": "indiapost",
                }
            )
        return results
    except Exception:
        return []


def _search_nominatim(query: str) -> list[dict]:
    try:
        encoded = urllib.parse.quote(f"{query}, Bengaluru, Karnataka, India")
        url = (
            f"https://nominatim.openstreetmap.org/search?q={encoded}"
            "&format=jsonv2&addressdetails=1&limit=10&countrycodes=in"
            "&viewbox=77.25,13.45,77.90,12.65&bounded=1"
        )
        rows = _fetch_json(url)
        if not isinstance(rows, list):
            return []
        results: list[dict] = []
        seen: set[str] = set()
        for r in rows:
            lat = float(r.get("lat", 0))
            lng = float(r.get("lon", 0))
            if not lat or not lng:
                continue
            addr = r.get("address") or {}
            primary = (
                r.get("name")
                or addr.get("suburb")
                or addr.get("neighbourhood")
                or addr.get("city_district")
                or addr.get("town")
                or addr.get("village")
                or (r.get("display_name") or "").split(",")[0]
            ).strip()
            if not primary:
                continue
            sub = (
                addr.get("suburb")
                or addr.get("city_district")
                or addr.get("city")
                or addr.get("county")
                or "Bengaluru"
            ).strip()
            label = primary if primary.lower() == sub.lower() else f"{primary}, {sub}"
            if label.lower() in seen:
                continue
            seen.add(label.lower())
            results.append(
                {
                    "name": label[:120],
                    "lat": round(lat, 6),
                    "lng": round(lng, 6),
                    "corridor": sub[:80],
                    "pincode": addr.get("postcode"),
                    "source": "osm",
                }
            )
        return results
    except Exception:
        return []


@router.get("/areas", response_model=list[AreaOut])
def list_areas(db: Session = Depends(get_db)):
    cfg = get_areas_config()
    meta_by_name = {
        a["name"]: {
            "pincode": a.get("pincode"),
            "aliases": list(a.get("aliases") or []),
        }
        for a in cfg.get("areas", [])
    }
    rows = db.query(Area).order_by(Area.name).all()
    out: list[AreaOut] = []
    for r in rows:
        meta = meta_by_name.get(r.name, {})
        out.append(
            AreaOut(
                id=r.id,
                name=r.name,
                lat=r.lat,
                lng=r.lng,
                corridor=r.corridor,
                has_metro=bool(r.has_metro),
                pincode=meta.get("pincode"),
                aliases=meta.get("aliases", []),
            )
        )
    return out


@router.get("/areas/search", response_model=list[AreaSearchResult])
def search_areas(
    q: str = Query(..., min_length=1, max_length=100),
    db: Session = Depends(get_db),
):
    """Search local Bengaluru areas + live India Post pincode API + OSM Nominatim."""
    needle = q.strip().lower()
    cfg = get_areas_config()
    meta_by_name = {
        a["name"]: {
            "pincode": a.get("pincode"),
            "aliases": list(a.get("aliases") or []),
        }
        for a in cfg.get("areas", [])
    }

    local_matches: list[dict] = []
    seen: set[str] = set()
    for r in db.query(Area).order_by(Area.name).all():
        meta = meta_by_name.get(r.name, {})
        hay = " ".join(
            [r.name, meta.get("pincode") or "", r.corridor or "", *meta.get("aliases", [])]
        ).lower()
        if needle in hay:
            seen.add(r.name.lower())
            local_matches.append(
                {
                    "name": r.name,
                    "lat": r.lat,
                    "lng": r.lng,
                    "corridor": r.corridor,
                    "pincode": meta.get("pincode"),
                    "source": "local",
                }
            )

    if len(needle) < 2:
        return [AreaSearchResult(**m) for m in local_matches[:15]]

    # Also match Bengaluru colleges by name, short_name, area, or city
    for col in db.query(College).order_by(College.name).all():
        col_hay = " ".join(
            [col.name or "", col.short_name or "", col.area or "", col.city or ""]
        ).lower()
        if needle in col_hay and col.name.lower() not in seen:
            seen.add(col.name.lower())
            local_matches.append(
                {
                    "name": col.name,
                    "lat": float(col.lat),
                    "lng": float(col.lng),
                    "corridor": f"{col.short_name} · Campus",
                    "pincode": None,
                    "source": "college",
                }
            )

    # Check cache for live external results
    now = time.time()
    cached = _SEARCH_CACHE.get(needle)
    if cached and (now - cached[0]) < _CACHE_TTL_SECONDS:
        live_results = cached[1]
    else:
        live_results: list[dict] = []
        if re.fullmatch(r"\d{6}", needle):
            po_rows = _search_indiapost_pincode(needle)
            osm_rows = _search_nominatim(needle)
            # Enrich India Post rows with OSM coordinates if available
            if osm_rows and po_rows:
                base_lat, base_lng = osm_rows[0]["lat"], osm_rows[0]["lng"]
                for p in po_rows:
                    p["lat"] = base_lat
                    p["lng"] = base_lng
            live_results = po_rows + osm_rows
        elif needle.isdigit():
            if len(needle) >= 3 and len(local_matches) < 6:
                live_results = _search_nominatim(f"Bengaluru {needle}")
        else:
            live_results = _search_nominatim(q.strip())

        _SEARCH_CACHE[needle] = (now, live_results)

    combined = list(local_matches)
    for item in live_results:
        key = item["name"].lower()
        if key not in seen:
            seen.add(key)
            combined.append(item)

    return [AreaSearchResult(**m) for m in combined[:18]]


@router.post("/areas/ensure", response_model=AreaOut)
def ensure_area(
    payload: EnsureAreaPayload,
    request: Request,
    db: Session = Depends(get_db),
):
    """Save a live-selected Bengaluru place/pincode into `areas` if not present yet."""
    rate_limiter.check("ensure_area_ip", client_ip(request), limit=30, window_seconds=900)
    clean_name = payload.name.replace("\x00", "").strip()
    if len(clean_name) < 2:
        raise HTTPException(status_code=400, detail="Area name is too short")
    existing = db.query(Area).filter(Area.name.ilike(clean_name)).first()
    if existing:
        return existing
    row = Area(
        name=clean_name,
        lat=payload.lat,
        lng=payload.lng,
        corridor=(payload.corridor or "Bengaluru").strip()[:100],
        has_metro=payload.has_metro,
    )
    db.add(row)
    db.commit()
    db.refresh(row)
    return row


@router.get("/college")
def college_info(
    college_id: Optional[int] = Query(default=None),
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    cid = college_id or (current_user.college_id if current_user else None)
    col = resolve_college(db, cid)
    rows = db.query(User.home_area).filter(User.college_id == col.id).all()
    common = [a for a, _ in Counter(r[0] for r in rows if r[0]).most_common(6)]
    count = db.query(User).filter(User.college_id == col.id).count()
    return college_to_out(col, student_count=count, common_areas=common)


@router.get("/config/meta")
def config_meta():
    return get_config_summary()
