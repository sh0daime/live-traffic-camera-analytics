# Minimal Makefile for COMP4651 monitoring / optional infra helpers.

HELM_RELEASE := traffic-monitoring
MONITORING_NS := monitoring

.PHONY: monitoring-install monitoring-forward-grafana monitoring-uninstall \
	autoscaling-install autoscaling-status autoscaling-watch autoscaling-uninstall \
	storage-install storage-status storage-forward storage-uninstall \
	storage-cleanup-install storage-cleanup-run storage-cleanup-logs storage-cleanup-status storage-cleanup-uninstall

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

storage-install:
	kubectl apply -f deploy/minio.yaml

storage-status:
	kubectl get pods -l app=traffic-minio
	kubectl get svc traffic-minio

storage-forward:
	kubectl port-forward svc/traffic-minio 9000:9000 9001:9001

storage-uninstall:
	kubectl delete -f deploy/minio.yaml --ignore-not-found

storage-cleanup-install:
	kubectl apply -f deploy/minio-cleanup-cronjob.yaml

storage-cleanup-run:
	kubectl delete job traffic-minio-cleanup-manual --ignore-not-found
	kubectl create job --from=cronjob/traffic-minio-cleanup traffic-minio-cleanup-manual

storage-cleanup-logs:
	kubectl logs job/traffic-minio-cleanup-manual -f

storage-cleanup-status:
	kubectl get cronjob traffic-minio-cleanup
	kubectl get jobs | grep traffic-minio-cleanup || true

storage-cleanup-uninstall:
	kubectl delete -f deploy/minio-cleanup-cronjob.yaml --ignore-not-found
