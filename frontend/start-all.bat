@echo off
setlocal EnableDelayedExpansion

REM --- Port configuration (edit ports.bat to change) ---
call "%~dp0ports.bat"

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..
set BACKEND_DIR=%SCRIPT_DIR%backend

:menu
cls
echo ============================================
echo   Traffic Analytics - Launch Menu
echo ============================================
echo.
echo   [1] Dev Mode
echo       - Postgres port-forward (localhost:%PORT_POSTGRES%)
echo       - FastAPI Backend (http://127.0.0.1:8000)
echo       - React Frontend (http://localhost:3000)
echo.
echo   [2] Poller Mode
echo       - OpenFaaS port-forward (localhost:%PORT_OPENFAAS%)
echo       - Camera Poller (real traffic data)
echo.
echo   [3] Full Stack
echo       - Dev Mode + Poller Mode (everything)
echo.
echo   [R] Fresh Start
echo       - Stop all, clear old data, import cameras,
echo         generate config, then start Full Stack
echo.
echo   [4] Monitoring
echo       - Deploy Prometheus + Grafana
echo       - Port-forward Grafana (http://localhost:%PORT_GRAFANA%)
echo.
echo   [5] Stop All
echo       - Kill all terminals and background processes
echo.
echo   [6] Run Prediction
echo       - Trigger Spark prediction job once
echo.
echo   [7] Schedule
echo       - Enable / disable hourly prediction CronJob
echo.
echo   [S] System Status
echo       - YOLO pods, HPA, DB stats
echo.
echo   [Q] Quit
echo.
echo ============================================
set /p CHOICE="Choose (1-7, R, S, Q): "

if /i "%CHOICE%"=="1" goto dev_mode
if /i "%CHOICE%"=="2" goto poller_mode
if /i "%CHOICE%"=="3" goto full_stack
if /i "%CHOICE%"=="R" goto fresh_start
if /i "%CHOICE%"=="4" goto monitoring
if /i "%CHOICE%"=="5" goto stop_all
if /i "%CHOICE%"=="6" goto run_prediction
if /i "%CHOICE%"=="7" goto schedule
if /i "%CHOICE%"=="S" goto system_status
if /i "%CHOICE%"=="Q" goto quit

echo.
echo [ERROR] Invalid choice. Please enter 1-7, R, S, or Q.
timeout /t 2 /nobreak >nul
goto menu

:dev_mode
echo.
echo [Launch] Starting Dev Mode...
start "Dev Mode" cmd /k "cd /d %~dp0 && start-dev.bat"
echo [OK] Dev Mode launched in new window.
echo.
echo   Frontend : http://localhost:3000
echo   Backend  : http://127.0.0.1:8000
echo   Postgres : localhost:%PORT_POSTGRES%
echo.
pause
goto menu

:poller_mode
echo.
echo [Launch] Starting Poller Mode...
start "Poller Mode" cmd /k "cd /d %~dp0 && start-poller.bat"
echo [OK] Poller Mode launched in new window.
echo.
echo   OpenFaaS : http://localhost:%PORT_OPENFAAS%
echo   Note     : Auto-clears fake data on start (--auto).
echo.
pause
goto menu

:full_stack
echo.
echo [Launch] Starting Full Stack (Dev + Poller)...
start "Dev Mode" cmd /k "cd /d %~dp0 && start-dev.bat"
timeout /t 2 /nobreak >nul
start "Poller Mode" cmd /k "cd /d %~dp0 && start-poller.bat"
echo [OK] Both Dev Mode and Poller Mode launched.
echo.
echo   Frontend : http://localhost:3000
echo   Backend  : http://127.0.0.1:8000
echo   Postgres : localhost:%PORT_POSTGRES%
echo   OpenFaaS : http://localhost:%PORT_OPENFAAS%
echo.
pause
goto menu

:fresh_start
echo.
echo ============================================
echo   Fresh Start
echo ============================================
echo.
echo This will:
echo   1. Stop all running services
echo   2. Fix Kubernetes connectivity if needed
echo   3. Optionally clear old observation data
echo   4. Import camera metadata from XML (if missing)
echo   5. Generate camera config from XML (if missing)
echo   6. Deploy MinIO snapshot storage (if missing)
echo   7. Deploy Spark prediction CronJob (if missing)
echo   8. Deploy HPA autoscaling for YOLO (if missing)
echo   9. Start Dev Mode + Poller Mode
echo.

set /p CONFIRM="Continue? (y/N): "
if /i not "%CONFIRM%"=="y" goto menu

REM --- Step 1: Stop all ---
echo.
echo [1/9] Stopping all services...
cd /d %~dp0
call stop-all.bat --no-pause
timeout /t 3 /nobreak >nul

REM --- Step 1b: Aggressively free up ports (kubectl processes may linger) ---
echo.
echo [1b/9] Clearing stale port-forwards...
for %%P in (!PORT_POSTGRES! !PORT_MINIO_API! !PORT_MINIO_CONSOLE! !PORT_OPENFAAS!) do (
    for /f "tokens=5" %%a in ('netstat -ano 2^>nul ^| findstr ":%%P " ^| findstr "LISTENING ESTABLISHED"') do (
        taskkill /PID %%a /F >nul 2>&1
    )
)
timeout /t 1 /nobreak >nul

REM --- Step 1b: Ensure kubectl can connect (fix stale config) ---
echo.
echo [1b/9] Checking Kubernetes connectivity...
kubectl get nodes >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    echo [WARN] Cannot connect to Kubernetes. Refreshing minikube context...
    minikube update-context >nul 2>&1
    kubectl get nodes >nul 2>&1
    if !ERRORLEVEL! NEQ 0 (
        echo [Action] Restarting minikube to refresh cluster config...
        minikube stop >nul 2>&1
        timeout /t 2 /nobreak >nul
        minikube start
        if !ERRORLEVEL! NEQ 0 (
            echo [ERROR] Failed to start minikube.
            pause
            goto menu
        )
        echo [OK] minikube restarted.
    )
)
echo [OK] Kubernetes cluster is accessible.

REM --- Step 2: Start temporary Postgres port-forward ---
echo.
echo [2/9] Starting temporary Postgres port-forward...
start "[Temp] Postgres Port-forward" cmd /k "cd /d %PROJECT_ROOT% && echo [Postgres] Starting port-forward... && kubectl port-forward svc/traffic-postgres %PORT_POSTGRES%:%K8S_POSTGRES_PORT%"
timeout /t 3 /nobreak >nul

REM --- Step 3: Check / clear old data ---
echo.
echo [3/9] Checking database...
cd /d %BACKEND_DIR%
venv\Scripts\python -c "import psycopg2; conn=psycopg2.connect(host='localhost',port=%PORT_POSTGRES%,dbname='traffic_monitoring',user='traffic_user',password='traffic_password'); cur=conn.cursor(); cur.execute('SELECT COUNT(*) FROM traffic_observations'); print(cur.fetchone()[0]); cur.close(); conn.close()" > %TEMP%\obs_count.txt 2>nul
set "OBS_COUNT="
set /p OBS_COUNT=<%TEMP%\obs_count.txt
del %TEMP%\obs_count.txt >nul 2>&1
if not defined OBS_COUNT set "OBS_COUNT=0"

if "%OBS_COUNT%"=="0" (
    echo [OK] No old observation data.
) else (
    echo [INFO] Found %OBS_COUNT% observation rows.
    set /p CLEAR_OBS="Clear ALL old observation data? (y/N): "
    if /i "!CLEAR_OBS!"=="y" (
        cd /d %BACKEND_DIR%
        venv\Scripts\python -c "import psycopg2; conn=psycopg2.connect(host='localhost',port=%PORT_POSTGRES%,dbname='traffic_monitoring',user='traffic_user',password='traffic_password'); cur=conn.cursor(); cur.execute('DELETE FROM traffic_observations'); conn.commit(); print(f'Deleted {cur.rowcount} rows.'); cur.close(); conn.close()"
        echo [OK] Old observations cleared.
    )
)

REM --- Step 4: Import camera metadata ---
echo.
echo [4/9] Checking camera metadata...
cd /d %BACKEND_DIR%
venv\Scripts\python -c "import psycopg2; conn=psycopg2.connect(host='localhost',port=%PORT_POSTGRES%,dbname='traffic_monitoring',user='traffic_user',password='traffic_password'); cur=conn.cursor(); cur.execute('SELECT COUNT(*) FROM traffic_cameras'); print(cur.fetchone()[0]); cur.close(); conn.close()" > %TEMP%\cam_count.txt 2>nul
set "CAM_COUNT="
set /p CAM_COUNT=<%TEMP%\cam_count.txt
del %TEMP%\cam_count.txt >nul 2>&1
if not defined CAM_COUNT set "CAM_COUNT=0"

if "%CAM_COUNT%"=="0" (
    echo [Action] Importing camera metadata from XML...
    cd /d %PROJECT_ROOT%
    %BACKEND_DIR%\venv\Scripts\python ingestion\import_camera_metadata.py --xml-file data\Traffic_Camera_Locations_En.xml --db-host localhost --db-port %PORT_POSTGRES%
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] Camera metadata import failed.
    ) else (
        echo [OK] Camera metadata imported.
    )
) else (
    echo [OK] %CAM_COUNT% cameras in DB.
)

