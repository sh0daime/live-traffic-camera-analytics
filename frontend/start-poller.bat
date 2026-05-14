@echo off
setlocal EnableDelayedExpansion

REM --- Port configuration (edit ports.bat to change) ---
call "%~dp0ports.bat"

echo ============================================
echo   Traffic Camera Poller - Real Data Ingestion
echo ============================================
echo.

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..
set BACKEND_DIR=%SCRIPT_DIR%backend
set FUNCTION_URL=http://127.0.0.1:%PORT_OPENFAAS%/function/image-pipeline

REM --- Check minikube ---
echo [Check] Verifying minikube...
minikube status 2>nul | findstr "host: Running" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] minikube is not running.
    echo   Please run: minikube start
    pause
    exit /b 1
)
minikube status 2>nul | findstr "apiserver: Running" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [WARN] minikube host is running but API server is stopped.
    echo [Action] Restarting minikube...
    minikube start
    if %ERRORLEVEL% NEQ 0 (
        echo [ERROR] Failed to restart minikube.
        pause
        exit /b 1
    )
    echo [OK] minikube restarted.
) else (
    echo [OK] minikube is running.
)
echo [Check] Ensuring kubectl context is up-to-date...
minikube update-context >nul 2>&1

REM --- Fix stale kubectl config ---
kubectl get nodes >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [WARN] Cannot connect to Kubernetes. Refreshing minikube context...
    minikube update-context >nul 2>&1
    kubectl get nodes >nul 2>&1
    if %ERRORLEVEL% NEQ 0 (
        echo [Action] Restarting minikube to refresh cluster config...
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
echo [OK] Kubernetes cluster is accessible.
echo.

REM --- Detect OpenFaaS endpoint ---
echo [Check] Looking for OpenFaaS gateway...

curl -s http://127.0.0.1:%PORT_OPENFAAS%/ >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Found local gateway at 127.0.0.1:%PORT_OPENFAAS%
    goto openfaas_ok
)

REM Not reachable - auto-start port-forward
echo   Gateway not reachable. Starting port-forward...

REM Kill stale processes on OpenFaaS port (old and new)
for %%P in (8080 !PORT_OPENFAAS!) do (
    for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%%P " ^| findstr "LISTENING ESTABLISHED"') do (
        taskkill /PID %%a /F >nul 2>&1
    )
)
timeout /t 1 /nobreak >nul

start "[0] OpenFaaS Port-forward" cmd /k "echo [OpenFaaS] Starting port-forward on !PORT_OPENFAAS!... && kubectl port-forward -n openfaas svc/gateway !PORT_OPENFAAS!:%K8S_OPENFAAS_PORT%"
echo   Waiting for port-forward to establish...
timeout /t 4 /nobreak >nul

REM Retry
curl -s http://127.0.0.1:%PORT_OPENFAAS%/ >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo [OK] Port-forward established on 127.0.0.1:%PORT_OPENFAAS%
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

REM --- Ensure OpenFaaS function is up-to-date (snapshots, etc.) ---
echo [Check] Generating stack from ports.bat ...
call "%~dp0generate-stack.bat"
if %ERRORLEVEL% NEQ 0 (
    echo [WARN] generate-stack.bat failed. Using existing stack.generated.yaml.
)

echo [Check] Deploying OpenFaaS image-pipeline ...
faas-cli version >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    cd /d %PROJECT_ROOT%\openfaas
    faas-cli deploy -f stack.yaml.local >nul 2>&1
    if %ERRORLEVEL% EQU 0 (
        echo [OK] OpenFaaS function deployed / updated.
    ) else (
        echo [WARN] faas-cli deploy returned an error. Function may be outdated.
    )
    cd /d %PROJECT_ROOT%
) else (
    echo [INFO] faas-cli not found. Skipping auto-deploy.
    echo   To update the function manually, install faas-cli and run:
    echo     cd openfaas ^&^& generate-stack.bat ^&^& faas-cli deploy -f stack.yaml.local
)
echo.

