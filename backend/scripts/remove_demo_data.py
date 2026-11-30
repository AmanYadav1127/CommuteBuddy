"""
Remove all is_demo users (and their trips, requests, logs, blocks, reports)
so the database is clean for live deployment.

Usage:
    cd backend
    ./venv/bin/python scripts/remove_demo_data.py
"""

import os
import sys

sys.path.append(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

import models  # noqa: F401
from database import SessionLocal
from models import CarpoolRequest, CommuteLog, Trip, User, UserBlock, UserReport


def remove_demo_data() -> int:
    db = SessionLocal()
    try:
        demo_users = db.query(User).filter(User.is_demo == True).all()
        demo_ids = [u.id for u in demo_users]
        if not demo_ids:
            print("[clean] No is_demo users found.")
            return 0

        db.query(CarpoolRequest).filter(
            (CarpoolRequest.from_user_id.in_(demo_ids))
            | (CarpoolRequest.to_user_id.in_(demo_ids))
        ).delete(synchronize_session=False)
        db.query(Trip).filter(Trip.user_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(CommuteLog).filter(CommuteLog.user_id.in_(demo_ids)).delete(synchronize_session=False)
        db.query(UserBlock).filter(
            (UserBlock.blocker_id.in_(demo_ids))
            | (UserBlock.blocked_user_id.in_(demo_ids))
        ).delete(synchronize_session=False)
        db.query(UserReport).filter(
            (UserReport.reporter_id.in_(demo_ids))
            | (UserReport.reported_user_id.in_(demo_ids))
        ).delete(synchronize_session=False)
        db.query(User).filter(User.id.in_(demo_ids)).delete(synchronize_session=False)
        db.commit()
        print(f"[clean] Removed {len(demo_ids)} demo users and their associated records.")
        return len(demo_ids)
    finally:
        db.close()


if __name__ == "__main__":
    remove_demo_data()