REM --- Step 5: Generate camera config ---
echo.
echo [5/9] Checking camera config...
if not exist "%PROJECT_ROOT%\ingestion\cameras.generated.json" (
    echo [Action] Generating camera config from XML...
    cd /d %PROJECT_ROOT%
    %BACKEND_DIR%\venv\Scripts\python ingestion\generate_camera_config.py --xml-file data\Traffic_Camera_Locations_En.xml --sample 15 --seed 42 --output ingestion\cameras.generated.json
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] Failed to generate camera config.
    ) else (
        echo [OK] Camera config generated.
    )
) else (
    echo [OK] Camera config exists.
)

REM --- Step 6: Deploy MinIO ---
echo.
echo [6/9] Checking MinIO snapshot storage...
kubectl get deployment traffic-minio >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    echo [Action] Deploying MinIO...
    cd /d %PROJECT_ROOT%
    kubectl apply -f deploy/minio.yaml
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] MinIO deployment failed.
    ) else (
        echo [OK] MinIO deployed.
        echo [INFO] Waiting for MinIO to start...
        timeout /t 5 /nobreak >nul
    )
) else (
    echo [OK] MinIO already deployed.
)

REM --- Step 7: Deploy Spark CronJob ---
echo.
echo [7/9] Checking Spark prediction CronJob...
kubectl get cronjob traffic-spark-prediction >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    echo [Action] Deploying Spark prediction CronJob...
    cd /d %PROJECT_ROOT%
    kubectl apply -f deploy/spark-prediction-cronjob.yaml
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] Spark CronJob deployment failed.
    ) else (
        echo [OK] Spark CronJob deployed.
    )
) else (
    echo [OK] Spark CronJob already deployed.
)

