# MinIO traffic snapshot storage

## A. Purpose

MinIO stores **raw traffic camera snapshots** so a dashboard can show recent images alongside YOLO vehicle counts **without** storing base64 or binary image data in Postgres.

## B. Architecture

```text
camera_poller
  → OpenFaaS image-pipeline
      → MinIO snapshot upload (original bytes)
      → YOLO inference
      → Postgres `traffic_observations` row (counts + snapshot reference only)
  → dashboard reads Postgres views and loads images from MinIO
```

## C. Deploy MinIO

From the repository root:

```bash
kubectl apply -f deploy/minio.yaml
kubectl get pods -l app=traffic-minio
kubectl get svc traffic-minio
```

Or use **`make storage-install`** / **`make storage-status`**.

The manifest provisions a Secret (**demo credentials only**), PVC, Deployment, Service, and an init **Job** that creates the **`traffic-snapshots`** bucket and sets **anonymous download** on it for local demos only.

**Init Job stuck (`kubectl get jobs` shows `Running` / pod `PodInitializing`):** older manifests used a BusyBox **`wget`** wait loop that can hang on some clusters. Apply the latest **`deploy/minio.yaml`** (single **`mc`** container that retries `mc alias set`), then **`kubectl delete job traffic-minio-init --ignore-not-found`** and **`kubectl apply -f deploy/minio.yaml`** again. To see logs: **`kubectl logs -l job-name=traffic-minio-init --tail=50`** (only one **`mc`** container now).

## D. Port-forward MinIO

```bash
kubectl port-forward svc/traffic-minio 9000:9000 9001:9001
```

Or:

```bash
make storage-forward
# or: ./scripts/port-forward-minio.sh
```

