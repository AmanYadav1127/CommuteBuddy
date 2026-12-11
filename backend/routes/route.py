"""Route planner comparison endpoint (multi-college aware)."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from auth import get_optional_current_user
from database import get_db
from distance import get_road_geometry
from ml.predict import default_weekday
from models import User
from schemas import RouteCompareRequest, RouteCompareResponse
from services import build_route_options

router = APIRouter(prefix="/api/route", tags=["route"])


@router.post("/compare", response_model=RouteCompareResponse)
def compare_routes(
    payload: RouteCompareRequest,
    current_user: Optional[User] = Depends(get_optional_current_user),
    db: Session = Depends(get_db),
):
    if (
        payload.destination_area
        and payload.home_area.strip().lower() == payload.destination_area.strip().lower()
    ):
        raise HTTPException(
            status_code=400, detail="Origin and destination cannot be the same."
        )
    weekday = payload.weekday if payload.weekday is not None else default_weekday()
    college_id = payload.college_id or (current_user.college_id if current_user else None)
    try:
        result = build_route_options(
            db,
            home_area_name=payload.home_area,
            departure_time=payload.departure_time,
            weekday=weekday,
            rain=payload.rain,
            destination_area_name=payload.destination_area,
            college_id=college_id,
        )
    except ValueError as exc:
        raise HTTPException(status_code=404, detail=str(exc))
    if (
        payload.destination_area
        and result["home_area"].strip().lower() == result["destination_area"].strip().lower()
    ):
        raise HTTPException(
            status_code=400, detail="Origin and destination cannot be the same."
        )
    return result


@router.get("/geometry")
def route_geometry(
    lat1: float = Query(ge=-90, le=90),
    lng1: float = Query(ge=-180, le=180),
    lat2: float = Query(ge=-90, le=90),
    lng2: float = Query(ge=-180, le=180),
):
    return get_road_geometry(lat1, lng1, lat2, lng2)
