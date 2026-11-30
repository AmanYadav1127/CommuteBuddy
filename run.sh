#!/usr/bin/env bash
# CommuteBuddy - start backend + frontend with one command.
# Usage: ./run.sh
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
cd "$ROOT"

echo "=============================================="
echo " CommuteBuddy (Sir MVIT) - starting servers"
echo "=============================================="

command -v node >/dev/null 2>&1 || { echo "ERROR: Node.js is not installed."; exit 1; }
command -v npm  >/dev/null 2>&1 || { echo "ERROR: npm is not installed."; exit 1; }
command -v python3 >/dev/null 2>&1 || { echo "ERROR: Python 3 is not installed."; exit 1; }

if [ ! -d backend/venv ]; then
  echo "[setup] Creating Python virtual environment..."
  python3 -m venv backend/venv
fi
echo "[setup] Installing backend dependencies..."
backend/venv/bin/pip install -q -r backend/requirements.txt

if [ ! -d frontend/node_modules ]; then
  echo "[setup] Installing frontend dependencies..."
  (cd frontend && npm install)
fi

export MPLCONFIGDIR="${MPLCONFIGDIR:-/tmp/matplotlib}"

if [ ! -f backend/commutebuddy.db ]; then
  echo "[setup] Seeding Sir MVIT sample database..."
  (cd backend && ./venv/bin/python seed.py)
fi
if [ ! -f backend/ml/models/best_model.joblib ]; then
  echo "[setup] Training the ML model on Kaggle data..."
  (cd backend && ./venv/bin/python -m ml.train)
fi

BACK_PID=""
FRONT_PID=""
cleanup() {
  echo ""
  echo "[stop] Shutting down CommuteBuddy..."
  [ -n "$BACK_PID" ] && kill "$BACK_PID" 2>/dev/null || true
  [ -n "$FRONT_PID" ] && kill "$FRONT_PID" 2>/dev/null || true
}
trap cleanup EXIT INT TERM

echo ""
echo "[run] Backend  -> http://localhost:8000  (Swagger: /docs)"
echo "[run] Frontend -> http://localhost:3000"
echo "[run] Demo login: 1mv23cs001@sirmvit.edu.in / demo123"
echo "[run] Press Ctrl+C to stop both servers."
echo ""

(cd backend && ./venv/bin/uvicorn main:app --host 0.0.0.0 --port 8000) &
BACK_PID=$!

(cd frontend && npm run dev) &
FRONT_PID=$!

wait
