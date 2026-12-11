"""
Safe, idempotent migration script adding Driving Licence verification columns and table.

- Backs up commutebuddy.db (when using SQLite) before altering schema
- Adds `has_vehicle`, `dl_verified`, `dl_verification_status`, `dl_masked`,
  `dl_identifier_hash`, `dl_expiry_date`, `dl_verified_at`, `dl_provider_ref` on `users`
- Ensures `driver_verifications` table exists (compatible with both PostgreSQL and SQLite)
- Preserves all existing user data
"""

from __future__ import annotations

import os
import shutil
import sys
from typing import Optional

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from sqlalchemy import inspect, text

import models  # noqa: F401
from config import DB_PATH
from database import Base, engine


def _backup_sqlite(db_path: str, is_sqlite: bool) -> Optional[str]:
    if not is_sqlite or not db_path or not os.path.exists(db_path):
        return None
    backup_path = db_path + ".pre_dl_verification.bak"
    if not os.path.exists(backup_path):
        shutil.copy2(db_path, backup_path)
    return backup_path


def _add_missing_columns(eng, table_name: str, columns: dict[str, str]) -> list[str]:
    inspector = inspect(eng)
    if not inspector.has_table(table_name):
        return []
    existing = {col["name"] for col in inspector.get_columns(table_name)}
    added: list[str] = []
    with eng.begin() as conn:
        for col_name, col_def in columns.items():
            if col_name not in existing:
                conn.execute(text(f"ALTER TABLE {table_name} ADD COLUMN {col_name} {col_def}"))
                added.append(col_name)
    return added


def run_dl_verification_migration(
    target_engine=None,
    db_file_path: Optional[str] = None,
) -> dict:
    eng = target_engine or engine
    dialect = eng.dialect.name
    is_sqlite = dialect == "sqlite"
    backup = _backup_sqlite(db_file_path or DB_PATH, is_sqlite)

    Base.metadata.create_all(bind=eng)

    bool_false = "BOOLEAN NOT NULL DEFAULT 0" if is_sqlite else "BOOLEAN NOT NULL DEFAULT FALSE"
    dt_type = "DATETIME" if is_sqlite else "TIMESTAMP"

    user_cols = {
        "has_vehicle": bool_false,
        "dl_verified": bool_false,
        "dl_verification_status": "VARCHAR(32) NOT NULL DEFAULT 'none'",
        "dl_masked": "VARCHAR(32)",
        "dl_identifier_hash": "VARCHAR(128)",
        "dl_expiry_date": "VARCHAR(16)",
        "dl_verified_at": dt_type,
        "dl_provider_ref": "VARCHAR(128)",
    }
    added_users = _add_missing_columns(eng, "users", user_cols)

    dv_cols = {
        "dl_image_path": "VARCHAR(255)",
        "reviewed_by_admin_id": "INTEGER",
        "reviewed_at": dt_type,
        "review_notes": "VARCHAR(255)",
    }
    added_dv = _add_missing_columns(eng, "driver_verifications", dv_cols)

    return {
        "dialect": dialect,
        "backup": backup,
        "added_user_columns": added_users,
        "added_dv_columns": added_dv,
    }


if __name__ == "__main__":
    res = run_dl_verification_migration()
    print("[migrate_dl_verification] Done:", res)