REM --- Step 8: Deploy HPA ---
echo.
echo [8/9] Checking HPA autoscaling...
kubectl get hpa yolo-hpa >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    echo [Action] Deploying YOLO HPA...
    cd /d %PROJECT_ROOT%
    kubectl apply -f deploy/yolo-hpa.yaml
    if !ERRORLEVEL! NEQ 0 (
        echo [WARN] HPA deployment failed.
    ) else (
        echo [OK] HPA deployed.
    )
) else (
    echo [OK] HPA already deployed.
)

REM --- Step 9: Close temp port-forward and start Full Stack ---
echo.
echo [9/9] Closing temp port-forward, starting Full Stack...
taskkill /FI "WINDOWTITLE eq [Temp] Postgres Port-forward*" /F /T >nul 2>&1
timeout /t 3 /nobreak >nul
start "Dev Mode" cmd /k "cd /d %~dp0 && start-dev.bat"
timeout /t 3 /nobreak >nul
start "Poller Mode" cmd /k "cd /d %~dp0 && start-poller.bat"
echo.
echo ============================================
echo   Fresh Start Complete!
echo ============================================
echo.
echo   Frontend : http://localhost:3000
echo   Backend  : http://127.0.0.1:8000
echo   Postgres : localhost:%PORT_POSTGRES%
echo   OpenFaaS : http://localhost:%PORT_OPENFAAS%
echo   MinIO    : traffic-minio:9000 (inside cluster)
echo.
echo [Next Steps]
echo   1. Wait ~30s for first camera snapshots
echo   2. Map shows active cameras only (colorful markers) with coverage context
echo   3. Predictions will auto-generate via CronJob once enough data is collected (~5-10 min)
echo   4. Snapshots are enabled by default (MinIO + OpenFaaS auto-redeployed on poller start)
echo.
pause
goto menu

:monitoring
echo.
echo [Check] Looking for Grafana...
kubectl get svc grafana -n monitoring >nul 2>&1
if !ERRORLEVEL! EQU 0 (
    echo [OK] Grafana already deployed.
    goto grafana_portforward
)

echo [INFO] Grafana not found in namespace 'monitoring'.
echo.
echo   The monitoring stack (Prometheus + Grafana) is deployed via Helm.
echo.
echo   To deploy it, run these commands:
echo     helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
echo     helm repo update
echo     kubectl create namespace monitoring
echo     helm upgrade --install traffic-monitoring prometheus-community/kube-prometheus-stack ^
echo       --namespace monitoring -f monitoring/prometheus-values.yaml
echo.
echo   Then apply custom monitors:
echo     kubectl apply -f monitoring/
echo.
echo   After that, return here and choose [4] again to port-forward.
echo.
pause
goto menu

