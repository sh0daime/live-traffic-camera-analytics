# YOLO / TensorFlow Serving — Horizontal Pod Autoscaling (HPA)

## A. Purpose

This folder documents **Kubernetes Horizontal Pod Autoscaling** for the **YOLO / TensorFlow Serving** layer (`deploy/yolo.yaml`). Under higher camera polling concurrency, inference requests fan out through OpenFaaS to **YOLO**; scaling **YOLO** replicas spreads CPU load across multiple pods behind **`yolo-service`**.

Manifests live in **`deploy/`**:

- **`deploy/yolo-hpa.yaml`** — `HorizontalPodAutoscaler` targeting **`yolo-deployment`** on **CPU utilization**.

## B. Why scale YOLO (and not Spark / Postgres / OpenFaaS first)?

| Layer | Why HPA here is deprioritized |
| ----- | ----------------------------- |
| **Spark prediction** | Runs as a scheduled **CronJob** batch; throughput is schedule-driven, not continuous HTTP concurrency. Autoscaling that workload is a different pattern (job parallelism, queueing). |
| **Postgres** | Stateful; scaling replicas is **not** the same as scaling stateless inference pods. Avoid casual autoscaled DB replicas for this course setup. |
| **OpenFaaS `image-pipeline`** | Can be autoscaled in principle, but for this pipeline the **inference hotspot** is clearly the **YOLO model serving** pods behind **`yolo-service`**. |
| **YOLO (`yolo-deployment`)** | Stateless inference; **`yolo-service`** load-balances across pods with selector **`app: yolo-serving`**. Extra replicas directly add inference capacity. |

## C. Prerequisites

- Kubernetes cluster running (Docker Desktop / Minikube / kind / etc.).
- **`kubectl apply -f deploy/yolo.yaml`** already applied (includes **CPU/memory requests** required for CPU-based HPA).
- **Metrics Server** installed and healthy — HPA reads **`metrics.k8s.io`** (not Prometheus).
- Enough **RAM** on the host for **2–3** YOLO pods (each has a **1Gi request / 4Gi limit** in `deploy/yolo.yaml`). On tight laptops, consider **`maxReplicas: 2`** in `deploy/yolo-hpa.yaml`.
- **Prometheus/Grafana** (optional) — useful for screenshots of CPU, memory, restarts, and replica counts; **HPA itself does not use Prometheus** unless you add a custom metrics adapter.

## D. Metrics Server (required for `kubectl top` and CPU HPA)

HPA reads **resource metrics** from the **Metrics API** (`metrics.k8s.io`), served by **metrics-server**. **Prometheus/Grafana does not replace this** for built-in CPU HPA.

### Check whether it works

```bash
kubectl top nodes
kubectl top pods -n default
```

If you see **`Metrics API not available`** or **`error: Metrics API not available`**, metrics-server is missing or unhealthy. Confirm:

```bash
kubectl get apiservice v1beta1.metrics.k8s.io
kubectl get pods -n kube-system -l k8s-app=metrics-server
```

### Minikube

Enable the bundled addon (simplest):

```bash
minikube addons enable metrics-server
```

Wait until the metrics-server pod is **Running**, then retry **`kubectl top`**.

### Docker Desktop, kind, or generic clusters

Install the upstream manifest:

```bash
kubectl apply -f https://github.com/kubernetes-sigs/metrics-server/releases/latest/download/components.yaml
kubectl wait --for=condition=ready pod -l k8s-app=metrics-server -n kube-system --timeout=180s
```

On **Docker Desktop** and many **local** clusters, metrics-server fails kubelet TLS verification. Until fixed, pods may log TLS errors and **`kubectl top`** stays broken. Apply this **course/demo-only** patch (relaxes kubelet certificate checks):

```bash
kubectl patch deployment metrics-server -n kube-system --type='json' -p='[
  {"op": "add", "path": "/spec/template/spec/containers/0/args/-", "value": "--kubelet-insecure-tls"},
  {"op": "add", "path": "/spec/template/spec/containers/0/args/-", "value": "--kubelet-preferred-address-types=InternalIP,Hostname"}
]'
kubectl rollout status deployment/metrics-server -n kube-system
```

