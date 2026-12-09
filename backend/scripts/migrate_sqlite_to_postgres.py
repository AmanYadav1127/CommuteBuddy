"""
Idempotent SQLite -> PostgreSQL migration & connectivity check script for CommuteBuddy.

Features:
- Connects to PostgreSQL via DB_URL / DB_USERNAME / DB_PASSWORD / DATABASE_URL env config.
- If password auth fails in an interactive terminal, prompts locally via getpass (never logged).
- Creates schema via SQLAlchemy Base.metadata.create_all() without dropping or deleting data.
- Copies all rows from backend/commutebuddy.db in foreign-key dependency order, skipping
  existing primary keys or unique natural keys (colleges.name, areas.name, users.email).
- Resets PostgreSQL SERIAL sequences after preserving explicit IDs.

Usage:
    cd backend
    ./venv/bin/python scripts/migrate_sqlite_to_postgres.py --check
    ./venv/bin/python scripts/migrate_sqlite_to_postgres.py
"""

from __future__ import annotations

import argparse
import getpass
import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from sqlalchemy import create_engine, insert, inspect, select, text
from sqlalchemy.engine import make_url
from sqlalchemy.exc import OperationalError

import config
from database import Base
from migrate_multi_college import run_migration
from models import (
    Area,
    AuditLog,
    CarpoolRequest,
    College,
    CommuteLog,
    DistanceCache,
    OtpCode,
    Trip,
    User,
    UserBlock,
    UserReport,
    UserSession,
)

MODEL_ORDER = [
    (College, "name"),
    (Area, "name"),
    (User, "email"),
    (OtpCode, None),
    (UserSession, None),
    (AuditLog, None),
    (UserBlock, None),
    (UserReport, None),
    (DistanceCache, None),
    (Trip, None),
    (CommuteLog, None),
    (CarpoolRequest, None),
]


def _connect_pg_engine():
    target_url = config.DATABASE_URL
    parsed = make_url(target_url)
    if not parsed.drivername.startswith("postgresql"):
        raise RuntimeError(
            "Configured DATABASE_URL is not PostgreSQL. Set DB_URL/DATABASE_URL in env or backend/.env."
        )

    eng = create_engine(target_url, pool_pre_ping=True)
    try:
        with eng.connect() as conn:
            ver = conn.execute(text("SELECT version()")).scalar()
        return eng, ver
    except OperationalError as exc:
        err_lower = str(exc).lower()
        needs_pw = (
            "no password supplied" in err_lower
            or "password authentication failed" in err_lower
            or "fe_sendauth" in err_lower
        )
        if needs_pw and not parsed.password and sys.stdin.isatty():
            pw = getpass.getpass(
                f"PostgreSQL password for {parsed.username or 'root'}@{parsed.host or 'localhost'}:{parsed.port or 5432}/{parsed.database}: "
            )
            parsed = parsed.set(password=pw)
            eng = create_engine(parsed.render_as_string(hide_password=False), pool_pre_ping=True)
            with eng.connect() as conn:
                ver = conn.execute(text("SELECT version()")).scalar()
            return eng, ver
        raise


def _sync_sequence(conn, table_name: str) -> None:
    conn.execute(
        text(
            f"SELECT setval("
            f"pg_get_serial_sequence('{table_name}', 'id'), "
            f"COALESCE((SELECT MAX(id) FROM {table_name}), 1), "
            f"(SELECT COUNT(*) > 0 FROM {table_name})"
            f")"
        )
    )


