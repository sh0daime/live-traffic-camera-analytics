@echo off
REM =============================================================================
REM Port Configuration — Edit ONLY this file to change port numbers.
REM All .bat scripts and stack.yaml read from these values.
REM =============================================================================

REM --- Local port-forwards (kubectl maps these to K8s internal ports) ---
REM Postgres: local -> K8s service 5432
set PORT_POSTGRES=15432

REM MinIO: local API port -> K8s MinIO service 9000
set PORT_MINIO_API=31090

REM MinIO: local Console port -> K8s MinIO service 9001
set PORT_MINIO_CONSOLE=31091

REM OpenFaaS gateway: local -> K8s gateway service 8080
set PORT_OPENFAAS=8081

REM Grafana: local -> K8s service 3000
set PORT_GRAFANA=3001

REM --- Internal K8s container ports (DO NOT change) ---
set K8S_POSTGRES_PORT=5432
set K8S_MINIO_API_PORT=9000
set K8S_MINIO_CONSOLE_PORT=9001
set K8S_OPENFAAS_PORT=8080
set K8S_GRAFANA_PORT=3000
