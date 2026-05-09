# Useful PromQL snippets (kube-prometheus-stack defaults)

Prometheus from **kube-prometheus-stack** scrapes cAdvisor/kubelet (container metrics), **kube-state-metrics** (Kubernetes object state), node-exporter (host-level), plus any **ServiceMonitors** you apply (here: OpenFaaS gateway, postgres-exporter).

Adjust **namespaces**, **pod regexes**, and **deployment names** if your cluster differs from `deploy/*.yaml` (see `k8s-resources.md`).

---

## Kubernetes infrastructure

### CPU usage rate per pod (cores)

```promql
sum by (namespace, pod) (
  rate(container_cpu_usage_seconds_total{container!=""}[5m])
)
```

Shows approximate CPU cores consumed per pod from cAdvisor. **May need** `namespace=` or `pod=~` filters so the graph is readable.

---

### Memory working set per pod

```promql
sum by (namespace, pod) (
  container_memory_working_set_bytes{container!=""}
)
```

Working set is a practical RSS-like signal for “real” memory pressure.

---

### Pod restart count (kube-state-metrics)

```promql
sum by (namespace, pod) (
  kube_pod_container_status_restarts_total
)
```

Increase indicates crashes or eviction loops. **Labels:** `namespace`, `pod`, `container` exist on the underlying series; this query aggregates containers into pods.

---

### Pods not ready

```promql
sum by (namespace, pod) (
  kube_pod_status_condition{condition="Ready", status="false"}
)
```

Counts pods reporting Ready=`false`. **Kube-state-metrics version note:** some clusters still expose `kube_pod_status_ready`; if this returns nothing, try:

```promql
kube_pod_status_ready{condition="true"} == 0
```

---

### Deployment replicas unavailable

```promql
kube_deployment_status_replicas_available{deployment="yolo-deployment", namespace="default"}
```

Compare with desired replicas:

```promql
kube_deployment_spec_replicas{deployment="yolo-deployment", namespace="default"}
```

Replace **`yolo-deployment`** / **`default`** if you deploy elsewhere.

---

### Running pods per namespace

```promql
sum by (namespace) (
  kube_pod_status_phase{phase="Running"} == 1
)
```

Each pod should contribute `1` to its namespace when Running.

---

### Job failures (batch workloads)

```promql
sum by (namespace, job_name) (
  kube_job_status_failed
)
```

For CronJob-owned Jobs named like **`traffic-spark-prediction-<suffix>`**:

```promql
kube_job_status_failed{
  namespace="default",
  job_name=~"traffic-spark-prediction-.*"
}
```

**Label note:** kube-state-metrics versions sometimes add `condition="true"`; drop or add that label filter if PromQL errors.

---

### CronJob next schedule / presence

```promql
kube_cronjob_next_schedule_time{
  namespace="default",
  name="traffic-spark-prediction"
}
```

Some kube-state-metrics releases rename this family (for example `*_seconds`). If the query is empty, search Prometheus metrics UI for `kube_cronjob` and pick the equivalent timestamp gauge.

---

## OpenFaaS gateway / `image-pipeline`

Current OpenFaaS CE gateways serve **`/metrics` on port 8082** inside the gateway pod (named port `gw-metrics`). Scraping **`:8080/metrics` via the `gateway` Service returns 404. Use the **`PodMonitor`** in `monitoring/podmonitor-openfaas-gateway.yaml` so Prometheus hits **8082**. After that scrape is UP, you should see histogram metrics such as **`gateway_functions_seconds_*`**.

### Function invocation rate

```promql
sum by (function_name, code) (
  rate(gateway_functions_seconds_count{function_name=~"image-pipeline.*"}[5m])
)
```

**Meaning:** Requests per second into the gateway for that function, broken out by HTTP-style **code** label (success vs errors).  
**Adjust:** On Kubernetes, OpenFaaS often emits **`function_name="image-pipeline.openfaas-fn"`** (function plus namespace), not plain `"image-pipeline"`—use a regex like **`image-pipeline.*`** or query **`gateway_functions_seconds_count`** without filters to see exact labels.

