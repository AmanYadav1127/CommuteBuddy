@echo off
REM CommuteBuddy - start backend + frontend on Windows.
REM Usage: run.bat

setlocal
cd /d "%~dp0"

echo ==============================================
echo  CommuteBuddy (Sir MVIT) - starting servers
echo ==============================================

where node >nul 2>nul || (echo ERROR: Node.js is not installed. & exit /b 1)
where python >nul 2>nul || (echo ERROR: Python 3 is not installed. & exit /b 1)

if not exist "backend\venv" (
  echo [setup] Creating Python virtual environment...
  python -m venv backend\venv
)

echo [setup] Installing backend dependencies...
backend\venv\Scripts\python.exe -m pip install -q -r backend\requirements.txt

if not exist "frontend\node_modules" (
  echo [setup] Installing frontend dependencies...
  pushd frontend
  call npm install
  popd
)

if not exist "backend\commutebuddy.db" (
  echo [setup] Seeding Sir MVIT sample database...
  pushd backend
  venv\Scripts\python.exe seed.py
  popd
)

if not exist "backend\ml\models\best_model.joblib" (
  echo [setup] Training the ML model on Kaggle data...
  pushd backend
  venv\Scripts\python.exe -m ml.train
  popd
)

echo.
echo [run] Backend  -^> http://localhost:8000  (Swagger: /docs)
echo [run] Frontend -^> http://localhost:3000
echo [run] Demo login: 1mv23cs001@sirmvit.edu.in / demo123
echo.

start "CommuteBuddy Backend" cmd /k "cd /d "%~dp0backend" && venv\Scripts\python.exe -m uvicorn main:app --host 0.0.0.0 --port 8000"
start "CommuteBuddy Frontend" cmd /k "cd /d "%~dp0frontend" && npm run dev"

timeout /t 6 >nul
start http://localhost:3000

echo Both servers are starting in separate windows. Close those windows to stop them.
endlocal
