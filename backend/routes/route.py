"""Route planner comparison endpoint (multi-college aware)."""

from typing import Optional

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import get_optional_current_user
from database import get_db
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
    return result
