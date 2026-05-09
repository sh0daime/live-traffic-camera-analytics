#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

helm repo add prometheus-community https://prometheus-community.github.io/helm-charts 2>/dev/null || true
helm repo update

kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f -

helm upgrade --install traffic-monitoring prometheus-community/kube-prometheus-stack \
  --namespace monitoring \
  -f "${ROOT}/monitoring/prometheus-values.yaml"

kubectl wait --for=condition=Established crd/servicemonitors.monitoring.coreos.com --timeout=180s
kubectl wait --for=condition=Established crd/podmonitors.monitoring.coreos.com --timeout=180s

kubectl delete servicemonitor openfaas-gateway -n monitoring --ignore-not-found

kubectl apply -f "${ROOT}/monitoring/postgres-exporter.yaml"
kubectl apply -f "${ROOT}/monitoring/servicemonitor-postgres.yaml"
kubectl apply -f "${ROOT}/monitoring/podmonitor-openfaas-gateway.yaml"

echo "Done. Grafana: kubectl port-forward -n monitoring svc/traffic-monitoring-grafana 3000:80"