Then retry **`kubectl top nodes`** and **`kubectl top pods`**.

**Production note:** prefer proper kubelet TLS trust instead of **`--kubelet-insecure-tls`**; the patch above is for local Kubernetes only.

## E. Deploy YOLO + HPA

```bash
kubectl apply -f deploy/yolo.yaml
kubectl apply -f deploy/yolo-hpa.yaml
```

**Verify:**

```bash
kubectl get hpa
kubectl describe hpa yolo-deployment-hpa -n default
kubectl get pods -n default -l app=yolo-serving
```

Convenience targets (repo root): **`make autoscaling-install`**, **`make autoscaling-status`**.

## F. Generate load

Use the **camera poller** against your OpenFaaS gateway (forward **`8080`** if needed). Examples use configs **present in this repo** (`ingestion/*.json`).

**Heavier concurrency** (`cameras.sample450.json`):

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.sample450.json \
  --interval-sec 60 \
  --request-timeout-sec 120 \
  --max-workers 20 \
  --iterations 3
```

**Lighter run** (`cameras.example.json`):

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.example.json \
  --interval-sec 60 \
  --request-timeout-sec 120 \
  --max-workers 10 \
  --iterations 3
```

Ensure **`--function-url`** reaches the gateway (default `http://127.0.0.1:8080/function/image-pipeline`).

## G. Watch scaling

```bash
kubectl get hpa -w
kubectl get pods -n default -l app=yolo-serving -w
kubectl describe hpa yolo-deployment-hpa -n default
```

**Expected (local demo behavior):**

- Without HPA, `deploy/yolo.yaml` starts YOLO with 3 replicas for the original static baseline.
- With HPA applied, Kubernetes manages the replica count between minReplicas=1 and maxReplicas=3.
- During sustained camera polling load, HPA may keep or return YOLO to 2–3 replicas.
- After the poller stops and CPU usage remains low, HPA can scale down toward 1 replica after the scale-down stabilization window.


## H. Grafana validation

The infrastructure dashboard **`monitoring/grafana-dashboard-cloud-pipeline.json`** includes:

- YOLO pod **CPU** / **memory** / **restarts**
- **`yolo-deployment` replicas available**
- **YOLO HPA** desired/current replica panels (kube-state-metrics)

Use those panels for report/demo screenshots alongside **`kubectl get hpa`**.

## I. Troubleshooting

| Symptom | Likely cause |
| ------- | ------------- |
| **`kubectl top` fails / Metrics API not available** | Follow **§D**: Minikube addon vs upstream manifest + Docker Desktop **kubelet-insecure-tls** patch |
| HPA target CPU **`<unknown>`** | Metrics Server missing/broken, or **no CPU requests** on the YOLO container |
| HPA never scales up | Load too low vs target (**60%** of **500m** request), **`maxReplicas`** reached, or scrapes not yet reflecting usage |
| Pods **Pending** | Host lacks CPU/RAM for another replica |
| **`kubectl apply -f deploy/yolo.yaml`** resets replica count briefly | Deployment **`spec.replicas`** is reapplied; HPA reconciles again shortly |
| RAM pressure | Lower **`maxReplicas`** to **2** or reduce **`limits.memory`** only if you understand TF Serving needs |
| Grafana works but HPA does not | **Prometheus ≠ Metrics Server**; HPA needs **`metrics.k8s.io`** |

## J. Report / demo paragraph (copy-ready)

To improve scalability, we added Kubernetes Horizontal Pod Autoscaling to the YOLO / TensorFlow Serving inference layer. During high camera polling concurrency, the YOLO deployment can become the main compute bottleneck. The HPA monitors CPU utilization and automatically adjusts the number of YOLO pods within a conservative local-demo range. This demonstrates cloud-native elasticity: the system can allocate more inference capacity during load spikes and scale back down when demand decreases, while Grafana provides visibility into CPU usage, memory usage, pod replicas, and restarts.
