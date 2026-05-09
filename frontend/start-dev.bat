@echo off
setlocal EnableDelayedExpansion

set SKIP_CHECKS=0
if "%~1"=="--skip-checks" set SKIP_CHECKS=1

echo ============================================
echo   Traffic Analytics Dashboard - Dev Launch
echo ============================================
echo.

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..
set BACKEND_DIR=%SCRIPT_DIR%backend
set DASHBOARD_DIR=%SCRIPT_DIR%dashboard

if %SKIP_CHECKS%==1 goto checks_done

call :check_command kubectl
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] kubectl not found in PATH.
    echo   Please install kubectl and ensure it is in your PATH.
    pause
    exit /b 1
)

kubectl get nodes >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Cannot connect to Kubernetes cluster.
    echo   Please ensure minikube is running:
    echo     minikube start
    pause
    exit /b 1
)

kubectl get svc traffic-postgres >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Service traffic-postgres not found.
    echo   Please deploy Postgres first:
    echo     kubectl apply -f deploy/postgres.yaml
    pause
    exit /b 1
)

if not exist "%BACKEND_DIR%\venv\Scripts\activate.bat" (
    echo [ERROR] Python virtual environment not found.
    echo   Please create it first:
    echo     cd frontend/backend
    echo     python -m venv venv
    echo     venv\Scripts\activate
    echo     pip install -r requirements.txt
    pause
    exit /b 1
)

if not exist "%DASHBOARD_DIR%\node_modules" (
    echo [ERROR] node_modules not found.
    echo   Please install dependencies first:
    echo     cd frontend/dashboard
    echo     npm install
    pause
    exit /b 1
)

echo [OK] All pre-flight checks passed.
echo.

:checks_done

echo Launching services...
echo.

start "[1] Postgres Port-forward" cmd /k "cd /d %PROJECT_ROOT% && echo [Postgres] Starting port-forward... && kubectl port-forward svc/traffic-postgres 15432:5432"

timeout /t 2 /nobreak >nul

start "[2] Backend (FastAPI)" cmd /k "cd /d %BACKEND_DIR% && echo [Backend] Activating venv... && venv\Scripts\activate && echo [Backend] Starting uvicorn... && uvicorn main:app --reload --port 8000"

timeout /t 2 /nobreak >nul

start "[3] Frontend (Vite)" cmd /k "cd /d %DASHBOARD_DIR% && echo [Frontend] Starting Vite... && npm run dev"

echo.
echo ============================================
echo   All 3 terminals launched successfully!
echo ============================================
echo.
echo   Postgres : localhost:15432  ->  K8s:5432
echo   Backend  : http://127.0.0.1:8000
echo   Frontend : http://localhost:3000
echo.
echo   If the Dashboard appears empty, seed some data:
echo     cd frontend/backend
echo     python seed_fake_data.py
echo.
pause

:check_command
    where %~1 >nul 2>&1
    exit /b %ERRORLEVEL%
