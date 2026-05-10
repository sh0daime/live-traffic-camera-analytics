# Infrastructure monitoring (Prometheus + Grafana)

## A. Purpose

This folder adds **operational observability** for the COMP4651 cloud traffic pipeline: Kubernetes health, OpenFaaS gateway/function behavior, YOLO serving, Postgres, and the Spark prediction CronJob.

It is intentionally separate from any **traffic analytics** UI over SQL/dashboards—here we focus on **infrastructure metrics** suitable for ops screenshots and report narrative.

## B. What it monitors

| Area | What you get |
| ----- | ------------- |
| Kubernetes | Pod CPU/memory (cAdvisor), restarts, readiness signals, Deployment replicas, Job/CronJob state (kube-state-metrics) |
| OpenFaaS `image-pipeline` | Gateway histogram metrics (`gateway_functions_seconds_*`): rate, latency quantiles, status codes—when the gateway scrape works |
| YOLO / TensorFlow Serving | Pod resources & restarts for `yolo-deployment` in `default` |
| Postgres | Pod resources **and** DB signals via **postgres-exporter** (`pg_up`, backends, etc.) |
| Spark CronJob | Pod CPU/memory while Job pods run; kube-state-metrics for CronJob / Job failure gauges |
| Camera poller | **Host-side Python** in this repo (`ingestion/camera_poller.py`)—not in Kubernetes unless you deploy it; see `k8s-resources.md` |

## C. Prerequisites

- **kubectl** configured against your cluster
- **Helm 3.x**
- Core project workloads applied (`deploy/postgres.yaml`, `deploy/yolo.yaml`, `deploy/spark-prediction-cronjob.yaml`, OpenFaaS per `openfaas/README.md`)
- Enough cluster RAM for Prometheus stack (trim resources if needed)

## D. Installation steps

Add the Helm repo and install **kube-prometheus-stack** into namespace **`monitoring`**:

```bash
helm repo add prometheus-community https://prometheus-community.github.io/helm-charts
helm repo update

kubectl create namespace monitoring --dry-run=client -o yaml | kubectl apply -f -

helm upgrade --install traffic-monitoring prometheus-community/kube-prometheus-stack \
  --namespace monitoring \
  -f monitoring/prometheus-values.yaml
```

**Important:** wait until the Prometheus Operator CRDs exist before applying custom resources:

```bash
kubectl wait --for=condition=Established crd/servicemonitors.monitoring.coreos.com --timeout=120s
kubectl wait --for=condition=Established crd/podmonitors.monitoring.coreos.com --timeout=120s
```

Then deploy **postgres-exporter** (default namespace), the Postgres **ServiceMonitor**, and the OpenFaaS **PodMonitor** (namespace `monitoring`):

```bash
kubectl delete servicemonitor openfaas-gateway -n monitoring --ignore-not-found

kubectl apply -f monitoring/postgres-exporter.yaml
kubectl apply -f monitoring/servicemonitor-postgres.yaml
kubectl apply -f monitoring/podmonitor-openfaas-gateway.yaml
```

**OpenFaaS note:** current gateway builds serve `/metrics` on pod port **`gw-metrics` (8082)**, not on the Service’s HTTP port 8080—scraping `:8080/metrics` returns **404**. See `monitoring/podmonitor-openfaas-gateway.yaml`.

Convenience wrapper (same steps):

```bash
./scripts/install-monitoring.sh
# or
make monitoring-install
```

## E. Access Grafana

**Port-forward** (Service name set via `grafana.fullnameOverride` in `prometheus-values.yaml`):

```bash
kubectl port-forward -n monitoring svc/traffic-monitoring-grafana 3000:80
```

Open **http://localhost:3000**

- **User:** `admin`
- **Password:** value of `grafana.adminPassword` in `monitoring/prometheus-values.yaml` (**default `changeme`**—change it for demos).

Helm may also persist the password in a Secret (name often aligns with the Grafana deployment). To read it:

```bash
kubectl get secret -n monitoring traffic-monitoring-grafana \
  -o jsonpath="{.data.admin-password}" | base64 -d && echo
```

If that key/path differs, run `kubectl get secrets -n monitoring | grep grafana` and inspect keys (typically `admin-password`).

### PNG export (Grafana Image Renderer)

With **`grafana.imageRenderer.enabled: true`** in `monitoring/prometheus-values.yaml`, Helm installs **grafana-image-renderer** (a separate Deployment using Chromium). Grafana talks to it over the cluster network so you can **export panels as images**.

After upgrading the Helm release (same command as install):

```bash
kubectl get pods,svc -n monitoring | grep -i image-renderer
```

In Grafana UI: open a dashboard → panel menu (**⋯**) → **Share** → **Export** → render / save image (wording varies slightly by Grafana version).

If rendering fails or stays pending, check renderer logs (`kubectl logs -n monitoring deploy/traffic-monitoring-grafana-image-renderer`) and, if needed, set **`imageRenderer.networkPolicy.limitIngress: false`** under `grafana` in `prometheus-values.yaml` (strict NetworkPolicies can block Grafana → renderer).

