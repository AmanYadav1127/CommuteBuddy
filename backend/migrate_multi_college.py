"""
Safe, idempotent migration script to upgrade CommuteBuddy to multi-college support.

- Creates a backup of commutebuddy.db before altering schema (when DB exists)
- Creates the `colleges` table and adds `college_id` / `is_admin` columns cleanly
- Seeds 10 Bengaluru colleges from backend/config/colleges.json
- Assigns all existing legacy records (college_id IS NULL) to Sir MVIT

Usage:
    cd backend
    ./venv/bin/python migrate_multi_college.py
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
from config import DB_PATH, get_areas_config, get_colleges_config
from database import Base, SessionLocal, engine
from models import Area, College


def _backup_db(db_path: str, is_sqlite: bool = True) -> Optional[str]:
    if not is_sqlite or not db_path or not os.path.exists(db_path):
        return None
    backup_path = db_path + ".pre_multicollege.bak"
    if not os.path.exists(backup_path):
        shutil.copy2(db_path, backup_path)
    return backup_path


def _dialect_sql_type(dialect_name: str, sqlite_type: str, pg_type: str) -> str:
    return pg_type if dialect_name == "postgresql" else sqlite_type


def _ensure_column(conn, table: str, column: str, sql_type: str) -> bool:
    inspector = inspect(conn)
    if table not in inspector.get_table_names():
        return False
    cols = {c["name"] for c in inspector.get_columns(table)}
    if column in cols:
        return False
    conn.execute(text(f"ALTER TABLE {table} ADD COLUMN {column} {sql_type}"))
    return True


def seed_areas_from_config(db) -> int:
    """Ensure all areas, bus stops, and satellite cities from areas.json exist in `areas`."""
    cfg = get_areas_config()
    created = 0
    existing_names = {a.name for a in db.query(Area.name).all()}
    for item in cfg.get("areas", []):
        name = item["name"]
        if name in existing_names:
            continue
        db.add(
            Area(
                name=name,
                lat=float(item["lat"]),
                lng=float(item["lng"]),
                corridor=item.get("corridor"),
                has_metro=bool(item.get("has_metro", False)),
            )
        )
        existing_names.add(name)
        created += 1
    if created:
        db.commit()
    return created


def seed_colleges_from_config(db) -> dict:
    """Ensure the 10 Bengaluru colleges exist in the `colleges` table."""
    cfg = get_colleges_config()
    created = 0
    mvit_college = None
    for item in cfg.get("colleges", []):
        existing = db.query(College).filter(College.name == item["name"]).first()
        if existing:
            if item.get("id") == "mvit" or existing.short_name == "MVIT":
                mvit_college = existing
            continue
        col = College(
            name=item["name"],
            short_name=item["short_name"],
            city=item.get("city", "Bengaluru"),
            area=item.get("area", "Bengaluru"),
            lat=float(item["lat"]),
            lng=float(item["lng"]),
            email_domains=json.dumps(item.get("email_domains", [])),
            usn_code=item.get("usn_college_code"),
            usn_pattern=item.get("usn_pattern"),
            logo_url=item.get("logo_url"),
            is_active=True,
            source=item.get("source", "seed estimate - verify"),
            last_verified=item.get("last_verified"),
        )
        db.add(col)
        db.flush()
        created += 1
        if item.get("id") == "mvit" or col.short_name == "MVIT":
            mvit_college = col
    db.commit()

    if mvit_college is None:
        mvit_college = db.query(College).order_by(College.id.asc()).first()
    return {"created": created, "mvit_id": mvit_college.id if mvit_college else 1}


def run_migration(target_engine=None, db_file_path: Optional[str] = None) -> dict:
    eng = target_engine or engine
    dialect_name = eng.dialect.name
    path = db_file_path if db_file_path is not None else DB_PATH
    backup = _backup_db(path, is_sqlite=(dialect_name == "sqlite"))

    # Create any missing tables (e.g. `colleges`)
    Base.metadata.create_all(bind=eng)

    added_columns = []
    with eng.begin() as conn:
        for table, col, sqlite_typ, pg_typ in [
            ("users", "college_id", "INTEGER", "INTEGER"),
            ("users", "is_admin", "BOOLEAN DEFAULT 0", "BOOLEAN DEFAULT FALSE"),
            ("users", "role", "VARCHAR(32) DEFAULT 'user'", "VARCHAR(32) DEFAULT 'user'"),
            ("users", "failed_login_attempts", "INTEGER DEFAULT 0", "INTEGER DEFAULT 0"),
            ("users", "locked_until", "DATETIME", "TIMESTAMP"),
            ("users", "has_vehicle", "BOOLEAN NOT NULL DEFAULT 0", "BOOLEAN NOT NULL DEFAULT FALSE"),
            ("users", "dl_verified", "BOOLEAN NOT NULL DEFAULT 0", "BOOLEAN NOT NULL DEFAULT FALSE"),
            ("users", "dl_verification_status", "VARCHAR(32) NOT NULL DEFAULT 'none'", "VARCHAR(32) NOT NULL DEFAULT 'none'"),
            ("users", "dl_masked", "VARCHAR(32)", "VARCHAR(32)"),
            ("users", "dl_identifier_hash", "VARCHAR(128)", "VARCHAR(128)"),
            ("users", "dl_expiry_date", "VARCHAR(16)", "VARCHAR(16)"),
            ("users", "dl_verified_at", "DATETIME", "TIMESTAMP"),
            ("users", "dl_provider_ref", "VARCHAR(128)", "VARCHAR(128)"),
            ("otp_codes", "code_hash", "VARCHAR(128)", "VARCHAR(128)"),
            ("otp_codes", "purpose", "VARCHAR(32) DEFAULT 'signup'", "VARCHAR(32) DEFAULT 'signup'"),
            ("otp_codes", "attempts", "INTEGER DEFAULT 0", "INTEGER DEFAULT 0"),
            ("trips", "college_id", "INTEGER", "INTEGER"),
            ("trips", "is_recurring", "BOOLEAN DEFAULT 0", "BOOLEAN DEFAULT FALSE"),
            ("trips", "ride_date", "TEXT", "VARCHAR(16)"),
            ("trips", "start_date", "TEXT", "VARCHAR(16)"),
            ("trips", "end_date", "TEXT", "VARCHAR(16)"),
            ("trips", "excluded_dates", "TEXT DEFAULT ''", "TEXT DEFAULT ''"),
            ("trips", "role", "TEXT DEFAULT 'rider'", "VARCHAR DEFAULT 'rider'"),
            ("trips", "vehicle_type", "TEXT", "VARCHAR"),
            ("trips", "seats_available", "INTEGER DEFAULT 1", "INTEGER DEFAULT 1"),
            ("trips", "fuel_cost", "REAL", "DOUBLE PRECISION"),
            ("carpool_requests", "college_id", "INTEGER", "INTEGER"),
            ("carpool_requests", "ride_date", "TEXT", "VARCHAR(16)"),
            ("commute_logs", "college_id", "INTEGER", "INTEGER"),
            ("distance_cache", "college_id", "INTEGER", "INTEGER"),
        ]:
            typ = _dialect_sql_type(dialect_name, sqlite_typ, pg_typ)
            if _ensure_column(conn, table, col, typ):
                added_columns.append(f"{table}.{col}")

    db = SessionLocal() if target_engine is None else SessionLocal(bind=eng)
    try:
        col_info = seed_colleges_from_config(db)
        seed_areas_from_config(db)
        mvit_id = col_info["mvit_id"]

        # Assign existing NULL college_id rows to MVIT (or matched college name)
        colleges_by_name = {c.name.lower(): c.id for c in db.query(College).all()}
        colleges_by_short = {c.short_name.lower(): c.id for c in db.query(College).all()}

        migrated_counts = {}
        from models import CarpoolRequest, CommuteLog, DistanceCache, Trip, User

        users_updated = 0
        for u in db.query(User).all():
            changed = False
            if u.college_id is None:
                cname = (u.college or "").strip().lower()
                u.college_id = (
                    colleges_by_name.get(cname) or colleges_by_short.get(cname) or mvit_id
                )
                users_updated += 1
                changed = True
            target_role = "admin" if u.is_admin else "user"
            if getattr(u, "role", None) != target_role:
                u.role = target_role
                changed = True
            if changed:
                db.add(u)
        migrated_counts["users"] = users_updated

        trips_updated = 0
        for t in db.query(Trip).filter(Trip.college_id == None).all():
            owner = db.get(User, t.user_id)
            t.college_id = owner.college_id if owner and owner.college_id else mvit_id
            trips_updated += 1
        migrated_counts["trips"] = trips_updated

        req_updated = 0
        for r in db.query(CarpoolRequest).filter(CarpoolRequest.college_id == None).all():
            sender = db.get(User, r.from_user_id)
            r.college_id = sender.college_id if sender and sender.college_id else mvit_id
            req_updated += 1
        migrated_counts["carpool_requests"] = req_updated

        logs_updated = (
            db.query(CommuteLog)
            .filter(CommuteLog.college_id == None)
            .update({"college_id": mvit_id}, synchronize_session=False)
        )
        migrated_counts["commute_logs"] = int(logs_updated)

        cache_updated = (
            db.query(DistanceCache)
            .filter(DistanceCache.college_id == None)
            .update({"college_id": mvit_id}, synchronize_session=False)
        )
        migrated_counts["distance_cache"] = int(cache_updated)

        db.commit()
    finally:
        db.close()

    return {
        "backup": backup,
        "added_columns": added_columns,
        "colleges_created": col_info["created"],
        "mvit_id": mvit_id,
        "migrated_rows": migrated_counts,
    }


if __name__ == "__main__":
    result = run_migration()
    print("[migrate] Multi-college migration complete:")
    print(json.dumps(result, indent=2))
