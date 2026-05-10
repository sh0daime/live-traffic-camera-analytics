# Minimal Makefile for COMP4651 monitoring helpers (optional).

HELM_RELEASE := traffic-monitoring
MONITORING_NS := monitoring

.PHONY: monitoring-install monitoring-forward-grafana monitoring-uninstall \
	autoscaling-install autoscaling-status autoscaling-watch autoscaling-uninstall

monitoring-install:
	./scripts/install-monitoring.sh

monitoring-forward-grafana:
	./scripts/port-forward-grafana.sh

monitoring-uninstall:
	kubectl delete -f monitoring/podmonitor-openfaas-gateway.yaml --ignore-not-found
	kubectl delete -f monitoring/servicemonitor-postgres.yaml --ignore-not-found
	kubectl delete -f monitoring/postgres-exporter.yaml --ignore-not-found
	helm uninstall $(HELM_RELEASE) --namespace $(MONITORING_NS) || true

autoscaling-install:
	kubectl apply -f deploy/yolo.yaml
	kubectl apply -f deploy/yolo-hpa.yaml

autoscaling-status:
	kubectl get hpa -n default
	kubectl describe hpa yolo-deployment-hpa -n default || true
	kubectl get pods -n default -l app=yolo-serving

autoscaling-watch:
	kubectl get hpa -n default -w

autoscaling-uninstall:
	kubectl delete -f deploy/yolo-hpa.yaml --ignore-not-found
