"""
Safe, idempotent migration script adding single-day and repeating ride date columns.

- Backs up commutebuddy.db (when using SQLite) before altering schema
- Adds `is_recurring`, `ride_date`, `start_date`, `end_date`, `excluded_dates` on `trips`
- Adds `ride_date` on `carpool_requests`
- Keeps all existing rides and treats legacy rides as single-day rides on their saved date

Usage:
    cd backend
    ./venv/bin/python migrate_ride_dates.py
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from datetime import date
from typing import Optional

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import inspect, text

import models  # noqa: F401
from config import DB_PATH
from database import Base, SessionLocal, engine


def _backup_sqlite(db_path: str, is_sqlite: bool) -> Optional[str]:
    if not is_sqlite or not db_path or not os.path.exists(db_path):
        return None
    backup_path = db_path + ".pre_ridedates.bak"
    if not os.path.exists(backup_path):
        shutil.copy2(db_path, backup_path)
    return backup_path


def _ensure_column(conn, table: str, column: str, sql_type: str) -> bool:
    inspector = inspect(conn)
    if table not in inspector.get_table_names():
        return False
    cols = {c["name"] for c in inspector.get_columns(table)}
    if column in cols:
        return False
    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {sql_type}"))
    return True


def run_ride_dates_migration() -> dict:
    dialect = engine.dialect.name
    is_sqlite = dialect == "sqlite"
    backup = _backup_sqlite(DB_PATH, is_sqlite=is_sqlite)
    Base.metadata.create_all(bind=engine)

    added_columns = []
    with engine.begin() as conn:
        bool_type = "BOOLEAN DEFAULT FALSE" if dialect == "postgresql" else "BOOLEAN DEFAULT 0"
        str16 = "VARCHAR(16)" if dialect == "postgresql" else "TEXT"
        text_empty = "TEXT DEFAULT ''"

        specs = [
            ("trips", "is_recurring", bool_type),
            ("trips", "ride_date", str16),
            ("trips", "start_date", str16),
            ("trips", "end_date", str16),
            ("trips", "excluded_dates", text_empty),
            ("carpool_requests", "ride_date", str16),
        ]
        for table, col, sql_type in specs:
            if _ensure_column(conn, table, col, sql_type):
                added_columns.append(f"{table}.{col}")

    db = SessionLocal()
    trips_updated = 0
    reqs_updated = 0
    try:
        from datetime import timedelta
        from models import CarpoolRequest, Trip, User

        today_obj = date.today()
        today_iso = today_obj.isoformat()
        end_90_iso = (today_obj + timedelta(days=90)).isoformat()
        demo_user_ids = {u.id for u in db.query(User).filter(User.is_demo == True).all()}
        trips_by_id = {}
        for t in db.query(Trip).all():
            trips_by_id[t.id] = t
            changed = False
            if t.user_id in demo_user_ids and not t.is_recurring and t.ride_date and t.ride_date < today_iso:
                t.is_recurring = True
                t.start_date = t.ride_date
                t.end_date = end_90_iso
                t.ride_date = None
                changed = True
            if t.is_recurring is None:
                t.is_recurring = False
                changed = True
            if not t.is_recurring and not t.ride_date:
                t.ride_date = (
                    t.created_at.strftime("%Y-%m-%d") if t.created_at else today_iso
                )
                changed = True
            if t.excluded_dates is None:
                t.excluded_dates = ""
                changed = True
            if changed:
                trips_updated += 1

        for r in db.query(CarpoolRequest).filter(CarpoolRequest.ride_date == None).all():
            linked = trips_by_id.get(r.trip_id) if r.trip_id else None
            if linked and linked.ride_date:
                r.ride_date = linked.ride_date
            elif r.created_at:
                r.ride_date = r.created_at.strftime("%Y-%m-%d")
            else:
                r.ride_date = today_iso
            reqs_updated += 1

        db.commit()
    finally:
        db.close()

    return {
        "backup": backup,
        "added_columns": added_columns,
        "trips_backfilled": trips_updated,
        "requests_backfilled": reqs_updated,
    }


if __name__ == "__main__":
    out = run_ride_dates_migration()
    print("[migrate_ride_dates] Complete:")
    print(json.dumps(out, indent=2))
