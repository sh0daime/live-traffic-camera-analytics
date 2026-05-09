[![Review Assignment Due Date](https://classroom.github.com/assets/deadline-readme-button-22041afd0340ce965d47ae6ef1cefeee28c7c493a6346c4f15d667ab976d596c.svg)](https://classroom.github.com/a/rq4uekxF)

# Large-Scale Traffic Camera Image Processing for Traffic Analytics

The goal is to provide an open-source replacement for [AWS Image Processing Application](https://github.com/aws-samples/lambda-refarch-imagerecognition) but have a focus on traffic camera data processing. 

Basically it involves the following step

1. Edge traffic cameras continues to upload image to S3 storage in large scale (simulated by a python scripts that emitting real-time traffic CCTV snapshot images retrived from [HK OpenData Platform](https://data.gov.hk/en-data/dataset/hk-td-tis_2-traffic-snapshot-images))
2. The upload triggers a serverless function (deployed in OpenFaas, replacing AWS Lambda) that processes one image. It will call several other services for analytics (step 3). 
3. The serverless functions will mainly call the computer vision model (YOLO) deployed in the cluster, as a replacement of AWS rekognition. It will analyze the number of cars in the image and return to the serverless function. (Can have more analysis and processing in parallel)
4. The serverless functions store the analytics result (mainly the location, time and number of cars) into a Postgres database (as a replacement of AWS dynamodb). 
5. Historical data is visualized in a frontend (also deployed as a serverless function in openfaas; or in other methods) that visualize the traffic trend in different regions and time.  

Things are decoupled and deployed in kubernetes cluster, the serverless functions and computer vision model serving can scale easily and independently, which can allow a very large parallel processing of city-wise camera images. 

# Implemented pipeline (current)

End-to-end flow after the latest changes:

**Traffic Camera Poller** (`ingestion/camera_poller.py`) → **OpenFaaS `image-pipeline` function** → **YOLO TensorFlow Serving** (`yolo-service`) → **Postgres** (`traffic_observations` time-series rows in `traffic_monitoring`)

Optional static camera metadata lives in **`traffic_cameras`** (loaded from HK government XML via `ingestion/import_camera_metadata.py`). The poller reads JSON configs (often from **`generate_camera_config.py --sample` / `--limit`**). The poller itself also accepts **`--limit`** as a runtime cap independent of config generation.

The OpenFaaS function accepts JSON (including base64 image and optional camera metadata), runs YOLO inference, returns per-class vehicle counts and latencies, and (when `DB_ENABLED=true`) inserts a row into Postgres. If Postgres is unreachable, inference still succeeds and the response includes `db_inserted: false` and a short `db_error` message. The function does **not** require `traffic_cameras` to exist.

Database schema is defined in `db/schema.sql`. Kubernetes applies the same schema on first startup via `deploy/postgres.yaml` (mounted into the Postgres image `docker-entrypoint-initdb.d`). **Existing** Postgres volumes created before the `traffic_cameras` table was added need a one-time apply of the new DDL (re-run the `CREATE TABLE` / index statements from `db/schema.sql`, or recreate the database).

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

- Serverless **image-pipeline** function: HTTP ingress, YOLO call, vehicle breakdown (car / motorcycle / bus / truck), latencies, optional **Postgres** persistence (env-configured).
- **YOLO** model service (see `deploy/yolo.yaml` and `/tfserving`).
- **Postgres** for analytics storage (see `deploy/postgres.yaml`).
- **Camera poller** for continuous ingestion simulation (see `ingestion/`).
- **Camera XML → `traffic_cameras` + filtered JSON configs** (`ingestion/import_camera_metadata.py`, `ingestion/generate_camera_config.py`, `data/`).
- Frontend / historical visualization (step 5) not implemented yet.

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

## 3 Deploy OpenFaas Serverless Function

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

## 4 Port-forward OpenFaaS gateway (local testing)

**D. Port forward OpenFaaS gateway:**

```bash
kubectl port-forward -n openfaas svc/gateway 8080:8080
```

Then use `http://127.0.0.1:8080/function/image-pipeline` as the function URL from your machine.

## 5 Testing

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

## 6 Inspect Postgres data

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

**Unit tests (handler):** from `openfaas/image-pipeline`:

```bash
pip install -r requirements.txt pytest
pytest handler_test.py -v
```

Tests mock HTTP and Postgres; they do not require a live cluster.