---

### Function latency (p95)

```promql
histogram_quantile(
  0.95,
  sum by (le, function_name) (
    rate(gateway_functions_seconds_bucket{function_name=~"image-pipeline.*"}[5m])
  )
)
```

**Meaning:** Estimated 95th percentile server-side function duration as measured by the gateway.  
**Adjust:** Use the same **`function_name`** regex as for `_count` (often **`image-pipeline.openfaas-fn`**).

---

### Error-ish responses (non-200 codes)

```promql
sum by (code) (
  rate(gateway_functions_seconds_count{
    function_name=~"image-pipeline.*",
    code!="200"
  }[5m])
)
```

**Meaning:** Rate of invocations labeled with non-200 codes (exact semantics depend on gateway labeling).

---

### Gateway scrape health

```promql
up{job=~".*openfaas.*"}
```

**Meaning:** `1` if Prometheus successfully scraped that target. **Job label** depends on how Prometheus Operator names the scrape job—use Prometheus **Targets** UI and copy the label set if this regex misses.

---

## Postgres (postgres-exporter)

Assumes **`monitoring/postgres-exporter.yaml`** is applied.

### Exporter up

```promql
pg_up
```

**Meaning:** `1` if the exporter can reach Postgres and expose metrics.

---

### Active connections (database)

```promql
sum(pg_stat_database_numbackends{datname="traffic_monitoring"})
```

**Meaning:** Reported backends for database **`traffic_monitoring`** (matches `POSTGRES_DB` in `deploy/postgres.yaml`).  
**Adjust:** `datname` if you change the DB name.

---

### Database size (if collected)

```promql
pg_database_size_bytes{datname="traffic_monitoring"}
```

**Meaning:** On-disk size metric when enabled by exporter/collector settings. If absent, your exporter build may not expose it—Kubernetes-level memory panels still help.

---

## Spark CronJob pods (cAdvisor)

When a Job runs, pods usually match:

```promql
sum by (pod) (
  rate(container_cpu_usage_seconds_total{
    namespace="default",
    pod=~"traffic-spark-prediction-.*",
    container!=""
  }[5m])
)
```

**Meaning:** CPU while batch pods exist; idle CronJobs show no series until Kubernetes schedules the next Job.

---

## Horizontal Pod Autoscaler (YOLO)

These come from **kube-state-metrics** (observability only). **HPA decisions use Metrics Server (`metrics.k8s.io`)**, not Prometheus, unless you deploy a custom adapter.

Exact metric **names/labels** can vary slightly by kube-state-metrics release; use Prometheus **Metrics** browser if a query returns empty.

### HPA current replicas

```promql
kube_horizontalpodautoscaler_status_current_replicas{
  horizontalpodautoscaler="yolo-deployment-hpa",
  namespace="default"
}
```

### HPA desired replicas

```promql
kube_horizontalpodautoscaler_status_desired_replicas{
  horizontalpodautoscaler="yolo-deployment-hpa",
  namespace="default"
}
```

### HPA target metric status (CPU/memory/external — series shape varies)

```promql
kube_horizontalpodautoscaler_status_target_metric{
  horizontalpodautoscaler="yolo-deployment-hpa",
  namespace="default"
}
```

**Note:** Some clusters expose target condition metrics under different names (for example `kube_horizontalpodautoscaler_spec_*` or status condition metrics). Prefer **`kubectl describe hpa yolo-deployment-hpa`** when debugging scaling decisions.

---

## Metrics-server vs Prometheus

**Prometheus does not rely on Kubernetes metrics-server** for these scrapes. metrics-server feeds `kubectl top`; Prometheus uses its own exporters (cAdvisor/kube-state-metrics/node-exporter). If `kubectl top` fails, your infra dashboards can still work once Prometheus targets are **UP**.