def migrate(sqlite_path: str, check_only: bool = False) -> int:
    print(f"[pg] Target: {config.safe_database_target()}")
    try:
        pg_engine, pg_version = _connect_pg_engine()
    except OperationalError as exc:
        print(
            "[pg] Could not authenticate or connect to PostgreSQL.\n"
            "     Ensure PostgreSQL is running on localhost:5432 and DB_PASSWORD is exported\n"
            "     in this shell (or set in backend/.env without committing it).",
            file=sys.stderr,
        )
        print(f"     Driver error type: {type(exc).__name__}", file=sys.stderr)
        return 1
    except Exception as exc:
        print(f"[pg] Configuration error: {exc}", file=sys.stderr)
        return 1

    print(f"[pg] Connected: {pg_version}")

    if check_only:
        inspector = inspect(pg_engine)
        tables = sorted(inspector.get_table_names())
        print(f"[pg] Existing tables ({len(tables)}): {', '.join(tables) if tables else '(none)'}")
        with pg_engine.connect() as conn:
            for tbl in tables:
                cnt = conn.execute(text(f"SELECT COUNT(*) FROM {tbl}")).scalar()
                print(f"     {tbl}: {cnt}")
        return 0

    if not os.path.exists(sqlite_path):
        print(f"[pg] SQLite file not found at {sqlite_path}; creating schema only.")
        Base.metadata.create_all(bind=pg_engine)
        run_migration(target_engine=pg_engine, db_file_path="")
        return 0

    sqlite_engine = create_engine(f"sqlite:///{sqlite_path}")
    Base.metadata.create_all(bind=pg_engine)

    sq_tables = set(inspect(sqlite_engine).get_table_names())
    inserted_summary: dict[str, int] = {}

    for model, unique_col in MODEL_ORDER:
        tbl_name = model.__tablename__
        if tbl_name not in sq_tables:
            inserted_summary[tbl_name] = 0
            continue

        table = model.__table__
        col_names = [c.name for c in table.columns]

        with sqlite_engine.connect() as sq_conn:
            sq_rows = sq_conn.execute(
                select(*[table.c[c] for c in col_names]).order_by(table.c.id.asc())
            ).mappings().all()

        with pg_engine.begin() as pg_conn:
            existing_ids = {r[0] for r in pg_conn.execute(select(table.c.id)).all()}
            existing_unique: set[Any] = set()
            if unique_col:
                existing_unique = {
                    r[0] for r in pg_conn.execute(select(table.c[unique_col])).all()
                }

            to_insert: list[dict[str, Any]] = []
            deferred_session_updates: list[tuple[int, int]] = []
            batch_ids = set(existing_ids)

            for row in sq_rows:
                row_dict = dict(row)
                rid = row_dict["id"]
                if rid in existing_ids:
                    continue
                if unique_col and row_dict.get(unique_col) in existing_unique:
                    continue
                if unique_col and row_dict.get(unique_col) is not None:
                    existing_unique.add(row_dict[unique_col])

                # Handle self-referential UserSession.replaced_by cleanly
                if tbl_name == "sessions" and row_dict.get("replaced_by") is not None:
                    rep = row_dict["replaced_by"]
                    if rep not in batch_ids:
                        deferred_session_updates.append((rid, rep))
                        row_dict["replaced_by"] = None

                batch_ids.add(rid)
                to_insert.append(row_dict)

            if to_insert:
                pg_conn.execute(insert(table), to_insert)

            for sess_id, rep_id in deferred_session_updates:
                if rep_id in batch_ids:
                    pg_conn.execute(
                        table.update()
                        .where(table.c.id == sess_id)
                        .values(replaced_by=rep_id)
                    )

            _sync_sequence(pg_conn, tbl_name)
            inserted_summary[tbl_name] = len(to_insert)

    # Ensure idempotent college seed / backfill consistency without dropping anything
    run_migration(target_engine=pg_engine, db_file_path="")

    print("[pg] Migration summary (newly inserted -> total in Postgres):")
    with pg_engine.connect() as pg_conn:
        for model, _ in MODEL_ORDER:
            tbl = model.__tablename__
            total = pg_conn.execute(text(f"SELECT COUNT(*) FROM {tbl}")).scalar()
            print(f"     {tbl:<18} +{inserted_summary.get(tbl, 0):<4} -> {total}")

    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Check/migrate CommuteBuddy SQLite data to PostgreSQL.")
    parser.add_argument("--check", action="store_true", help="Only verify PostgreSQL connection and table counts.")
    parser.add_argument("--sqlite-path", default=config.DB_PATH, help="Source SQLite database path.")
    args = parser.parse_args()
    return migrate(sqlite_path=args.sqlite_path, check_only=args.check)


if __name__ == "__main__":
    raise SystemExit(main())
