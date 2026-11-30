"""Area, college, and config-transparency endpoints (multi-college aware)."""

from collections import Counter
from typing import Optional

from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from auth import get_optional_current_user
from config import get_config_summary
from database import get_db
from models import Area, User
from schemas import AreaOut
from serializers import college_to_out
from services import resolve_college

router = APIRouter(prefix="/api", tags=["areas"])


@router.get("/areas", response_model=list[AreaOut])
def list_areas(db: Session = Depends(get_db)):
    return db.query(Area).order_by(Area.name).all()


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