REM --- Auto-generate camera config if missing ---
if not exist "%PROJECT_ROOT%\ingestion\cameras.generated.json" (
    echo [Action] Generating camera config from XML...
    cd /d %PROJECT_ROOT%
    %BACKEND_DIR%\venv\Scripts\python ingestion\generate_camera_config.py --xml-file data\Traffic_Camera_Locations_En.xml --sample 15 --seed 42 --output ingestion\cameras.generated.json
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] Failed to generate camera config.
    ) else (
        echo [OK] Camera config generated.
    )
    echo.
)

REM --- Auto-import camera metadata if DB is empty ---
echo [Check] Checking camera metadata in Postgres...
cd /d %BACKEND_DIR%
%BACKEND_DIR%\venv\Scripts\python -c "import psycopg2; conn=psycopg2.connect(host='localhost',port=%PORT_POSTGRES%,dbname='traffic_monitoring',user='traffic_user',password='traffic_password'); cur=conn.cursor(); cur.execute('SELECT COUNT(*) FROM traffic_cameras'); print(cur.fetchone()[0]); cur.close(); conn.close()" > %TEMP%\cam_count.txt 2>nul
set "CAM_COUNT="
set /p CAM_COUNT=<%TEMP%\cam_count.txt
del %TEMP%\cam_count.txt >nul 2>&1
if not defined CAM_COUNT set "CAM_COUNT=0"

if "%CAM_COUNT%"=="0" (
    echo [Action] No cameras found in DB. Importing from XML...
    cd /d %PROJECT_ROOT%
    %BACKEND_DIR%\venv\Scripts\python ingestion\import_camera_metadata.py --xml-file data\Traffic_Camera_Locations_En.xml --db-host localhost --db-port %PORT_POSTGRES%
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] Camera metadata import failed. Map may be empty.
    ) else (
        echo [OK] Camera metadata imported.
    )
    echo.
) else (
    echo [OK] %CAM_COUNT% cameras in DB.
    echo.
)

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
set CAMERA_CONFIG=%PROJECT_ROOT%\ingestion\cameras.generated.json
if not exist "%CAMERA_CONFIG%" (
    echo [WARN] Generated camera config not found: %CAMERA_CONFIG%
    echo   Falling back to cameras.example.json
    set CAMERA_CONFIG=%PROJECT_ROOT%\ingestion\cameras.example.json
)
if not exist "%CAMERA_CONFIG%" (
    echo [ERROR] Camera config not found.
    pause
    exit /b 1
)
echo [OK] Camera config: %CAMERA_CONFIG%
echo.

REM --- Auto-clear fake data if present ---
echo [Action] Checking for fake data...
cd /d %BACKEND_DIR%
venv\Scripts\python clear_fake_data.py --auto
if !ERRORLEVEL! NEQ 0 (
    echo [WARN] Failed to auto-clear fake data. Continuing anyway.
)
echo.

REM --- Ensure requests library is available (use venv python) ---
cd /d %PROJECT_ROOT%
%BACKEND_DIR%\venv\Scripts\python -c "import requests" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [Installing] Python 'requests' library into venv...
    %BACKEND_DIR%\venv\Scripts\python -m pip install -r ingestion\requirements.txt
    if !ERRORLEVEL! NEQ 0 (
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
echo   Config : %CAMERA_CONFIG%
echo   Target : %FUNCTION_URL%
echo   Press Ctrl+C to stop
echo.

%BACKEND_DIR%\venv\Scripts\python ingestion\camera_poller.py --camera-config "%CAMERA_CONFIG%" --function-url %FUNCTION_URL% --interval-sec 30

echo.
echo [Done] Camera poller stopped.
echo.
echo   Note: The OpenFaaS port-forward terminal is still running.
echo         You can close it manually if you are done.
pause
