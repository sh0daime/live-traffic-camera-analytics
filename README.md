[![Review Assignment Due Date](https://classroom.github.com/assets/deadline-readme-button-22041afd0340ce965d47ae6ef1cefeee28c7c493a6346c4f15d667ab976d596c.svg)](https://classroom.github.com/a/rq4uekxF)

# Large-Scale Traffic Camera Image Processing for Traffic Analytics

The goal is to provide an open-source replacement for [AWS Image Processing Application](https://github.com/aws-samples/lambda-refarch-imagerecognition), focused on traffic camera data.

**Original blueprint (conceptual parity with the AWS reference):**

1. Edge traffic cameras continually upload images to object storage at scale (simulated here by fetching real-time CCTV snapshots from the [HK OpenData Platform](https://data.gov.hk/en-data/dataset/hk-td-tis_2-traffic-snapshot-images)).
2. Processing is triggered server-side (Here: **OpenFaaS**, standing in for AWS Lambda).
3. Inference calls a deployed vision stack (Here: **YOLO via TensorFlow Serving**, standing in for AWS Rekognition) for vehicles per class (car / motorcycle / bus / truck).
4. Results are persisted (Here: **Postgres** replaces DynamoDB)—time-series **observations**, optional **static camera metadata**, and (downstream of ingest) optional **forecasting / evaluation** rows.
5. Historical trends surfaced in analytics / dashboards — **implemented** (see **`frontend/README.md`**); Postgres **views** and direct queries still available as fallback.

Things are **decoupled** on Kubernetes: serverless handlers, CV serving, database, and the batch Spark workload can evolve and scale independently for city-scale camera fleets.

---

**What’s actually wired in this repository (beyond the analogy):**

| Layer | Status |
|--------|--------|
| Live image path | **Poller → OpenFaaS `image-pipeline` → YOLO → Postgres `traffic_observations`** (+ optional **MinIO** snapshot bytes — **[storage/README.md](storage/README.md)**) |
| Camera metadata | Optional **`traffic_cameras`** (+ XML import, JSON camera configs) |
| Batch analytics | **`spark/`** job retrains **each run on current observation history**, writes **`traffic_predictions`**, **`traffic_model_metrics`**, runs **backtests** → **`traffic_prediction_backtests`**; scheduled via **`deploy/spark-prediction-cronjob.yaml`** |
| Infrastructure observability | **Prometheus + Grafana** (`kube-prometheus-stack`), ServiceMonitors/PodMonitors, optional Postgres exporter — install/runbook **[monitoring/README.md](monitoring/README.md)** |
| YOLO autoscaling (optional) | **Horizontal Pod Autoscaler** on **`yolo-deployment`** (CPU) — manifests **`deploy/yolo-hpa.yaml`**, prerequisites (**metrics-server**), load tests — **[autoscaling/README.md](autoscaling/README.md)** |
| MinIO snapshots (optional) | **S3-compatible** object storage for raw camera images; **`traffic_observations`** stores **references only** (`snapshot_*` columns), not image bytes — **`deploy/minio.yaml`**, **`make storage-*`**, **[storage/README.md](storage/README.md)** |
| MinIO snapshot cleanup (optional) | **CronJob** removes objects under **`traffic-snapshots/snapshots/`** older than **48h** (every **6h**) so the PVC does not grow forever — **`deploy/minio-cleanup-cronjob.yaml`**, **`make storage-cleanup-*`** — **[storage/README.md](storage/README.md)** |
| Human-facing analytics UI | **Implemented** — React + FastAPI dashboard in **`frontend/`** (see **`frontend/README.md`** for setup); **`latest_camera_observations`** still available for ad-hoc queries. |

---

# Implemented pipeline (current)

End-to-end flow after the latest changes:

**Live path:** **Traffic Camera Poller** (`ingestion/camera_poller.py`) → **OpenFaaS `image-pipeline`** → optional **MinIO** snapshot upload (`traffic-snapshots`) → **YOLO TensorFlow Serving** (`yolo-service`) → **`traffic_observations`** in Postgres (`traffic_monitoring` database), with **snapshot references only** (no image blobs in the database).

**Human-facing dashboard:** **`frontend/`** — React + FastAPI analytics UI; see **`frontend/README.md`** for interactive launch menu (`start-all.bat`) or manual terminal setup.

**Operations (optional, separate installs):** **[Prometheus / Grafana](monitoring/README.md)** for Kubernetes and pipeline infra metrics (distinct from a future traffic analytics UI). **[YOLO CPU autoscaling](autoscaling/README.md)** via **`deploy/yolo-hpa.yaml`** (requires **metrics-server**). **[MinIO snapshot storage](storage/README.md)** via **`deploy/minio.yaml`** (`make storage-install`); optional **[snapshot retention CronJob](storage/README.md)** **`deploy/minio-cleanup-cronjob.yaml`** (`make storage-cleanup-install`).

**Batch path (Spark, optional CronJob):** reads **`traffic_observations`** (+ **`traffic_cameras`** joins), retrains **from scratch each run on the observation history snapshot** in the DB at that moment, appends **`traffic_predictions`**, **`traffic_model_metrics`**, evaluates past forecasts into **`traffic_prediction_backtests`** (when enabled). Artifact: **`spark/traffic_prediction_job.py`**, schedule **`deploy/spark-prediction-cronjob.yaml`** → CronJob **`traffic-spark-prediction`**.

**Postgres artifact summary** (DDL in **`db/schema.sql`**; kube init via **`deploy/postgres.yaml`**): **`traffic_observations`** (YOLO counts + optional **`snapshot_*`** references to MinIO, **not** raw images), **`traffic_cameras`**, **`traffic_predictions`**, **`traffic_model_metrics`**, **`traffic_prediction_backtests`**; analytical **views** (e.g. **`latest_camera_observations`**, **`latest_traffic_predictions`**, **`latest_prediction_backtest_summary`**) for dashboards/queries — see schema file for full list.

Optional static camera metadata lives in **`traffic_cameras`** (loaded from HK government XML via `ingestion/import_camera_metadata.py`). The poller reads JSON configs (often from **`generate_camera_config.py --sample` / `--limit`**). The poller itself also accepts **`--limit`** as a runtime cap independent of config generation.

The OpenFaaS function accepts JSON (including base64 image and optional camera metadata), optionally uploads the **original** snapshot bytes to **MinIO** (`SNAPSHOT_STORAGE_ENABLED`), runs YOLO inference, returns per-class vehicle counts and latencies, and (when `DB_ENABLED=true`) inserts a row into Postgres including **snapshot reference fields** (`snapshot_bucket`, `snapshot_object_key`, `snapshot_url`, …). If Postgres or MinIO is unreachable, inference can still succeed; failed optional persistence is surfaced in the JSON (`db_inserted`, `snapshot_stored`, `snapshot_error`, …). The function does **not** require `traffic_cameras` to exist.

Database schema is defined in `db/schema.sql`. Kubernetes applies the same schema on first startup via `deploy/postgres.yaml` (mounted into the Postgres image `docker-entrypoint-initdb.d`). **Existing** Postgres volumes created before the `traffic_cameras` table was added need a one-time apply of the new DDL (re-run the `CREATE TABLE` / index statements from `db/schema.sql`, or recreate the database).

## Spark-Based Traffic Prediction Pipeline

The Spark job performs **scheduled batch prediction**: it periodically reads accumulated rows in Postgres, retrains/evaluates a supervised model over that history, and writes short-range future vehicle-count predictions back to Postgres. It does **not** replace the **live OpenFaaS + YOLO** image-processing path near real-time; that path captures images and appends **`traffic_observations`**, while this CronJob is a downstream batch forecaster built on those observations.

**Runbook (all CLI flags, `spark-submit`, Docker):** [spark/README.md](spark/README.md)

As an optional batch layer, the repo includes a Spark job that trains a simple supervised model over historical Postgres observations and emits short-range camera-level forecasts. This is **not** true roadway congestion derived from speeds or travel time; it predicts **YOLO-derived vehicle counts** aggregated into time buckets on each camera channel, then derives a coarse **traffic-density proxy** (“low”, “medium”, “high”).

**Congestion labels.** The congestion level is a camera-level traffic-density proxy derived from predicted (or actual) vehicle count. The implementation uses a **hybrid absolute + percentile** rule so that very small fractional predictions (for example well under 1 vehicle) are always **low**, instead of being labeled **high** purely because historical percentiles were near zero.

**Effective forecast horizon.** The job converts requested `--horizon-minutes` into an integer number of `--bucket-minutes` steps (`horizon_steps = round(...)`). **`effective_horizon_minutes = horizon_steps × bucket_minutes`** is what the model uses as the supervised lead target, what is stored as **`horizon_minutes`** on each prediction row, and how **`target_time`** is computed (**`bucket_ts` + effective_horizon**), keeping training, persistence, and backtesting aligned. If the requested horizon is **not** divisible by the bucket width, the effective horizon may differ slightly from the CLI value (for example 15 minutes requested with 2-minute buckets → **8** steps → **16** effective minutes); startup logs print **requested** vs **effective**.

For the **simplest demo** (requested horizon matches stored horizon), use **`--horizon-minutes 15`** with **`--bucket-minutes 1`**.

- The job reads `traffic_observations` and joins `traffic_cameras` metadata over JDBC.
- It buckets `captured_at` by `--bucket-minutes`, averages `total_vehicle_count` per bucket, and builds lag, rolling, and calendar features plus a `lead(...)` target **`horizon_steps`** buckets ahead, where **`horizon_steps`** derives from the requested horizon and bucket size; the **stored** **`horizon_minutes`** and **`target_time`** use the **effective** horizon described above.
- It fits a **Spark MLlib** `RandomForestRegressor` (with `StringIndexer` on `camera_id`, `region`, `district` when present) using a chronological ~80%/20% train-test split across all clean rows for evaluation metrics.
- It writes forecasts to **`traffic_predictions`**, appends **`traffic_model_metrics`**, and does **not** delete older prediction rows yet.
- Each CronJob run **backtests earlier predictions** whose **`target_time`** has already matured: it selects rows not yet recorded in **`traffic_prediction_backtests`**, joins them to the same **`aggregated`** bucketed YOLO vehicle counts (**`camera_id`** + **`target_time`** = **`bucket_ts`**), derives **absolute / squared errors** and congestion labels versus **actual_vehicle_count**, and appends **`traffic_prediction_backtests`**. **`latest_prediction_backtest_summary`** summarizes MAE, RMSE, and congestion hit-rate per model/version/horizon.
- A convenience view **`latest_traffic_predictions`** joins the latest prediction per camera to static camera dimensions for dashboards.
- The Kubernetes manifest **`deploy/spark-prediction-cronjob.yaml`** runs the job periodically as **`traffic-spark-prediction`**, using **Spark local mode inside the CronJob pod** (simple MVP; executor pods via native Spark-on-Kubernetes would be a later extension).

**Behavioral notes:**

- With **few** accumulated observations per camera, evaluation may still run, but forecasts are unreliable; if there are **fewer clean rows than** `--min-training-rows` after dropping incomplete lag/target rows, the job **exits cleanly**, logs a warning, optionally records a **`traffic_model_metrics`** row noting insufficient training data (`--dry-run` skips JDBC writes entirely).
- If cameras lack enough history for lag/rolling features (**no inference-ready rows**), the job still **exits 0**, logs **`INSUFFICIENT_INFERENCE_ROWS`**, writes a **`traffic_model_metrics`** row (unless `--dry-run`), and skips **`traffic_predictions`** writes.
- **Backtesting** only creates rows once a **`target_time`** satisfies **`≤ now − --backtest-grace-minutes`** and falls inside the **`--backtest-lookback-hours`** window, and **an observation exists in the bucket** matching that **`target_time`**. Example: **`horizon_minutes=15`** and **`backtest-grace-minutes=5`** means you normally see the first **`traffic_prediction_backtests`** rows roughly **≥ ~20 minutes** after the earliest predictions landed. Rows without matching buckets (ingest outage or rounding mismatch) are skipped until observations appear.
- Use **`--disable-backtest`** to skip DB reads/writes for backtests entirely. With **`--dry-run`**, the backtest pipelines still compute and **log**, but **`traffic_prediction_backtests`** is **not** written.
- **Meaningful** models usually need continuous poller ingestion for **several hours** or preferably **one to two days** so percentiles and lags stabilize.

### Setup commands

**1.** Apply schema updates against a Postgres you can reach (example via port-forward):

```bash
kubectl port-forward svc/traffic-postgres 15432:5432

PGPASSWORD=traffic_password psql \
  -h localhost \
  -p 15432 \
  -U traffic_user \
  -d traffic_monitoring \
  -f db/schema.sql
```

**2.** Manual / local Spark test (downloads JDBC via `--packages` unless you bake a jar):

```bash
spark-submit \
  --packages org.postgresql:postgresql:42.7.3 \
  spark/traffic_prediction_job.py \
  --db-host localhost \
  --db-port 15432 \
  --horizon-minutes 15 \
  --bucket-minutes 1
```

**3.** Build and push the CronJob container image (`spark/Dockerfile` bakes the PostgreSQL JDBC driver):

```bash
docker build -t yourdockerhubusername/traffic-spark-prediction:latest ./spark
docker push yourdockerhubusername/traffic-spark-prediction:latest
```

**4.** Deploy the CronJob (edit the image name in the manifest if needed):

```bash
kubectl apply -f deploy/spark-prediction-cronjob.yaml
```

After this, **Kubernetes runs the workload on its own**: it creates **`Job`**s on **`spec.schedule`** in that manifest (default **every 15 minutes**, `*/15 * * * *`). Verify with `kubectl get cronjobs` and `kubectl get jobs`. Step **5** is only if you want a run **now** instead of waiting for the next tick.

**5.** Trigger a one-off job from the CronJob:

```bash
kubectl create job \
  --from=cronjob/traffic-spark-prediction \
  traffic-spark-prediction-manual
```

**6.** Inspect pod logs (replace with the actual pod name if you use a generated suffix):

```bash
kubectl logs job/traffic-spark-prediction-manual
```

**7.** Query latest predictions after a successful run:

```bash
PGPASSWORD=traffic_password psql \
  -h localhost \
  -p 15432 \
  -U traffic_user \
  -d traffic_monitoring \
  -c "SELECT * FROM latest_traffic_predictions LIMIT 10;"
```

**8.** Inspect recent prediction vs. actual evaluations (requires schema applied and matured predictions):

```bash
PGPASSWORD=traffic_password psql \
  -h localhost \
  -p 15432 \
  -U traffic_user \
  -d traffic_monitoring \
  -c "SELECT * FROM traffic_prediction_backtests ORDER BY evaluated_at DESC LIMIT 20;"
```

Aggregate quality by deployed model/version:

```bash
PGPASSWORD=traffic_password psql \
  -h localhost \
  -p 15432 \
  -U traffic_user \
  -d traffic_monitoring \
  -c "SELECT * FROM latest_prediction_backtest_summary;"
```

## Camera metadata

The file **`Traffic_Camera_Locations_En.xml`** (from the [HK traffic snapshot images / camera list](https://data.gov.hk/en-data/dataset/hk-td-tis_2-traffic-snapshot-images) dataset) lists static fields per camera: region, district, description, coordinates, and image URL.

- **`traffic_cameras`** stores that static metadata (one row per `camera_id`).
- **`traffic_observations`** stores each YOLO inference result over time (counts, latencies, etc.).
- Dashboards and analytics should **`LEFT JOIN traffic_cameras`** on `camera_id` to enrich observations with location text and map coordinates. There is **no foreign key** yet so ad-hoc or test camera IDs still work.

The repo includes the HK traffic camera metadata XML under **`data/Traffic_Camera_Locations_En.xml`** (full list). Use **`generate_camera_config --limit`** / **`--sample`**, or region filters for small demos. The **`camera_poller --limit`** option caps cameras at ingest time without editing JSON.

From the repo root:

**1. Port-forward Postgres** (separate terminal):

```bash
kubectl port-forward svc/traffic-postgres 15432:5432
```

**2. Import camera metadata**

```bash
pip install -r ingestion/requirements.txt
python ingestion/import_camera_metadata.py \
  --xml-file data/Traffic_Camera_Locations_En.xml \
  --db-host localhost \
  --db-port 15432
```

**3. Generate a small polling config** (example: Hong Kong Island, first 10 only):

```bash
python ingestion/generate_camera_config.py \
  --region "Hong Kong Island" \
  --limit 10 \
  --output ingestion/cameras.hk-island.json
```

Approximate half the fleet (~450 cameras) with **stratified random** sampling (spread across regions) and optional fixed seed:

```bash
python ingestion/generate_camera_config.py \
  --xml-file data/Traffic_Camera_Locations_En.xml \
  --sample 450 \
  --seed 42 \
  --output ingestion/cameras.sample450.json
```

(use `--sample-strategy uniform` for i.i.d. random instead).

**4. Run the poller** on that subset (see **Parallel camera ingestion** below for `--max-workers`):

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.hk-island.json \
  --iterations 3 \
  --interval-sec 10 \
  --max-workers 1
```

For **continuous** collection with a **target ~2‑minute cadence between round starts**, omit `--iterations` and use `--interval-sec 120`. Use **`--max-workers`** greater than 1 to overlap camera fetches and OpenFaaS calls (bounded parallelism). Large configs still stress YOLO/Postgres if workers are high; tune **`--request-timeout-sec`** as needed.

Example (after OpenFaaS port-forward):

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.sample450.json \
  --interval-sec 120 \
  --request-timeout-sec 120 \
  --max-workers 20
```

**5. Example join query** (after `kubectl exec … psql` or via port-forward):

```sql
SELECT
    o.camera_id,
    c.description,
    c.region,
    c.district,
    c.latitude,
    c.longitude,
    o.captured_at,
    o.total_vehicle_count,
    o.car_count,
    o.motorcycle_count,
    o.bus_count,
    o.truck_count
FROM traffic_observations o
LEFT JOIN traffic_cameras c
    ON o.camera_id = c.camera_id
ORDER BY o.captured_at DESC
LIMIT 100;
```

## Parallel camera ingestion (poller)

`ingestion/camera_poller.py` can poll **many cameras concurrently** using **`ThreadPoolExecutor`**. **`--max-workers 1`** (default) preserves sequential behavior.

- **`--max-workers N`** — at most **`N`** cameras are processed **in parallel** per round (HTTP fetch + OpenFaaS JSON payload when not `--dry-run`).
- **`--limit M`** — use only the **first M cameras** from the JSON file after normalization (`0` = all). Handy so you do not accidentally run 900+ entries; independent of **`generate_camera_config --limit`**.
- **`--interval-sec`** — target **minimum time between the start of one round and the start of the next**. If wall-clock work finishes sooner, the poller **sleeps the remainder**. If the round **exceeds** the interval (common under load), it **starts the next round immediately** and logs a warning.
- End of each round: **summary statistics** (`cameras_attempted`, successes/failures, average latencies, average vehicle count on successes).

Do **not** set **`--max-workers`** extremely high on a laptop against local Kubernetes—the bottleneck shifts to **OpenFaaS / YOLO / Postgres / port-forwards**. Start with **`10`** or **`20`** and scale up while watching errors and saturation. Parallel mode is aimed at **faster ingestion** and demonstrating **elastic / scaled** backends.

**Sequential test:**

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.hk-island.json \
  --iterations 1 \
  --max-workers 1
```

**Parallel test (20 cameras, 10 workers, 3 rounds):**

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.hk-island.json \
  --iterations 3 \
  --interval-sec 120 \
  --limit 20 \
  --max-workers 10
```

**Stress-style sample (cap + concurrency):**

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.generated.json \
  --iterations 1 \
  --limit 100 \
  --max-workers 30
```

# Progress

**Completed (core analytics pipeline):**

- **OpenFaaS `image-pipeline`:** HTTP ingress, optional **MinIO** snapshot upload, YOLO call, per-class counts (car / motorcycle / bus / truck), latencies; optional Postgres insert (`DB_ENABLED`); resilience when DB or object storage fails.
- **YOLO / TensorFlow Serving** deployment (`deploy/yolo.yaml`): TensorFlow Serving behind **`yolo-service`**; resource requests for Metrics/HPA.
- **YOLO CPU autoscaling (optional):** `HorizontalPodAutoscaler` **`deploy/yolo-hpa.yaml`** — full setup, metrics-server, and load-testing notes in **[autoscaling/README.md](autoscaling/README.md)** (repo root **`make autoscaling-install`**).
- **Infrastructure monitoring (optional):** Prometheus + Grafana via Helm **`kube-prometheus-stack`**, dashboards, exporters — **[monitoring/README.md](monitoring/README.md)** (`make monitoring-install`).
- **Postgres** deployment + **full schema**: `traffic_observations` (**snapshot reference columns** for MinIO, not image blobs), `traffic_cameras`; **prediction** tables `traffic_predictions`, `traffic_model_metrics`; **backtest** table `traffic_prediction_backtests`; plus views (traffic summaries, **`latest_camera_observations`**, **`latest_traffic_predictions`**, **`latest_prediction_backtest_summary`**, …) — **`db/schema.sql`**, mirrored in **`deploy/postgres.yaml`** init ConfigMap where applicable.
- **MinIO snapshot storage (optional):** **`deploy/minio.yaml`**, **`make storage-install`** — runbook **[storage/README.md](storage/README.md)**. Optional **retention CronJob** **`deploy/minio-cleanup-cronjob.yaml`** (**48h** default, **6h** schedule), **`make storage-cleanup-install`** / **`make storage-cleanup-run`**.
- **Ingest simulation:** **`ingestion/camera_poller.py`**, **`generate_camera_config.py`**, HK XML under **`data/`**, **`import_camera_metadata.py`** for **`traffic_cameras`** upserts.
- **Spark batch forecasting + evaluation:** **`spark/traffic_prediction_job.py`** (RandomForest, lag/rolling features, effective horizon, hybrid congestion labeling, JDBC read/write); **`spark/Dockerfile`**, **`spark/requirements.txt`** (PySpark pin, JDBC image deps, **`numpy`** for MLlib); runbook **`spark/README.md`**.
- **Kubernetes scheduling:** CronJob **`traffic-spark-prediction`** — **`deploy/spark-prediction-cronjob.yaml`** (`suspend` / delete to pause; see Spark section).
- **Analytics dashboard:** React 19 + FastAPI UI in **`frontend/`** — real-time trends, Leaflet map, predictions, raw data, system health; see **`frontend/README.md`** for interactive launch menu or manual terminal setup.

# Deployment

## 1 Creating a Kubernetes Cluster and Install OpenFaas

### 1.1 Install Minikube
For convenience, use Minikube as a single-machine Kubernetes cluster for development. Follow the [Minikube start guide](https://minikube.sigs.k8s.io/docs/start/) until your cluster is running.

**kubectl:** Install the real `kubectl` binary (package manager or [official install docs](https://kubernetes.io/docs/tasks/tools/)) so your setup matches normal Kubernetes tutorials.

If you use Minikube and `kubectl` is not installed separately, you can temporarily use Minikube’s bundled client in **the current terminal only**:

```bash
alias kubectl="minikube kubectl --"
```

That alias lasts until you close the shell. To keep it, add the same line to `~/.bashrc` or `~/.zshrc`.

**Contexts:** `kubectl` does **not** automatically deploy to “the cloud.” It applies to **whichever Kubernetes cluster your current kubeconfig context points to.** For local work, typical context names include `minikube`, `docker-desktop`, or `kind-...`. Ensure you intend that cluster before running `kubectl apply`.

Check that things look right:

```bash
kubectl config current-context
kubectl get nodes
```

If the wrong cluster is selected, switch with `kubectl config use-context minikube` (or your Docker Desktop / kind context) before continuing.

### 1.2 Install OpenFaas

Make sure `kubectl` is using the intended cluster context, then run

```bash
arkade install openfaas-ce

# Check if the deployment success
kubectl rollout status -n openfaas deploy/gateway
```

## 2 Deploy Kubernetes services (YOLO and Postgres)

From the **repository root** (adjust paths if needed):

**A. Deploy YOLO:**

```bash
kubectl apply -f deploy/yolo.yaml
# Optional: Horizontal Pod Autoscaler — needs metrics-server (see §3.2 and [autoscaling/README.md](autoscaling/README.md))
kubectl apply -f deploy/yolo-hpa.yaml
```

**B. Deploy Postgres:**

```bash
kubectl apply -f deploy/postgres.yaml
```

Wait until pods are ready:

```bash
kubectl rollout status deploy/yolo-deployment
kubectl rollout status deploy/traffic-postgres
```

The Postgres service is reachable inside the cluster as `traffic-postgres.default.svc.cluster.local:5432`.

**C. Deploy MinIO (optional — traffic snapshots):**

```bash
kubectl apply -f deploy/minio.yaml
kubectl rollout status deploy/traffic-minio
```

See **[storage/README.md](storage/README.md)** and **`make storage-install`** / **`make storage-forward`**.

Optional — stop PVC growth from snapshots: **`kubectl apply -f deploy/minio-cleanup-cronjob.yaml`** or **`make storage-cleanup-install`** (default **48h** retention, runs **every 6h**; **`make storage-cleanup-run`** for a manual pass).

## 3 Observability and autoscaling (optional)

These layers are **not** required for the core ingest path but are useful for demos and coursework reports.

### 3.1 Prometheus / Grafana (infrastructure metrics)

Install **kube-prometheus-stack** into the **`monitoring`** namespace, import the infra dashboard, forward Grafana, validate scrape targets, and troubleshoot empty panels. This stack observes **pods, OpenFaaS gateway metrics, YOLO, Postgres (plus exporter), Spark CronJob signals**, etc. It does **not** replace **metrics-server** for **`kubectl top`** or Kubernetes **HPA**.

**→ Full instructions:** [monitoring/README.md](monitoring/README.md)

### 3.2 YOLO Horizontal Pod Autoscaler (CPU)

Apply **`deploy/yolo-hpa.yaml`** after **`deploy/yolo.yaml`**. **CPU-based HPA** needs **metrics-server** (`kubectl top pods` working). OpenFaaS **`image-pipeline`** scaling is separate from scaling **`yolo-deployment`**.

**→ Full instructions:** [autoscaling/README.md](autoscaling/README.md)

### 3.3 MinIO snapshot storage (object storage)

Deploy **`deploy/minio.yaml`**, port-forward **`traffic-minio`**, apply **`db/schema.sql`** on existing DBs, rebuild **`image-pipeline`** after **`requirements.txt`** changes. **`traffic_observations`** holds **`snapshot_*`** references only. Optional **object retention:** **`deploy/minio-cleanup-cronjob.yaml`** (see **[storage/README.md](storage/README.md)**).

**→ Full instructions:** [storage/README.md](storage/README.md)

## 4 Deploy OpenFaas Serverless Function

**Important:** OpenFaaS does not run `handler.py` directly from the repo. It runs a **Docker image** built from the function directory. Therefore, after modifying the function code (`handler.py`, `requirements.txt`, etc.), you must **rebuild and push** that image before deploying. Use **`faas-cli up`** for the full build-push-deploy flow, or run `faas-cli build`, `faas-cli push`, then `faas-cli deploy` in order.

**`faas-cli deploy` alone does not rebuild** the image from updated source. Skipping build/push leaves the cluster running an old image.

The Docker image name in `openfaas/stack.yaml` (e.g. `functions:...` or `docker.io/username/image:tag`) is where the image is pushed and loaded from. If you point it at a **groupmate’s Docker Hub repository**, you need **push permission** on that repo. If you see `push access denied`, either change the image name in `openfaas/stack.yaml` to **your own** Docker Hub namespace or ask the repository owner to add you as a collaborator.

To deploy the openfaas serverless functions after your image is built and pushed (see `/openfaas/README.md` for `faas-cli` details):

**C. Deploy OpenFaaS function:**

```bash
cd openfaas
# After code changes: prefer build + push + deploy, or:
faas-cli up
# If the image is already built and pushed:
faas-cli deploy
```

`openfaas/stack.yaml` sets function environment variables (YOLO URL, DB host, `DB_ENABLED`, etc.). Override defaults there or in your OpenFaaS dashboard as needed.

## 5 Port-forward OpenFaaS gateway (local testing)

**D. Port forward OpenFaaS gateway:**

```bash
kubectl port-forward -n openfaas svc/gateway 8080:8080
```

Then use `http://127.0.0.1:8080/function/image-pipeline` as the function URL from your machine.

## 6 Testing

Install Python dependencies for local scripts if needed:

```bash
pip install requests
# poller + XML import / metadata upsert (psycopg2-binary)
pip install -r ingestion/requirements.txt
```

**E. Run one shot test:**

```bash
python faas-test.py
```

**F. Run camera poller for a few rounds:**

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.example.json \
  --function-url http://127.0.0.1:8080/function/image-pipeline \
  --interval-sec 30 \
  --iterations 5 \
  --max-workers 1
```

Shorter example:

```bash
python ingestion/camera_poller.py --iterations 3 --interval-sec 10 --max-workers 4
```

## 7 Inspect Postgres data

**G. Check Postgres data:**

```bash
kubectl exec -it deploy/traffic-postgres -- psql -U traffic_user -d traffic_monitoring
```

Then run:

```sql
SELECT camera_id, captured_at, total_vehicle_count, car_count, bus_count, truck_count
FROM traffic_observations
ORDER BY captured_at DESC
LIMIT 10;
```

# Development

Please check `/openfaas` for the development of openfaas serverless functions.

Check `/tfserving` for building an image for YOLO inferencing that can work in kubernetes cluster.

The React + FastAPI dashboard lives in **`frontend/`**; see **`frontend/README.md`** for launch scripts, manual setup, and troubleshooting.

**Unit tests (handler):** from `openfaas/image-pipeline`:

```bash
pip install -r requirements.txt pytest
pytest handler_test.py -v
```

Tests mock HTTP and Postgres; they do not require a live cluster.
