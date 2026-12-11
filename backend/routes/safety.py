"""Safety endpoints: block and report users."""

from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session

from auth import get_current_user
from database import get_db
from models import Chat, User, UserBlock, UserReport
from routes.chat import sync_chat_state
from schemas import BlockRequest, ReportRequest
from utils import display_name

router = APIRouter(prefix="/api/safety", tags=["safety"])


@router.post("/block")
def block_user(
    payload: BlockRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot block yourself")
    target = db.get(User, payload.user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Student not found")

    existing = (
        db.query(UserBlock)
        .filter(
            UserBlock.blocker_id == current_user.id,
            UserBlock.blocked_user_id == payload.user_id,
        )
        .first()
    )
    if not existing:
        db.add(
            UserBlock(
                blocker_id=current_user.id,
                blocked_user_id=payload.user_id,
            )
        )
    shared_chats = (
        db.query(Chat)
        .filter(
            ((Chat.publisher_id == current_user.id) & (Chat.rider_id == payload.user_id))
            | ((Chat.publisher_id == payload.user_id) & (Chat.rider_id == current_user.id))
        )
        .all()
    )
    for c in shared_chats:
        sync_chat_state(c, db)
    db.commit()
    return {"status": "blocked", "user_id": payload.user_id}


@router.delete("/block/{user_id}")
def unblock_user(
    user_id: int,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    db.query(UserBlock).filter(
        UserBlock.blocker_id == current_user.id,
        UserBlock.blocked_user_id == user_id,
    ).delete()
    db.commit()
    return {"status": "unblocked", "user_id": user_id}


@router.get("/blocked")
def list_blocked(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rows = (
        db.query(UserBlock)
        .filter(UserBlock.blocker_id == current_user.id)
        .order_by(UserBlock.created_at.desc())
        .all()
    )
    items = []
    for row in rows:
        u = db.get(User, row.blocked_user_id)
        if u:
            items.append(
                {
                    "user_id": u.id,
                    "display_name": display_name(u.name),
                    "home_area": u.home_area,
                    "created_at": row.created_at,
                }
            )
    return {"blocked": items}


@router.post("/report", status_code=201)
def report_user(
    payload: ReportRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if payload.user_id == current_user.id:
        raise HTTPException(status_code=400, detail="You cannot report yourself")
    target = db.get(User, payload.user_id)
    if target is None:
        raise HTTPException(status_code=404, detail="Student not found")

    report = UserReport(
        reporter_id=current_user.id,
        reported_user_id=payload.user_id,
        reason=payload.reason.strip(),
        details=payload.details.strip() if payload.details else None,
    )
    db.add(report)
    db.commit()
    db.refresh(report)
    print(
        f"[SAFETY REPORT] #{report.id}: user {current_user.id} reported user "
        f"{payload.user_id} ({payload.reason})"
    )
    return {"status": "reported", "id": report.id}
