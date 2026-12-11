"""Pytest session setup ensuring tests run against a seeded isolated temporary SQLite DB."""

import os
import sys
import tempfile

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

_test_db_fd, _test_db_path = tempfile.mkstemp(prefix="commutebuddy_pytest_", suffix=".db")
os.close(_test_db_fd)
os.environ["COMMUTEBUDDY_DB_PATH"] = _test_db_path


def pytest_configure(config):
    from database import Base, engine
    from migrate_dl_verification import run_dl_verification_migration
    from migrate_multi_college import run_migration
    from migrate_reports import run_reports_migration
    from ml.train import ensure_model
    from seed import seed

    Base.metadata.create_all(bind=engine)
    run_migration(target_engine=engine, db_file_path=_test_db_path)
    run_dl_verification_migration(target_engine=engine, db_file_path=_test_db_path)
    run_reports_migration(target_engine=engine, db_file_path=_test_db_path)
    seed(include_demo=True)
    ensure_model()


def pytest_sessionfinish(session, exitstatus):
    for suffix in ("", "-wal", "-shm"):
        p = _test_db_path + suffix
        if os.path.exists(p):
            try:
                os.remove(p)
            except OSError:
                pass
