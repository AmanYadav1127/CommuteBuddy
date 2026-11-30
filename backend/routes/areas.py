"""Area, college, and config-transparency endpoints."""

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from config import COLLEGE, get_config_summary
from database import get_db
from models import Area
from schemas import AreaOut

router = APIRouter(prefix="/api", tags=["areas"])


@router.get("/areas", response_model=list[AreaOut])
def list_areas(db: Session = Depends(get_db)):
    return db.query(Area).order_by(Area.name).all()


@router.get("/college")
def college_info():
    return COLLEGE


@router.get("/config/meta")
def config_meta():
    """Return all config metadata (sources, badges, last_verified) for UI transparency."""
    return get_config_summary()
