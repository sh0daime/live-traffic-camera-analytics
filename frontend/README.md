# Frontend — Fresh Start Notes

## What You See Is Intentional, Not a Bug

When you run **[R] Fresh Start** in `start-all.bat`, the system performs a full reset: it stops all services, wipes the database, re-imports all 995 cameras from the XML feed, generates a new poller config, and redeploys the Kubernetes stack. What happens next is by design.

---

## 1. Map Shows Only Active Cameras (Not All 995)

### What you see
The **Camera Map** displays only cameras that have at least one observation. On a fresh start this is typically ~15 cameras, not all 995.

### Why this is intentional (Psychology / UX rationale)

| Design Goal | Rationale |
|---|---|
| **Positive reinforcement** | Every visible marker is colorful (green/orange/red) and represents *live, actionable data*. Users feel the system is working. |
| **Reduced cognitive load** | No dead markers force the user to wonder *"Why is this empty?"*. Every visible element provides value. |
| **Expectation management** | A traffic map creates the expectation of *traffic data*. Gray dots violate that expectation and create a "system is broken" perception. |
| **Sense of control** | Non-interactive gray dots are "dead affordances" — they look clickable but provide no value, reducing the user's feeling of control. |

The map header shows **"X active cameras with live data · Y total in system"**, so users still understand the full coverage without the visual penalty of empty markers.

### If you want to poll more cameras
Edit `ingestion/cameras.generated.json` (or increase the sample size in `generate_camera_config.py`) and restart the poller.

---

## 2. MinIO Snapshots Are Enabled by Default

The OpenFaaS image pipeline has `SNAPSHOT_STORAGE_ENABLED: "true"` in `openfaas/stack.yaml`.

Fresh Start deploys MinIO automatically. When the poller starts (`start-poller.bat`), it attempts to auto-redeploy the OpenFaaS function so the updated config takes effect.

### If snapshots are still not working
- Ensure `faas-cli` is installed so `start-poller.bat` can auto-redeploy.
- Or redeploy manually:
  ```bash
  cd openfaas
  faas-cli deploy -f stack.yaml
  ```
- Ensure MinIO is reachable inside the cluster (`traffic-minio.default.svc.cluster.local:9000`).

---

## 3. Predictions Are Not Instant

The Spark prediction job is deployed as a **CronJob** that runs every 5–10 minutes. It requires a minimum number of observation rows (default: 20) before it will train a model and generate predictions.

### What to expect
- After Fresh Start, the poller needs a few minutes to collect observations.
- The first CronJob run may return `"insufficient training data"`.
- Predictions will appear automatically once enough data is collected.

### To trigger predictions manually (optional)
The CronJob will run automatically. If you want to force an early run:
```bash
kubectl create job --from=cronjob/traffic-spark-prediction manual-prediction-$(date +%s)
```
Or select option **[6] Run Prediction** in `start-all.bat`.

---

## Quick Troubleshooting

| Symptom | Likely Cause | Fix |
|---|---|---|
| Map shows very few markers | Only ~15 cameras are polled by default | Wait for poller, or expand `cameras.generated.json` |
| Snapshots page is empty | OpenFaaS function not redeployed after config change | Restart poller (auto-redeploys), or run `faas-cli deploy` manually |
| Predictions page is empty | Not enough observation rows yet | Wait 5–10 min for CronJob to auto-trigger |

---

## Architecture Recap

```
Poller (15 cameras)  ──►  PostgreSQL  ◄──  FastAPI Backend  ◄──  React Frontend
                                 ▲
                                 └──  Spark CronJob (predictions)
                                 └──  OpenFaaS / YOLO (image pipeline)
                                 └──  MinIO (snapshots)
```

All endpoints in `main.py` have **graceful degradation** — if a table, view, or column does not exist, the API returns empty arrays or sensible defaults instead of crashing.
