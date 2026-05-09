# Spark traffic prediction batch job

Batch job (Spark **`local[*]`** master: single-process local mode) that:

1. Reads **`traffic_observations`** and **`traffic_cameras`** from Postgres over JDBC.
2. Builds time-bucket features, trains a **RandomForestRegressor** (Spark MLlib), evaluates on a time-ordered holdout.
3. Appends **`traffic_predictions`** and **`traffic_model_metrics`**.
4. Optionally **backtests** prior predictions into **`traffic_prediction_backtests`** (see repo `db/schema.sql`).

High-level behavior and Kubernetes setup are described in the repo root **[README.md](../README.md)** (section *Spark-Based Traffic Prediction Pipeline*). This file is the **runbook**: flags, examples, Docker, and quirks.

---

## Prerequisites

- **Java / `JAVA_HOME`** — `spark-submit` needs a JDK. If you see `JAVA_HOME is not set`, install a JDK (e.g. OpenJDK 17) and export `JAVA_HOME` (see root README / your OS docs).
- **Apache Spark** with `spark-submit` on your `PATH`, or run via the **Docker image** below (image sets Spark + JDBC).
- **Postgres** reachable from where you run the job, with schema applied (`traffic_observations`, `traffic_cameras`, `traffic_predictions`, `traffic_model_metrics`, and backtest tables if you use backtesting).

---

## Command-line arguments

All flags below are passed **after** the script path in `spark-submit … traffic_prediction_job.py …`.

| Flag | Default | Description |
|------|---------|-------------|
| `--db-host` | `traffic-postgres.default.svc.cluster.local` | JDBC host |
| `--db-port` | `5432` | JDBC port |
| `--db-name` | `traffic_monitoring` | Database name |
| `--db-user` | `traffic_user` | JDBC user |
| `--db-password` | `traffic_password` | JDBC password |
| `--horizon-minutes` | `15` | **Requested** forecast horizon (minutes). Stored `horizon_minutes` and `target_time` use the **effective** horizon (see below). |
| `--bucket-minutes` | `2` | Aggregation bucket width (minutes) for `captured_at` → features / labels. |
| `--min-training-rows` | `100` | Minimum rows with full lag + `future_count` required to train; otherwise exit 0 and optional metrics note. |
| `--model-name` | `spark_random_forest_vehicle_count` | Written to predictions / metrics / backtests metadata. |
| `--model-version` | `v1` | Same. |
| `--max-cameras` | *(none)* | If set, keep only top *N* cameras by raw observation count (demo sizing). |
| `--dry-run` | off | Run transforms and logs; **do not** JDBC-append predictions, metrics, or backtests. |
| `--disable-backtest` | off | Skip the backtest phase entirely. |
| `--backtest-grace-minutes` | `5` | Backtest only predictions with `target_time ≤ now_UTC − grace`. |
| `--backtest-lookback-hours` | `24` | Backtest window lower bound on `target_time` (with grace upper bound). |
| `--rf-max-bins` | `512` | **RandomForest `maxBins`** — Spark requires this ≥ the distinct-count of **each** `StringIndexer` output (`camera_id`, `region`, `district`). The library default is 32; raising this avoids *categorical feature … has N values* errors when training on many cameras. |

**Authoritative help** (must match this file if we ever drift):

```bash
spark-submit spark/traffic_prediction_job.py --help
```

(`argparse` reads the same defaults as the table.)

### Effective horizon vs requested horizon

The job uses integer bucket steps ahead of the current bucket:

`horizon_steps = max(1, round(requested_horizon_minutes / bucket_minutes))`

`effective_horizon_minutes = horizon_steps × bucket_minutes`

Training label (`lead`), written **`horizon_minutes`**, **`target_time`**, and **`traffic_model_metrics.horizon_minutes`** all use **effective** values. Logs print both **requested** and **effective**. Example: requested `15`, bucket `2` → steps `8` → effective **16** minutes.

For **requested = stored** horizon, use **`--bucket-minutes 1`** (e.g. `15` → effective `15`).

### Congestion labels (short)

**low** / **medium** / **high** are a **density proxy** from predicted (or actual) counts, using a **hybrid** rule: very small counts stay **low**; percentile-informed thresholds are floored so near-zero history does not label fractions as **high**. See root README for the full idea.

---

## Local `spark-submit` examples

From repo root; JDBC driver via Maven (needs network on first run):

```bash
spark-submit \
  --packages org.postgresql:postgresql:42.7.3 \
  spark/traffic_prediction_job.py \
  --db-host localhost \
  --db-port 15432 \
  --horizon-minutes 15 \
  --bucket-minutes 1 \
  --min-training-rows 20 \
  --max-cameras 20 \
  --backtest-grace-minutes 5 \
  --backtest-lookback-hours 24 \
  --dry-run
```

Same but **writing** to Postgres (drop `--dry-run`):

```bash
spark-submit \
  --packages org.postgresql:postgresql:42.7.3 \
  spark/traffic_prediction_job.py \
  --db-host localhost \
  --db-port 15432 \
  --horizon-minutes 15 \
  --bucket-minutes 1 \
  --min-training-rows 20 \
  --max-cameras 20 \
  --backtest-grace-minutes 5 \
  --backtest-lookback-hours 24
```

Skip backtesting only:

```bash
spark-submit --packages org.postgresql:postgresql:42.7.3 \
  spark/traffic_prediction_job.py --db-host localhost --db-port 15432 \
  --disable-backtest
```

---

## Docker image

Build context is this directory (`spark/`):

```bash
docker build -t YOUR_DOCKERHUB_USER/traffic-spark-prediction:latest ./spark
docker push YOUR_DOCKERHUB_USER/traffic-spark-prediction:latest
```

- **Base:** `spark:3.5.8-python3`
- **JDBC:** PostgreSQL `42.7.3` baked into `/opt/spark/jars/` (no runtime `--packages` download).
- **Python deps:** `requirements.txt` (PySpark pinned to match the image).

Default container command is equivalent to:

```text
spark-submit --jars /opt/spark/jars/postgresql-42.7.3.jar /app/traffic_prediction_job.py
```

Kubernetes **CronJob** example: **[../deploy/spark-prediction-cronjob.yaml](../deploy/spark-prediction-cronjob.yaml)** — override `image:` and pass extra args there as needed.

---

## Outputs (Postgres)

| Target | Role |
|--------|------|
| `traffic_predictions` | One row per camera per run (append); **stored `horizon_minutes` = effective**. |
| `traffic_model_metrics` | One append per run that records training/metrics (including partial / insufficient-data exits when not `--dry-run`). |
| `traffic_prediction_backtests` | Optional; one row per `prediction_id` when backtest joins succeed. |
| Views | `latest_traffic_predictions`, `latest_prediction_backtest_summary` (see `db/schema.sql`). |

---

## Files in this directory

| File | Purpose |
|------|---------|
| `traffic_prediction_job.py` | Main batch script (submitted with `spark-submit`). |
| `Dockerfile` | Runnable image with Spark + JDBC + script. |
| `requirements.txt` | `pyspark`, **`numpy`** (required by `pyspark.ml`), `psycopg2-binary` for the image / local pip installs. |