While the renderer pod shows **`ContainerCreating`**, **`kubectl logs`** returns **BadRequest / waiting to start** — that is normal until the container is running. See **`kubectl describe pod -n monitoring -l app.kubernetes.io/name=grafana-image-renderer`** (Events at the bottom) for image pull, scheduling, or volume errors.

## F. Import the dashboard

1. Grafana → **Dashboards** → **Import**
2. Upload `monitoring/grafana-dashboard-cloud-pipeline.json`
3. Select your Prometheus datasource when prompted (usually **Prometheus**)
4. Tune variables (**Namespace**, **Pod regex**) if panels are empty—see troubleshooting below

**Dashboard title:** `COMP4651 Cloud Traffic Monitoring - Infrastructure Overview`  
**UID:** `comp4651-cloud-infra`

## G. Validate Prometheus targets

Forward Prometheus (exact Service name depends on chart version; common with these values):

```bash
kubectl get svc -n monitoring | grep prometheus

kubectl port-forward -n monitoring svc/traffic-monitoring-kube-pr-prometheus 9090:9090
```

Open **http://localhost:9090** → **Status → Targets**. Expect **UP** scrapes for kube-state-metrics, node-exporter, cAdvisor/kube endpoints, plus:

- postgres-exporter (via `ServiceMonitor` `traffic-postgres-exporter`)
- OpenFaaS gateway metrics (via `PodMonitor` `openfaas-gateway`, port **8082**)

Check custom scrape configs:

```bash
kubectl get servicemonitor,podmonitor -n monitoring
```

## H. Troubleshooting

| Symptom | What to check |
| ------- | ------------- |
| Grafana panels empty | Time range, datasource mapping on import, Prometheus actually scraping (Targets UI), workload not running |
| Wrong scope | Dashboard variables **Namespace** / **Pod regex**—try `All` namespaces or widen regex |
| ServiceMonitor / **PodMonitor** not discovered | Helm install finished? CRDs established? Values keep `serviceMonitorSelectorNilUsesHelmValues: false` and **`podMonitorSelectorNilUsesHelmValues: false`** (`monitoring/prometheus-values.yaml`) |
| Pod names mismatch | Names come from Deployments/CronJobs (`traffic-postgres-*`, `yolo-deployment-*`, `traffic-spark-prediction-*`). Adjust regex in dashboard or PromQL (`useful-promql.md`) |
| Postgres exporter **ImagePullBackOff** | The image tag must exist on Quay (for example **`v0.14.2` was never published**). Use the tag in `monitoring/postgres-exporter.yaml` (default **`v0.14.0`**) or run `docker pull quay.io/prometheuscommunity/postgres-exporter:<tag>` locally to verify |
| Postgres exporter errors | Pod logs: DSN Secret must match `traffic-postgres` Service; DB must exist; network policy blocking default-namespace traffic |
| OpenFaaS scrape **404** on `/metrics` | Gateway exposes metrics on pod port **8082** (`gw-metrics`), not Service port 8080. Apply `podmonitor-openfaas-gateway.yaml` and remove the old `ServiceMonitor` that scraped **8080**. |
| OpenFaaS PodMonitor empty | Gateway pods must have label `app=gateway` and port name `gw-metrics` (`kubectl -n openfaas get deploy gateway -o yaml`) |
| OpenFaaS Grafana empty but Prometheus has metrics | Gateway **`function_name`** is often **`image-pipeline.openfaas-fn`**, not `image-pipeline`. Dashboard queries use **`function_name=~"image-pipeline.*"`**—re-import or refresh `grafana-dashboard-cloud-pipeline.json` |
| kube-state-metrics missing | `kubectl get pods -n monitoring \| grep kube-state-metrics` |
| `kubectl top` blank | **metrics-server** issue—**unrelated** to Prometheus scrapes; infra dashboards can still work |

## I. Report / demo framing (copy-ready)

We added an observability layer using **Prometheus** and **Grafana** to monitor the operational health of the traffic monitoring pipeline. Instead of only presenting traffic analytics, this dashboard exposes cloud infrastructure signals such as **pod CPU and memory**, **container restarts**, **OpenFaaS gateway/function timings**, **Postgres health**, and **Spark CronJob execution state**. That demonstrates the system is not only functionally useful but also **observable** and easier to operate as a Kubernetes-hosted application.

## J. Uninstall (optional)

Remove custom Prometheus scrape manifests (postgres-exporter, Postgres ServiceMonitor, OpenFaaS PodMonitor) **and** the Helm release for kube-prometheus-stack. **Does not** remove Postgres / YOLO / OpenFaaS application manifests:

```bash
make monitoring-uninstall
```

Equivalent manual steps:

```bash
kubectl delete -f monitoring/podmonitor-openfaas-gateway.yaml --ignore-not-found
kubectl delete -f monitoring/servicemonitor-postgres.yaml --ignore-not-found
kubectl delete -f monitoring/postgres-exporter.yaml --ignore-not-found
helm uninstall traffic-monitoring --namespace monitoring || true
```

If you previously used an older OpenFaaS gateway ServiceMonitor, remove it once:  
`kubectl delete servicemonitor openfaas-gateway -n monitoring --ignore-not-found`

## References in-repo

- Workload name table: `k8s-resources.md`
- PromQL snippets + label caveats: `useful-promql.md`
