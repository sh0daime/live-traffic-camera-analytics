@echo off
setlocal EnableDelayedExpansion

echo ============================================
echo   Traffic Camera Poller - Real Data Ingestion
echo ============================================
echo.

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..
set BACKEND_DIR=%SCRIPT_DIR%backend
set FUNCTION_URL=http://127.0.0.1:8080/function/image-pipeline

REM --- Check minikube ---
echo [Check] Verifying minikube...
minikube status | findstr "Running" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] minikube is not running.
    echo   Please run: minikube start
    pause
    exit /b 1
)
echo [OK] minikube is running.
echo.

REM --- Detect OpenFaaS endpoint ---
echo [Check] Looking for OpenFaaS gateway...

curl -s http://127.0.0.1:8080/ >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Found local gateway at 127.0.0.1:8080
    goto openfaas_ok
)

REM Not reachable - auto-start port-forward
echo   Gateway not reachable. Starting port-forward...
start "[0] OpenFaaS Port-forward" cmd /k "echo [OpenFaaS] Starting port-forward on 8080... && kubectl port-forward -n openfaas svc/gateway 8080:8080"
echo   Waiting for port-forward to establish...
timeout /t 4 /nobreak >nul

REM Retry
curl -s http://127.0.0.1:8080/ >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Port-forward established on 127.0.0.1:8080
    goto openfaas_ok
)

REM Still not working
echo [ERROR] Cannot reach OpenFaaS gateway after port-forward.
echo.
echo   Please check:
echo     kubectl get pods -n openfaas
echo     kubectl logs -n openfaas deploy/gateway
echo.
pause
exit /b 1

:openfaas_ok
echo.

REM --- Check YOLO service ---
echo [Check] YOLO TensorFlow Serving...
kubectl get svc yolo-service >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [WARN] Kubernetes service 'yolo-service' not found.
    echo   Please deploy: kubectl apply -f deploy/yolo.yaml
    echo.
    set /p CONTINUE="Continue anyway? (y/N): "
    if /i not "!CONTINUE!"=="y" exit /b 1
) else (
    echo [OK] YOLO service found in Kubernetes.
)
echo.

REM --- Check camera config ---
if not exist "%PROJECT_ROOT%\ingestion\cameras.example.json" (
    echo [ERROR] Camera config not found: ingestion\cameras.example.json
    pause
    exit /b 1
)
echo [OK] Camera config found.
echo.

REM --- Ask to clear fake data ---
echo [Action] Database cleanup
echo   This poller will ingest REAL traffic data from HK cameras.
echo   You currently have demo data ^(FAKE-* cameras^) in the database.
echo.
set /p CLEAR="Clear all existing fake data before starting? (y/N): "
echo.

if /i "%CLEAR%"=="y" (
    echo [Action] Clearing fake data...
    cd /d %BACKEND_DIR%
    venv\Scripts\python clear_fake_data.py
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Failed to clear fake data.
        pause
        exit /b 1
    )
    echo [OK] Fake data cleared.
    echo.
)

REM --- Ensure requests library is available (use venv python) ---
cd /d %PROJECT_ROOT%
%BACKEND_DIR%\venv\Scripts\python -c "import requests" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [Installing] Python 'requests' library into venv...
    %BACKEND_DIR%\venv\Scripts\python -m pip install -r ingestion\requirements.txt
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Failed to install requests. Please run:
        echo     %BACKEND_DIR%\venv\Scripts\python -m pip install requests==2.33.1
        pause
        exit /b 1
    )
)

REM --- Start poller ---
echo ============================================
echo   Starting Camera Poller
echo ============================================
echo.
echo   Config : ingestion\cameras.example.json
echo   Target : %FUNCTION_URL%
echo   Press Ctrl+C to stop
echo.

%BACKEND_DIR%\venv\Scripts\python ingestion\camera_poller.py --camera-config ingestion\cameras.example.json --function-url %FUNCTION_URL% --interval-sec 30

echo.
echo [Done] Camera poller stopped.
echo.
echo   Note: The OpenFaaS port-forward terminal is still running.
echo         You can close it manually if you are done.
pause
