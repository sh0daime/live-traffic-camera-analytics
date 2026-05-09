# Minimal Makefile for COMP4651 monitoring helpers (optional).

HELM_RELEASE := traffic-monitoring
MONITORING_NS := monitoring

.PHONY: monitoring-install monitoring-forward-grafana monitoring-uninstall

monitoring-install:
	./scripts/install-monitoring.sh

monitoring-forward-grafana:
	./scripts/port-forward-grafana.sh

monitoring-uninstall:
	kubectl delete -f monitoring/podmonitor-openfaas-gateway.yaml --ignore-not-found
	kubectl delete -f monitoring/servicemonitor-postgres.yaml --ignore-not-found
	kubectl delete -f monitoring/postgres-exporter.yaml --ignore-not-found
	helm uninstall $(HELM_RELEASE) --namespace $(MONITORING_NS) || true
