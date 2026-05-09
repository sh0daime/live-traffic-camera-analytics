# Kubernetes resources referenced by monitoring manifests

These names match YAML checked into **this repository** (`deploy/`, `openfaas/stack.yaml`, etc.). If your cluster uses different namespaces or release names, update Grafana regex filters or PromQL as noted in `useful-promql.md`.

| Concern | Namespace | Kind | Name / selector | Notes |
| -------- | ---------- | ----- | ---------------- | ----- |
| Postgres workload | default (`deploy/postgres.yaml` has no `metadata.namespace`) | Deployment | `traffic-postgres` | Pod label `app: traffic-postgres` |
| Postgres API | default | Service | `traffic-postgres` | Port **5432** (CLI/psql examples use port-forward from README root) |
| Postgres credentials | default | Secret | `traffic-postgres-secret` | Keys `POSTGRES_USER`, `POSTGRES_PASSWORD`, `POSTGRES_DB` |
| YOLO serving | default | Deployment | `yolo-deployment` | Pod label `app: yolo-serving`; CPU/mem requests in `deploy/yolo.yaml` for HPA |
| YOLO HPA | default | HorizontalPodAutoscaler | `yolo-deployment-hpa` | Scales `yolo-deployment` on CPU **Utilization** (see `deploy/yolo-hpa.yaml`, `autoscaling/README.md`) |
| YOLO service | default | Service | `yolo-service` | Port **8501** (OpenFaaS `YOLO_URL` points here) |
| Spark prediction batch | default | CronJob | `traffic-spark-prediction` | Creates Jobs/pods named `traffic-spark-prediction-*` |
| Spark image | default | Container in CronJob pod | `traffic-spark-prediction` | Image tag set in `deploy/spark-prediction-cronjob.yaml` |
| OpenFaaS gateway | **openfaas** | Deployment / Service | `gateway` | Public/API port **8080** (`openfaas/README.md`). **Prometheus metrics:** pod port **`gw-metrics` → 8082**, `/metrics` (not exposed on the Service—use `podmonitor-openfaas-gateway.yaml`) |
| OpenFaaS function | typically **openfaas-fn** | Function / Pod prefix | **`image-pipeline`** | Named in `openfaas/stack.yaml`; pods often `image-pipeline-*` |
| Postgres exporter (added here) | default | Deployment / Service | `traffic-postgres-exporter` | Scrapes metrics on port **9187** |
| Monitoring stack | **monitoring** | Helm release | `traffic-monitoring` (`kube-prometheus-stack`) | Grafana Service `traffic-monitoring-grafana` (via `fullnameOverride`) |

## Camera poller

**Not deployed by this repo’s Kubernetes manifests.** Ingestion runs as **`ingestion/camera_poller.py`** on the host (see root `README.md`). Host-side CPU/memory will not appear in kube-state-metrics or cAdvisor unless you containerize and deploy it later.
