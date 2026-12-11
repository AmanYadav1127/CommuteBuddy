"""
Safe, idempotent migration script for the reporting, warnings, and banning system.

- Backs up SQLite database (`.pre_reports.bak`) when running on SQLite
- Safely adds new columns on `user_reports` (`source_type`, `trip_id`, `chat_id`,
  `status`, `reviewed_by_admin_id`, `reviewed_at`, `admin_note`, `reset_by_unban_at`)
- Creates `user_statuses`, `user_warnings`, `admin_actions`, and `user_notices`
- Keeps all existing data intact and ensures every existing user has a `user_statuses` row

Usage:
    cd backend
    ./venv/bin/python migrate_reports.py
"""

from __future__ import annotations

import json
import os
import shutil
import sys
from typing import Optional

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import inspect, text

import models  # noqa: F401
from config import DB_PATH
from database import Base, SessionLocal, engine
from security import utcnow_naive


def _backup_sqlite(db_path: str, is_sqlite: bool) -> Optional[str]:
    if not is_sqlite or not db_path or not os.path.exists(db_path):
        return None
    backup_path = db_path + ".pre_reports.bak"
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


def run_reports_migration(target_engine=None, db_file_path: Optional[str] = None) -> dict:
    eng = target_engine or engine
    dialect = eng.dialect.name
    is_sqlite = dialect == "sqlite"
    backup = _backup_sqlite(db_file_path or DB_PATH, is_sqlite=is_sqlite)
    Base.metadata.create_all(bind=eng)

    added_columns: list[str] = []
    with engine.begin() if target_engine is None else eng.begin() as conn:
        str24 = "VARCHAR(24)" if dialect == "postgresql" else "TEXT"
        int_col = "INTEGER"
        dt_col = "TIMESTAMP" if dialect == "postgresql" else "DATETIME"
        text_col = "TEXT"

        specs = [
            ("user_reports", "source_type", f"{str24} DEFAULT 'profile'"),
            ("user_reports", "trip_id", int_col),
            ("user_reports", "chat_id", int_col),
            ("user_reports", "status", f"{str24} DEFAULT 'new'"),
            ("user_reports", "reviewed_by_admin_id", int_col),
            ("user_reports", "reviewed_at", dt_col),
            ("user_reports", "admin_note", text_col),
            ("user_reports", "reset_by_unban_at", dt_col),
        ]
        for table, col, sql_type in specs:
            if _ensure_column(conn, table, col, sql_type):
                added_columns.append(f"{table}.{col}")

        # Ensure non-null defaults on pre-existing rows
        conn.execute(
            text("UPDATE user_reports SET source_type = 'profile' WHERE source_type IS NULL")
        )
        conn.execute(
            text("UPDATE user_reports SET status = 'new' WHERE status IS NULL")
        )
        if dialect == "postgresql":
            conn.execute(
                text("ALTER TABLE admin_actions ALTER COLUMN admin_id DROP NOT NULL")
            )

    db = SessionLocal() if target_engine is None else SessionLocal(bind=eng)
    seeded_statuses = 0
    try:
        from models import User, UserStatus

        existing_user_ids = {row[0] for row in db.query(UserStatus.user_id).all()}
        now = utcnow_naive()
        for uid, in db.query(User.id).all():
            if uid not in existing_user_ids:
                db.add(
                    UserStatus(
                        user_id=uid,
                        status="active",
                        needs_admin_review=False,
                        updated_at=now,
                    )
                )
                seeded_statuses += 1
        db.commit()
    finally:
        db.close()

    return {
        "dialect": dialect,
        "backup": backup,
        "added_columns": added_columns,
        "seeded_user_statuses": seeded_statuses,
    }


if __name__ == "__main__":
    result = run_reports_migration()
    print("[migrate_reports] Complete:")
    print(json.dumps(result, indent=2))
