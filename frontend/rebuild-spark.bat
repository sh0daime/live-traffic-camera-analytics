@echo off
setlocal EnableDelayedExpansion

echo ============================================
echo   Rebuild Spark Prediction Image
echo ============================================
echo.

REM --- Check minikube ---
echo [Check] Verifying minikube...
minikube status 2>nul | findstr "host: Running" >nul 2>&1
if %ERRORLEVEL% NEQ 0 (
    echo [ERROR] minikube is not running.
    echo   Please run: minikube start
    pause
    exit /b 1
)
echo [OK] minikube is running.
echo.

REM --- Build image inside minikube's Docker ---
echo [Build] Building sh0daime/traffic-spark-prediction:latest...
echo   This will use minikube's internal Docker daemon.
echo.

set SCRIPT_DIR=%~dp0
set PROJECT_ROOT=%SCRIPT_DIR%..

cd /d %PROJECT_ROOT%
minikube image build -t sh0daime/traffic-spark-prediction:latest ./spark

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Build failed.
    pause
    exit /b 1
)

echo.
echo ============================================
echo   Build successful!
echo ============================================
echo.
echo   Image : sh0daime/traffic-spark-prediction:latest
echo   Note  : The CronJob uses imagePullPolicy: Always,
echo           so the next job run will pick up the new image automatically.
echo.
pause
