REM Reads PORT_MINIO_API / PORT_OPENFAAS from ports.bat and renders
REM openfaas\stack.yaml.local (your local overrides only).
REM
REM stack.yaml itself is kept as the canonical version (for other team members).
REM This script generates stack.yaml.local as your personal deploy artifact.
REM
REM Run this whenever you change MinIO / OpenFaaS ports in ports.bat:
REM   generate-stack.bat
REM
REM IMPORTANT: stack.yaml.local is generated locally — do NOT commit it to git.

@echo off
setlocal EnableDelayedExpansion

call "%~dp0ports.bat"

set "STACK_TPL=%~dp0stack.template.yaml"
set "STACK_LOCAL=%~dp0..\openfaas\stack.yaml.local"

echo [generate-stack] Rendering stack.yaml.local ...
powershell -NoProfile -Command ^
    "(Get-Content '%STACK_TPL%') -replace 'placeholder_PORT_MINIO_API', '%PORT_MINIO_API%' -replace 'placeholder_PORT_OPENFAAS', '%PORT_OPENFAAS%' | Set-Content '%STACK_LOCAL%'"

echo [generate-stack] Done: %STACK_LOCAL%