- **MinIO Console:** [http://localhost:9001](http://localhost:9001) — login **`traffic_minio`** / **`traffic_minio_password`** (demo only).
- **S3 API / browser object URLs (path-style):** [http://localhost:9000](http://localhost:9000)

## E. Deploy / redeploy OpenFaaS function

After changing **`handler.py`** or **`requirements.txt`**, rebuild and deploy the function image:

```bash
cd openfaas
faas-cli up
```

Or:

```bash
faas-cli build
faas-cli push
faas-cli deploy
```

**`openfaas/stack.yaml`** sets **`SNAPSHOT_STORAGE_ENABLED`** and MinIO env vars. **`SNAPSHOT_PUBLIC_BASE_URL: http://localhost:9000`** is a **local-demo** convenience: the function runs **inside the cluster**, but the stored **`snapshot_url`** points at your workstation after port-forward. If ports differ, set **`SNAPSHOT_PUBLIC_BASE_URL`** accordingly or leave it empty and build URLs in the dashboard from **`snapshot_object_key`**.

**Enable / disable snapshot uploads:** edit **`openfaas/stack.yaml`** → **`SNAPSHOT_STORAGE_ENABLED: "true"`** (uploads on) or **`"false"`** (uploads off; omitting the variable also defaults to off in **`handler.py`**). Apply with **`cd openfaas && faas-cli deploy -f stack.yaml`** — **no image rebuild** unless you changed **`handler.py`** or **`requirements.txt`**. When disabled, **`image-pipeline`** skips MinIO; new **`traffic_observations`** rows keep **`snapshot_stored = false`** and empty **`snapshot_*`** references. Optionally clear **`SNAPSHOT_PUBLIC_BASE_URL`** when turning uploads off so responses do not advertise **`snapshot_url`**.

## F. Apply schema

**New clusters:** **`deploy/postgres.yaml`** init includes snapshot columns.

**Existing Postgres volumes:** upgrade in place:

```bash
kubectl port-forward svc/traffic-postgres 15432:5432

PGPASSWORD=traffic_password psql \
  -h localhost \
  -p 15432 \
  -U traffic_user \
  -d traffic_monitoring \
  -f db/schema.sql
```

## G. Test

```bash
python ingestion/camera_poller.py \
  --camera-config ingestion/cameras.example.json \
  --iterations 1 \
  --interval-sec 10 \
  --max-workers 2
```

Poller logs include a compact **`snapshot=true`** / **`snapshot=false`** hint (no full URLs).

Query latest rows:

```sql
SELECT
  camera_id,
  captured_at,
  total_vehicle_count,
  snapshot_stored,
  snapshot_bucket,
  snapshot_object_key,
  snapshot_url
FROM latest_camera_observations
ORDER BY captured_at DESC
LIMIT 10;
```

If **`snapshot_url`** is set and MinIO is port-forwarded (and the bucket policy allows read), open the URL in a browser.

## Snapshot retention / cleanup

Continuous polling can fill the MinIO PVC. This repo uses an explicit **Kubernetes CronJob** (`deploy/minio-cleanup-cronjob.yaml`) so retention is easy to see, tune, and trigger manually on a local cluster.

**Defaults:**

- Keep snapshot objects for **48 hours** (`SNAPSHOT_RETENTION`, e.g. **`48h`**).
- Run cleanup **every 6 hours** (`0 */6 * * *`).
- Only deletes objects under **`traffic-snapshots/snapshots/`** (matches **`image-pipeline`** keys such as `snapshots/{camera_id}/{YYYY}/{MM}/{DD}/…`).
- **Does not** drop the **`traffic-snapshots`** bucket.
- **Does not** delete or update **`traffic_observations`** rows in Postgres.

Older Postgres rows may still list **`snapshot_object_key`** / **`snapshot_url`** after MinIO deletes the object; **analytics (counts, metadata, timestamps) stay valid**. Dashboards should tolerate missing binaries (see **Dashboard integration** below).

**Alternative — native MinIO ILM:** you can expire by whole-day granularity, for example:

```bash
mc ilm rule add local/traffic-snapshots --expire-days 2
```

(`expire-days` is coarse versus **`48h`**; the CronJob is simpler for course demos.) This repo does **not** ship ILM in manifests — optional operators-side setup.

### Cleanup CronJob — install / run / inspect

Install:

```bash
kubectl apply -f deploy/minio-cleanup-cronjob.yaml
```

Or:

```bash
make storage-cleanup-install
```

Run **once** on demand (creates a one-off Job from the CronJob):

```bash
kubectl delete job traffic-minio-cleanup-manual --ignore-not-found

kubectl create job \
  --from=cronjob/traffic-minio-cleanup \
  traffic-minio-cleanup-manual
```

Or **`make storage-cleanup-run`**.

Watch logs (after the manual Job exists):

```bash
kubectl logs job/traffic-minio-cleanup-manual -f
```

Or **`make storage-cleanup-logs`**. Expect lines showing **`Waiting for MinIO`**, **`Cleaning objects older than …`**, and **`MinIO snapshot cleanup finished.`**

CronJob / Jobs:

```bash
kubectl get cronjob traffic-minio-cleanup
kubectl get jobs | grep traffic-minio-cleanup || true
```

Or **`make storage-cleanup-status`**.

Uninstall:

```bash
kubectl delete -f deploy/minio-cleanup-cronjob.yaml --ignore-not-found
```

Or **`make storage-cleanup-uninstall`**. Removing **`deploy/minio.yaml`** (**`make storage-uninstall`**) does **not** delete this CronJob — uninstall cleanup separately if you want it gone.

### Changing retention

In **`deploy/minio-cleanup-cronjob.yaml`**, under the **`mc`** container:

```yaml
env:
  - name: SNAPSHOT_RETENTION
    value: "48h"
```

Examples **`mc`** understands include **`24h`** (tighter disk), **`48h`** (default), **`72h`** (longer demos). **`2d`** is also valid if your **`mc`** build prefers day units.

### Testing cleanup safely

**A.** Enable **`SNAPSHOT_STORAGE_ENABLED`**, run a short poller test (**§ G**) so a few objects exist under **`traffic-snapshots/snapshots/`**.

**B.** List objects (Console port-forward **§ D**, or ephemeral **`mc`** pod):

```bash
kubectl run -it --rm minio-client \
  --image=minio/mc:latest \
  --restart=Never -- sh
```

Inside the shell:

```bash
mc alias set local http://traffic-minio.default.svc.cluster.local:9000 traffic_minio traffic_minio_password
mc ls --recursive local/traffic-snapshots/snapshots/
```

**C.** To exercise deletion **without waiting 48 hours**, temporarily set **`SNAPSHOT_RETENTION: "1m"`**, re-apply the CronJob manifest, then **`make storage-cleanup-run`** (or **`kubectl create job …`** above). **Warning:** **`1m` removes recently uploaded snapshots** — **testing only**; restores **`48h`** after.

**D.** Set **`SNAPSHOT_RETENTION`** back to **`48h`** and **`kubectl apply -f deploy/minio-cleanup-cronjob.yaml`** again.

## H. Dashboard integration

Use **`latest_camera_observations`** fields:

- **`snapshot_object_key`**
- **`snapshot_url`**
- **`snapshot_stored`**

If **`snapshot_url`** is populated and MinIO is reachable from the browser, use it as the image **`src`**.

If **`snapshot_url`** is null or wrong for the environment, construct a path-style URL:

```text
{PUBLIC_MINIO_ENDPOINT}/{BUCKET}/{snapshot_object_key}
```

Example:

```text
http://localhost:9000/traffic-snapshots/snapshots/H106F/2026/05/10/120001_abcd1234.jpg
```

(URL-encode path segments if needed.)

**Stale images after cleanup:** the CronJob deletes **MinIO objects only**. Postgres keeps historical **`snapshot_url`** / **`snapshot_object_key`** values; URLs may return **404** for rows older than retention. Dashboards should:

- Prefer **recent** rows for thumbnails (e.g. **`latest_camera_observations`** or **`ORDER BY captured_at DESC`**).
- On image load failure, show a **placeholder** and still render **vehicle counts** and **metadata**.

## I. Important caveats

- **Do not** store image bytes or base64 in Postgres; only references.
- **`snapshot_url`** may be environment-specific; **`snapshot_object_key`** is stable.
- **Production:** prefer **private** buckets with **presigned URLs** or a **backend image proxy**. The init Job’s **public-read** policy is **course/local demo only**.
- More snapshots increase disk use on the MinIO PVC; apply **`deploy/minio-cleanup-cronjob.yaml`** (**`make storage-cleanup-install`**) for automatic retention (**§ Snapshot retention / cleanup**).
- Re-applying **`deploy/minio.yaml`** after the init Job has finished may require deleting the completed **`traffic-minio-init`** Job first (`kubectl delete job traffic-minio-init`).

## J. Report paragraph (copy-ready)

To support dashboard visualization of real traffic snapshots, we added a MinIO object storage layer to the pipeline. The OpenFaaS image-pipeline function uploads the original camera image to MinIO and stores only the resulting object key and URL reference in Postgres. This keeps the relational database focused on structured analytics while large binary image data is stored in S3-compatible object storage. The dashboard can then join vehicle counts, camera metadata, predictions, and image references to display both numerical analytics and the corresponding camera snapshot.
