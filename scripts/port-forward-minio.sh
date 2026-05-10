#!/usr/bin/env bash
set -euo pipefail
kubectl port-forward svc/traffic-minio 9000:9000 9001:9001
