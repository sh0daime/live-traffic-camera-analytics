@echo off
set NO_PAUSE=0
if /i "%~1"=="--no-pause" set NO_PAUSE=1

echo ============================================
echo   Stopping all Traffic Analytics services
echo ============================================
echo.

REM --- Close terminals by window title ---
echo [1/9] Closing Postgres port-forward...
taskkill /FI "WINDOWTITLE eq [1] Postgres Port-forward*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] Postgres port-forward stopped.
) else (
    echo   [INFO] Postgres port-forward not found (already closed?)
)

echo [2/9] Closing MinIO port-forward...
taskkill /FI "WINDOWTITLE eq [2] MinIO Port-forward*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] MinIO port-forward stopped.
) else (
    echo   [INFO] MinIO port-forward not found (already closed?)
)

echo [3/9] Closing Backend (FastAPI)...
taskkill /FI "WINDOWTITLE eq [3] Backend (FastAPI)*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] Backend stopped.
) else (
    echo   [INFO] Backend not found (already closed?)
)

echo [4/9] Closing Frontend (Vite)...
taskkill /FI "WINDOWTITLE eq [4] Frontend (Vite)*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] Frontend stopped.
) else (
    echo   [INFO] Frontend not found (already closed?)
)

echo [5/9] Closing OpenFaaS port-forward...
taskkill /FI "WINDOWTITLE eq [0] OpenFaaS Port-forward*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] OpenFaaS port-forward stopped.
) else (
    echo   [INFO] OpenFaaS port-forward not found (already closed?)
)

REM --- Stop camera poller (runs in main terminal, not a separate window) ---
echo [6/9] Stopping camera poller...
powershell -Command "Get-CimInstance Win32_Process -Filter \"name='python.exe'\" | Where-Object {$_.CommandLine -like '*camera_poller*'} | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue; if ($?) { Write-Host \"   [OK] Camera poller stopped (PID $($_.ProcessId))\" } }"
if %ERRORLEVEL% NEQ 0 (
    echo   [INFO] Camera poller not found (already closed?)
)

echo [7/9] Closing Dev Mode launcher...
taskkill /FI "WINDOWTITLE eq Dev Mode*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] Dev Mode launcher stopped.
) else (
    echo   [INFO] Dev Mode launcher not found.
)

echo [8/9] Closing Poller Mode launcher...
taskkill /FI "WINDOWTITLE eq Poller Mode*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] Poller Mode launcher stopped.
) else (
    echo   [INFO] Poller Mode launcher not found.
)

REM --- Close temp port-forward from Fresh Start ---
echo [9/9] Closing temp Postgres port-forward...
taskkill /FI "WINDOWTITLE eq [Temp] Postgres Port-forward*" /F /T >nul 2>&1
if %ERRORLEVEL% EQU 0 (
    echo   [OK] Temp port-forward stopped.
) else (
    echo   [INFO] Temp port-forward not found (already closed?)
)

echo.
echo ============================================
echo   All services stopped!
echo ============================================
echo.
set /p STOP_MINIKUBE="Stop minikube too? (y/N): "
if /i "%STOP_MINIKUBE%"=="y" (
    echo.
    echo [Stop] Stopping minikube...
    minikube stop
    if %ERRORLEVEL% EQU 0 (
        echo [OK] minikube stopped.
    ) else (
        echo [WARN] Failed to stop minikube.
    )
)
echo.
if %NO_PAUSE%==0 pause
