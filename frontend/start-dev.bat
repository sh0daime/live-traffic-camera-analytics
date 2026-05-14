@echo off
setlocal EnableDelayedExpansion

REM --- Port configuration (edit ports.bat to change) ---
call "%~dp0ports.bat"

set SKIP_CHECKS=0
if "%~1"=="--skip-checks" set SKIP_CHECKS=1

echo ============================================
echo   Traffic Analytics Dashboard - Dev Launch
echo ============================================
echo.

REM --- Check Docker is running ---
echo [Check] Verifying Docker...
docker info >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] Docker is not running.
    echo.
    echo   Please start Docker Desktop first:
    echo     1. Open "Docker Desktop" from your Start Menu
    echo     2. Wait until you see "Engine running" in the Docker window
    echo     3. Then run this script again
    echo.
    pause
    exit /b 1
)
echo [OK] Docker is running.
echo.

REM --- Check / Start minikube ---
echo [Check] Verifying minikube status...
minikube status 2>nul | findstr "host: Running" >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    echo [Check] minikube is not running. Starting now...
    echo          This may take 30-60 seconds on first boot.
    minikube start
    if !ERRORLEVEL! NEQ 0 (
        echo [ERROR] Failed to start minikube.
        pause
        exit /b 1
    )
    echo [OK] minikube started.
) else (
    minikube status 2>nul | findstr "apiserver: Running" >nul 2>&1
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] minikube host is running but API server is stopped.
        echo [Action] Restarting minikube...
        minikube start
        if !ERRORLEVEL! NEQ 0 (
            echo [ERROR] Failed to restart minikube.
            pause
            exit /b 1
        )
        echo [OK] minikube restarted.
    ) else (
        echo [OK] minikube is running.
    )
)
echo [Check] Ensuring kubectl context is up-to-date...
minikube update-context >nul 2>&1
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
    echo [WARN] Cannot connect to Kubernetes cluster.
    echo [Action] Attempting to fix kubectl context...
    
    REM Try to reload minikube context
    minikube update-context >nul 2>&1
    
    REM Check again
    kubectl get nodes >nul 2>&1
    if !ERRORLEVEL! NEQ 0 (
        REM Last resort: stop and restart minikube to get fresh config
        echo [Action] Restarting minikube to refresh cluster configuration...
        minikube stop >nul 2>&1
        timeout /t 2 /nobreak >nul
        minikube start
        if !ERRORLEVEL! NEQ 0 (
            echo [ERROR] Failed to start minikube.
            pause
            exit /b 1
        )
        echo [OK] minikube restarted.
    )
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

REM --- Auto-import camera metadata if DB is empty ---
echo [Check] Checking camera metadata in Postgres...
cd /d %BACKEND_DIR%
venv\Scripts\python -c "import psycopg2; conn=psycopg2.connect(host='localhost',port=%PORT_POSTGRES%,dbname='traffic_monitoring',user='traffic_user',password='traffic_password'); cur=conn.cursor(); cur.execute('SELECT COUNT(*) FROM traffic_cameras'); print(cur.fetchone()[0]); cur.close(); conn.close()" > %TEMP%\cam_count.txt 2>nul
set "CAM_COUNT="
set /p CAM_COUNT=<%TEMP%\cam_count.txt
del %TEMP%\cam_count.txt >nul 2>&1
if not defined CAM_COUNT set "CAM_COUNT=0"

if "%CAM_COUNT%"=="0" (
    echo [Action] No cameras found in DB. Importing from XML...
    cd /d %PROJECT_ROOT%
    %BACKEND_DIR%\venv\Scripts\python ingestion\import_camera_metadata.py --xml-file data\Traffic_Camera_Locations_En.xml --db-host localhost --db-port %PORT_POSTGRES%
    if %ERRORLEVEL% NEQ 0 (
        echo [WARN] Camera metadata import failed. Map may be empty.
    ) else (
        echo [OK] Camera metadata imported.
    )
) else (
    echo [OK] %CAM_COUNT% cameras in DB.
)
echo.

:checks_done

echo Launching services...
echo.

REM --- Helper: Kill kubectl port-forward processes by matching the service ---
REM This ensures old port-forwards don't block new ones after reboot or re-run
echo [Cleanup] Stopping any stale port-forwards...
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%PORT_POSTGRES% " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
    echo   [OK] Killed stale process on %PORT_POSTGRES%
)
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%PORT_MINIO_API% " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
    echo   [OK] Killed stale process on %PORT_MINIO_API%
)
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%PORT_MINIO_CONSOLE% " ^| findstr "LISTENING"') do (
    taskkill /PID %%a /F >nul 2>&1
    echo   [OK] Killed stale process on %PORT_MINIO_CONSOLE%
)

timeout /t 1 /nobreak >nul

start "[1] Postgres Port-forward" cmd /k "cd /d %PROJECT_ROOT% && echo [Postgres] Starting port-forward... && kubectl port-forward svc/traffic-postgres %PORT_POSTGRES%:%K8S_POSTGRES_PORT%"

start "[2] MinIO Port-forward" cmd /k "cd /d %PROJECT_ROOT% && echo [MinIO] Starting port-forward... && kubectl port-forward svc/traffic-minio %PORT_MINIO_API%:%K8S_MINIO_API_PORT% %PORT_MINIO_CONSOLE%:%K8S_MINIO_CONSOLE_PORT%"

timeout /t 2 /nobreak >nul

start "[3] Backend (FastAPI)" cmd /k "cd /d %BACKEND_DIR% && echo [Backend] Activating venv... && venv\Scripts\activate && echo [Backend] Starting uvicorn... && uvicorn main:app --reload --port 8000"

timeout /t 2 /nobreak >nul

start "[4] Frontend (Vite)" cmd /k "cd /d %DASHBOARD_DIR% && echo [Frontend] Starting Vite... && npm run dev"

timeout /t 3 /nobreak >nul

echo.
echo [Data Check] Checking database status...
cd /d %BACKEND_DIR%
venv\Scripts\python check_data_quick.py 2>nul
echo.
echo ============================================
echo   All 4 terminals launched successfully!
echo ============================================
echo.
echo   Postgres : localhost:%PORT_POSTGRES%  ->  K8s:%K8S_POSTGRES_PORT%
echo   MinIO    : localhost:%PORT_MINIO_API%   ->  K8s:%K8S_MINIO_API_PORT% (snapshots)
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

:kill_port
setlocal EnableDelayedExpansion
set PORT=%~1
if "%PORT%"=="" (
    endlocal
    exit /b 0
)
for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%PORT% " ^| findstr "LISTENING ESTABLISHED"') do (
    set "PID=%%a"
    if defined PID (
        tasklist /FI "PID eq !PID!" /NH 2^>nul | findstr /r "[0-9]" >nul 2>&1
        if !ERRORLEVEL! EQU 0 (
            echo [Info] Killing process !PID! occupying port %PORT%...
            taskkill /PID !PID! /F >nul 2>&1
        )
    )
)
endlocal
exit /b 0
