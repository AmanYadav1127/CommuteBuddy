"""Carpool matching endpoint."""

from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from ml.matching import find_matches
from models import User
from schemas import MatchResponse

router = APIRouter(prefix="/api", tags=["matches"])


@router.get("/matches", response_model=MatchResponse)
def get_matches(
    window: int = Query(default=20, ge=5, le=60),
    rain: bool = False,
    cross_college: bool = False,
    include_unverified: bool = False,
    origin: Optional[str] = Query(default=None),
    destination: Optional[str] = Query(default=None),
    date: Optional[str] = Query(default=None, pattern=r"^\d{4}-\d{2}-\d{2}$"),
    time: Optional[str] = Query(default=None, pattern=r"^\d{2}:\d{2}$"),
    posted_only: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    return find_matches(
        current_user,
        db,
        window_min=window,
        rain=rain,
        cross_college=cross_college,
        include_unverified=include_unverified,
        origin=origin,
        destination=destination,
        match_date=date,
        departure_time=time,
        posted_only=posted_only,
    )