:grafana_portforward
start "Grafana" cmd /k "echo [Grafana] Port-forwarding... && kubectl port-forward -n monitoring svc/grafana %PORT_GRAFANA%:%K8S_GRAFANA_PORT%"
echo.
echo [OK] Grafana port-forward launched.
echo   Grafana : http://localhost:%PORT_GRAFANA%
echo   Default login: admin / prom-operator
echo.
pause
goto menu

:run_prediction
echo.
echo [Check] Looking for Spark prediction CronJob...
kubectl get cronjob traffic-spark-prediction >nul 2>&1
if !ERRORLEVEL! NEQ 0 (
    echo [INFO] CronJob not found. Deploying first...
    cd /d %PROJECT_ROOT%
    kubectl apply -f deploy/spark-prediction-cronjob.yaml
    if !ERRORLEVEL! NEQ 0 (
        echo [ERROR] Failed to deploy prediction CronJob.
        pause
        goto menu
    )
    echo [OK] CronJob deployed.
    timeout /t 2 /nobreak >nul
)

echo [Launch] Triggering one-time prediction job...
kubectl create job manual-prediction --from=cronjob/traffic-spark-prediction >nul 2>&1
if !ERRORLEVEL! EQU 0 (
    echo [OK] Job started.
    echo   Check status: kubectl get jobs
    echo   Check logs  : kubectl logs job/manual-prediction
) else (
    echo [WARN] Job may already exist. Try deleting it first:
    echo     kubectl delete job manual-prediction
)
pause
goto menu

:schedule
echo.
kubectl get cronjob traffic-spark-prediction >nul 2>&1
if !ERRORLEVEL! EQU 0 (
    echo [Status] Prediction CronJob is ACTIVE.
    echo.
    kubectl get cronjob traffic-spark-prediction
    echo.
    set /p DISABLE="Disable hourly prediction? (y/N): "
    if /i "%DISABLE%"=="y" (
        kubectl delete cronjob traffic-spark-prediction
        echo [OK] CronJob deleted.
    )
) else (
    echo [Status] Prediction CronJob is NOT deployed.
    set /p ENABLE="Enable hourly prediction? (y/N): "
    if /i "%ENABLE%"=="y" (
        cd /d %PROJECT_ROOT%
        kubectl apply -f deploy/spark-prediction-cronjob.yaml
        echo [OK] CronJob enabled. Runs every hour.
    )
)
pause
goto menu

:system_status
echo.
echo ============================================
echo   System Status
echo ============================================
echo.

echo [YOLO Serving]
kubectl get deployment yolo-deployment -o custom-columns="REPLICAS:.spec.replicas,AVAILABLE:.status.availableReplicas" --no-headers 2>nul
if !ERRORLEVEL! NEQ 0 echo   Not deployed. Run: kubectl apply -f deploy/yolo.yaml

echo.
echo [HPA Autoscaler]
kubectl get hpa yolo-hpa --no-headers 2>nul
if !ERRORLEVEL! NEQ 0 echo   Not deployed. Run: kubectl apply -f deploy/yolo-hpa.yaml

echo.
echo [OpenFaaS Gateway]
kubectl get pods -n openfaas -l app=gateway -o custom-columns="STATUS:.status.phase" --no-headers 2>nul
if !ERRORLEVEL! NEQ 0 echo   Not found

echo.
echo [Postgres]
kubectl get pods -l app=postgres -o custom-columns="STATUS:.status.phase" --no-headers 2>nul
if !ERRORLEVEL! NEQ 0 echo   Not found

echo.
echo [Prediction CronJob]
kubectl get cronjob traffic-spark-prediction --no-headers 2>nul
if !ERRORLEVEL! NEQ 0 echo   Not deployed

echo.
echo [Recent Observations]
cd /d %BACKEND_DIR%
venv\Scripts\python -c "import psycopg2; conn=psycopg2.connect(host='localhost',port=%PORT_POSTGRES%,dbname='traffic_monitoring',user='traffic_user',password='traffic_password'); cur=conn.cursor(); cur.execute('SELECT COUNT(*), MAX(captured_at) FROM traffic_observations'); r=cur.fetchone(); print(f'  Total: {r[0]:,} rows'); print(f'  Latest: {r[1]}'); cur.close(); conn.close()" 2>nul
if !ERRORLEVEL! NEQ 0 echo   DB not reachable (is Postgres port-forward running?)

echo.
pause
goto menu

:stop_all
echo.
cd /d %~dp0
stop-all.bat
goto menu

:quit
echo.
echo Goodbye!
timeout /t 1 /nobreak >nul
exit /b 0
