"""
Safe, idempotent migration creating `chats` and `chat_messages` tables.

- Creates a SQLite backup (`.pre_chat.bak`) when using SQLite
- Creates `chats` and `chat_messages` tables cleanly without modifying existing rows
- Also creates chats for any already-accepted carpool requests so existing accepted
  carpools immediately have a working chat without touching prior records

Usage:
    cd backend
    ./venv/bin/python migrate_chat.py
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from typing import Optional

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

import models  # noqa: F401
from config import DB_PATH
from database import Base, SessionLocal, engine


def _backup_sqlite(db_path: str, is_sqlite: bool) -> Optional[str]:
    if not is_sqlite or not db_path or not os.path.exists(db_path):
        return None
    backup_path = db_path + ".pre_chat.bak"
    if not os.path.exists(backup_path):
        shutil.copy2(db_path, backup_path)
    return backup_path


def run_chat_migration(target_engine=None) -> dict:
    eng = target_engine or engine
    is_sqlite = eng.dialect.name == "sqlite"
    backup = _backup_sqlite(DB_PATH, is_sqlite=is_sqlite)
    Base.metadata.create_all(bind=eng)

    db = SessionLocal() if target_engine is None else SessionLocal(bind=eng)
    created_chats = 0
    try:
        from models import CarpoolRequest, Chat, Trip
        from schedule_utils import next_occurrence_for_trip

        accepted = (
            db.query(CarpoolRequest)
            .filter(CarpoolRequest.status == "accepted")
            .order_by(CarpoolRequest.id.asc())
            .all()
        )
        for req in accepted:
            trip = db.get(Trip, req.trip_id) if req.trip_id else None
            if trip is None:
                trip = (
                    db.query(Trip)
                    .filter(Trip.user_id == req.to_user_id)
                    .order_by(Trip.id.desc())
                    .first()
                )
            ride_id = trip.id if trip else None
            is_rec = bool(getattr(trip, "is_recurring", False)) if trip else False
            r_date = req.ride_date or (
                next_occurrence_for_trip(trip) if trip else None
            )

            existing_q = db.query(Chat).filter(
                Chat.publisher_id == req.to_user_id,
                Chat.rider_id == req.from_user_id,
            )
            if ride_id is not None:
                existing_q = existing_q.filter(Chat.ride_id == ride_id)
            else:
                existing_q = existing_q.filter(Chat.ride_id == None)

            if not is_rec and r_date:
                existing_q = existing_q.filter(Chat.ride_date == r_date)

            chat = existing_q.first()
            if chat is None:
                chat = Chat(
                    ride_id=ride_id,
                    publisher_id=req.to_user_id,
                    rider_id=req.from_user_id,
                    college_id=req.college_id,
                    ride_date=r_date,
                    accepted_dates=r_date or "",
                    is_recurring=is_rec,
                    status="active",
                )
                db.add(chat)
                created_chats += 1
            elif r_date:
                existing_dates = {
                    d.strip()
                    for d in (chat.accepted_dates or "").split(",")
                    if d.strip()
                }
                if r_date not in existing_dates:
                    existing_dates.add(r_date)
                    chat.accepted_dates = ",".join(sorted(existing_dates))
        db.commit()
    finally:
        db.close()

    return {
        "backup": backup,
        "backfilled_chats": created_chats,
    }


if __name__ == "__main__":
    res = run_chat_migration()
    print("[migrate_chat] Complete:")
    print(json.dumps(res, indent=2))
