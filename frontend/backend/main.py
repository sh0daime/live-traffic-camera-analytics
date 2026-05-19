"""
FastAPI backend for Traffic Analytics Dashboard.
Serves REST API consumed by the React frontend.

Prerequisite:
    kubectl port-forward svc/traffic-postgres 15432:5432

Usage (dev):
    cd frontend/backend
    venv\Scripts\activate
    uvicorn main:app --reload --port 8000
"""

import csv
import io
import os
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import psycopg2
from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import StreamingResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

app = FastAPI(title="Traffic Analytics API")

# ===== CORS =====
app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "http://127.0.0.1:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# ===== DB Config =====
DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", "15432")),
    "dbname": os.environ.get("DB_NAME", "traffic_monitoring"),
    "user": os.environ.get("DB_USER", "traffic_user"),
    "password": os.environ.get("DB_PASSWORD", "traffic_password"),
}


def _time_bucket_sql(granularity: str, col: str = "captured_at", alias: str = "time_bucket") -> str:
    """Return a PostgreSQL time-bucketing expression for the given granularity."""
    if granularity == "5min":
        return f"date_trunc('hour', {col}) + interval '5 min' * (extract(minute from {col})::int / 5) as {alias}"
    if granularity == "15min":
        return f"date_trunc('hour', {col}) + interval '15 min' * (extract(minute from {col})::int / 15) as {alias}"
    if granularity == "30min":
        return f"date_trunc('hour', {col}) + interval '30 min' * (extract(minute from {col})::int / 30) as {alias}"
    return f"date_trunc('hour', {col}) as {alias}"


def get_db_conn():
    try:
        return psycopg2.connect(**DB_CONFIG)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"DB connection failed: {e}")


def _fmt(dt):
    if not dt:
        return None
    if isinstance(dt, str):
        return dt
    return dt.isoformat()


# ===== Pydantic Models =====
class SummaryItem(BaseModel):
    region: Optional[str]
    total: int
    average: float
    avg_per_hour: float


class CameraPoint(BaseModel):
    camera_id: str
    lat: Optional[float]
    lng: Optional[float]
    description: Optional[str]
    region: Optional[str]
    district: Optional[str]
    is_active: Optional[bool]
    latest_count: Optional[int]
    latest_time: Optional[str]


class TrendPoint(BaseModel):
    hour: str
    region: Optional[str]
    total_vehicle_count: int


class CameraDetailItem(BaseModel):
    captured_at: Optional[str]
    total_vehicle_count: int
    car_count: int
    motorcycle_count: int
    bus_count: int
    truck_count: int


class RawDataItem(BaseModel):
    id: int
    camera_id: str
    camera_name: Optional[str]
    region: Optional[str]
    image_url: Optional[str]
    captured_at: Optional[str]
    processed_at: Optional[str]
    total_vehicle_count: int
    car_count: int
    motorcycle_count: int
    bus_count: int
    truck_count: int
    model_latency_ms: Optional[float]
    function_latency_ms: Optional[float]
    db_latency_ms: Optional[float]
    confidence_threshold: Optional[float]
    raw_detection_count: Optional[int]
    snapshot_stored: Optional[bool]
    snapshot_url: Optional[str]
    created_at: Optional[str]


class PredictionItem(BaseModel):
    camera_id: str
    prediction_made_at: Optional[str]
    target_time: Optional[str]
    horizon_minutes: int
    predicted_vehicle_count: float
    predicted_congestion_level: Optional[str]
    model_name: str
    model_version: Optional[str]


class ModelMetricItem(BaseModel):
    model_name: str
    model_version: Optional[str]
    horizon_minutes: int
    num_training_rows: Optional[int]
    num_test_rows: Optional[int]
    mae: Optional[float]
    rmse: Optional[float]
    baseline_mae: Optional[float]
    baseline_rmse: Optional[float]
    notes: Optional[str]


class BacktestItem(BaseModel):
    id: int
    prediction_id: int
    camera_id: str
    prediction_made_at: Optional[str]
    target_time: Optional[str]
    horizon_minutes: int
    predicted_vehicle_count: float
    actual_vehicle_count: float
    absolute_error: float
    squared_error: float
    predicted_congestion_level: Optional[str]
    actual_congestion_level: Optional[str]
    congestion_match: Optional[bool]
    model_name: str
    model_version: Optional[str]
    evaluated_at: Optional[str]


class MinuteCountItem(BaseModel):
    minute: Optional[str]
    camera_id: str
    avg_vehicle_count: Optional[float]
    max_vehicle_count: Optional[int]
    min_vehicle_count: Optional[int]
    sample_count: int


class HourlySummaryItem(BaseModel):
    hour: Optional[str]
    camera_id: str
    avg_vehicle_count: Optional[float]
    peak_vehicle_count: Optional[int]
    avg_car_count: Optional[float]
    avg_motorcycle_count: Optional[float]
    avg_bus_count: Optional[float]
    avg_truck_count: Optional[float]
    avg_model_latency_ms: Optional[float]
    avg_function_latency_ms: Optional[float]
    sample_count: int


class BusiestCameraItem(BaseModel):
    camera_id: str
    description: Optional[str]
    region: Optional[str]
    district: Optional[str]
    avg_vehicle_count: Optional[float]
    peak_vehicle_count: Optional[int]
    sample_count: int
    latest_observation_time: Optional[str]


class LatencyTrendItem(BaseModel):
    time_bucket: Optional[str]
    avg_model_latency_ms: Optional[float]
    avg_function_latency_ms: Optional[float]
    avg_db_latency_ms: Optional[float]
    sample_count: int


class SnapshotItem(BaseModel):
    id: int
    camera_id: str
    captured_at: Optional[str]
    snapshot_url: Optional[str]
    snapshot_stored: bool
    total_vehicle_count: int


class CameraMetadataItem(BaseModel):
    camera_id: str
    region: Optional[str]
    district: Optional[str]
    description: Optional[str]
    latitude: Optional[float]
    longitude: Optional[float]
    image_url: Optional[str]
    is_active: Optional[bool]


class PredictionVsActualItem(BaseModel):
    target_time: Optional[str]
    predicted_vehicle_count: Optional[float]
    actual_vehicle_count: Optional[float]
    absolute_error: Optional[float]
    predicted_congestion_level: Optional[str]
    actual_congestion_level: Optional[str]
    congestion_match: Optional[bool]
    horizon_minutes: int


class SystemHealthItem(BaseModel):
    last_observation_time: Optional[str]
    total_observations_24h: int
    total_predictions: int
    latest_model_metric: Optional[dict]
    spark_last_run: Optional[str]
    db_status: str


# ===== API Endpoints =====

@app.get("/api/health")
def health():
    return {"status": "ok", "timestamp": datetime.now(timezone.utc).isoformat()}


@app.post("/api/run-prediction")
def run_prediction():
    import subprocess
    check = subprocess.run(
        ["kubectl", "get", "cronjob", "traffic-spark-prediction"],
        capture_output=True, text=True
    )
    if check.returncode != 0:
        return {"status": "error", "message": "Prediction CronJob not deployed. Enable it via start-all.bat [7] Schedule."}
    
    # Delete any existing job with this name first (allows re-running after completion)
    subprocess.run(
        ["kubectl", "delete", "job", "manual-prediction", "--ignore-not-found"],
        capture_output=True, text=True
    )
    
    result = subprocess.run(
        ["kubectl", "create", "job", "manual-prediction", "--from=cronjob/traffic-spark-prediction"],
        capture_output=True, text=True
    )
    if result.returncode == 0:
        return {"status": "started", "message": "Prediction job started. It typically takes 2-3 minutes to complete."}
    return {"status": "error", "message": result.stderr.strip()}


@app.get("/api/run-prediction/status")
def run_prediction_status():
    import subprocess
    result = subprocess.run(
        ["kubectl", "get", "job", "manual-prediction", "-o", "jsonpath={.status.succeeded} {.status.failed}"],
        capture_output=True, text=True
    )
    if result.returncode != 0:
        return {"status": "not_found"}
    out = result.stdout.strip().split()
    succeeded = out[0] if len(out) > 0 else ""
    failed = out[1] if len(out) > 1 else ""
    if failed and int(failed) > 0:
        return {"status": "failed"}
    if succeeded and int(succeeded) > 0:
        return {"status": "completed"}
    return {"status": "running"}


@app.get("/api/summary", response_model=List[SummaryItem])
def api_summary(hours: int = 24):
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        WITH region_hourly AS (
            SELECT region,
                   DATE_TRUNC('hour', captured_at) as hr,
                   SUM(total_vehicle_count) as hourly_total
            FROM traffic_observations
            WHERE captured_at >= NOW() - (%s * interval '1 hour')
              AND region IS NOT NULL
            GROUP BY region, hr
        ),
        region_stats AS (
            SELECT region,
                   COALESCE(SUM(total_vehicle_count), 0) as total,
                   COALESCE(AVG(total_vehicle_count), 0) as avg_count
            FROM traffic_observations
            WHERE captured_at >= NOW() - (%s * interval '1 hour')
              AND region IS NOT NULL
            GROUP BY region
        )
        SELECT s.region, s.total, s.avg_count, COALESCE(AVG(h.hourly_total), 0) as avg_per_hour
        FROM region_stats s
        LEFT JOIN region_hourly h ON s.region = h.region
        GROUP BY s.region, s.total, s.avg_count
        ORDER BY s.total DESC
        """,
        (hours, hours),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {"region": r[0], "total": int(r[1]), "average": round(float(r[2]), 2), "avg_per_hour": round(float(r[3]), 1)}
        for r in rows
    ]


@app.get("/api/cameras", response_model=List[CameraPoint])
def api_cameras(region: Optional[str] = None, district: Optional[str] = None, active_only: bool = False):
    conn = get_db_conn()
    cur = conn.cursor()
    sql = """
        SELECT c.camera_id, c.latitude, c.longitude,
               c.description, c.region, c.district, c.is_active,
               o.total_vehicle_count, o.captured_at
        FROM traffic_cameras c
        LEFT JOIN LATERAL (
            SELECT total_vehicle_count, captured_at
            FROM traffic_observations
            WHERE camera_id = c.camera_id
            ORDER BY captured_at DESC
            LIMIT 1
        ) o ON true
        WHERE c.latitude IS NOT NULL AND c.longitude IS NOT NULL
    """
    params = []
    if active_only:
        sql += " AND o.total_vehicle_count IS NOT NULL"
    if region:
        sql += " AND c.region = %s"
        params.append(region)
    if district:
        sql += " AND c.district = %s"
        params.append(district)
    cur.execute(sql, params)
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "camera_id": r[0],
            "lat": r[1],
            "lng": r[2],
            "description": r[3],
            "region": r[4],
            "district": r[5],
            "is_active": r[6],
            "latest_count": r[7],
            "latest_time": _fmt(r[8]),
        }
        for r in rows
    ]


@app.get("/api/cameras/{camera_id}/metadata", response_model=CameraMetadataItem)
def api_camera_metadata(camera_id: str):
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT camera_id, region, district, description,
               latitude, longitude, image_url, is_active
        FROM traffic_cameras
        WHERE camera_id = %s
        """,
        (camera_id,),
    )
    row = cur.fetchone()
    cur.close()
    conn.close()
    if not row:
        raise HTTPException(status_code=404, detail="Camera not found")
    return {
        "camera_id": row[0],
        "region": row[1],
        "district": row[2],
        "description": row[3],
        "latitude": row[4],
        "longitude": row[5],
        "image_url": row[6],
        "is_active": row[7],
    }


@app.get("/api/camera/{camera_id}", response_model=List[CameraDetailItem])
def api_camera_detail(camera_id: str, hours: int = 24):
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT captured_at, total_vehicle_count,
               car_count, motorcycle_count, bus_count, truck_count
        FROM traffic_observations
        WHERE camera_id = %s
          AND captured_at >= NOW() - (%s * interval '1 hour')
        ORDER BY captured_at DESC
        LIMIT 500
        """,
        (camera_id, hours),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "captured_at": _fmt(r[0]),
            "total_vehicle_count": r[1],
            "car_count": r[2],
            "motorcycle_count": r[3],
            "bus_count": r[4],
            "truck_count": r[5],
        }
        for r in rows
    ]


@app.get("/api/cameras/{camera_id}/minute-counts", response_model=List[MinuteCountItem])
def api_camera_minute_counts(camera_id: str, hours: int = 24):
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT date_trunc('minute', captured_at) as minute,
               camera_id,
               AVG(total_vehicle_count) as avg_vehicle_count,
               MAX(total_vehicle_count) as max_vehicle_count,
               MIN(total_vehicle_count) as min_vehicle_count,
               COUNT(*) as sample_count
        FROM traffic_observations
        WHERE camera_id = %s
          AND captured_at >= NOW() - (%s * interval '1 hour')
        GROUP BY minute, camera_id
        ORDER BY minute ASC
        """,
        (camera_id, hours),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "minute": _fmt(r[0]),
            "camera_id": r[1],
            "avg_vehicle_count": float(r[2]) if r[2] is not None else None,
            "max_vehicle_count": r[3],
            "min_vehicle_count": r[4],
            "sample_count": r[5],
        }
        for r in rows
    ]


@app.get("/api/cameras/{camera_id}/hourly-summary", response_model=List[HourlySummaryItem])
def api_camera_hourly_summary(camera_id: str, hours: int = 168):
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT date_trunc('hour', captured_at) as hour,
               camera_id,
               AVG(total_vehicle_count) as avg_vehicle_count,
               MAX(total_vehicle_count) as peak_vehicle_count,
               AVG(car_count) as avg_car_count,
               AVG(motorcycle_count) as avg_motorcycle_count,
               AVG(bus_count) as avg_bus_count,
               AVG(truck_count) as avg_truck_count,
               AVG(model_latency_ms) as avg_model_latency_ms,
               AVG(function_latency_ms) as avg_function_latency_ms,
               COUNT(*) as sample_count
        FROM traffic_observations
        WHERE camera_id = %s
          AND captured_at >= NOW() - (%s * interval '1 hour')
        GROUP BY hour, camera_id
        ORDER BY hour ASC
        """,
        (camera_id, hours),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "hour": _fmt(r[0]),
            "camera_id": r[1],
            "avg_vehicle_count": float(r[2]) if r[2] is not None else None,
            "peak_vehicle_count": r[3],
            "avg_car_count": float(r[4]) if r[4] is not None else None,
            "avg_motorcycle_count": float(r[5]) if r[5] is not None else None,
            "avg_bus_count": float(r[6]) if r[6] is not None else None,
            "avg_truck_count": float(r[7]) if r[7] is not None else None,
            "avg_model_latency_ms": float(r[8]) if r[8] is not None else None,
            "avg_function_latency_ms": float(r[9]) if r[9] is not None else None,
            "sample_count": r[10],
        }
        for r in rows
    ]


@app.get("/api/cameras/{camera_id}/predictions-vs-actual", response_model=List[PredictionVsActualItem])
def api_camera_predictions_vs_actual(camera_id: str, limit: int = 100):
    conn = get_db_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT b.target_time,
                   b.predicted_vehicle_count,
                   b.actual_vehicle_count,
                   b.absolute_error,
                   b.predicted_congestion_level,
                   b.actual_congestion_level,
                   b.congestion_match,
                   b.horizon_minutes
            FROM traffic_prediction_backtests b
            WHERE b.camera_id = %s
            ORDER BY b.target_time DESC
            LIMIT %s
            """,
            (camera_id, limit),
        )
        rows = cur.fetchall()
    except Exception:
        rows = []
    cur.close()
    conn.close()
    return [
        {
            "target_time": _fmt(r[0]),
            "predicted_vehicle_count": float(r[1]) if r[1] is not None else None,
            "actual_vehicle_count": float(r[2]) if r[2] is not None else None,
            "absolute_error": float(r[3]) if r[3] is not None else None,
            "predicted_congestion_level": r[4],
            "actual_congestion_level": r[5],
            "congestion_match": r[6],
            "horizon_minutes": r[7],
        }
        for r in rows
    ]


@app.get("/api/trends", response_model=List[TrendPoint])
def api_trends(region: Optional[str] = None, hours: int = 24, granularity: str = "1h"):
    conn = get_db_conn()
    cur = conn.cursor()
    bucket_sql = _time_bucket_sql(granularity, alias="hr")
    sql = f"""
        SELECT {bucket_sql},
               region,
               SUM(total_vehicle_count) as total
        FROM traffic_observations
        WHERE captured_at >= NOW() - (%s * interval '1 hour')
    """
    params = [hours]
    if region:
        sql += " AND region = %s"
        params.append(region)
    sql += """
        GROUP BY hr, region
        ORDER BY hr ASC
    """
    cur.execute(sql, params)
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "hour": _fmt(r[0]),
            "region": r[1],
            "total_vehicle_count": int(r[2]),
        }
        for r in rows
    ]


@app.get("/api/raw-data", response_model=List[RawDataItem])
def api_raw_data(
    camera_id: Optional[str] = None,
    region: Optional[str] = None,
    district: Optional[str] = None,
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
):
    conn = get_db_conn()
    cur = conn.cursor()

    def _fetch(use_snapshot_cols=True):
        cols = "o.id, o.camera_id, o.camera_name, o.region, c.district, o.image_url, o.captured_at, o.processed_at, o.total_vehicle_count, o.car_count, o.motorcycle_count, o.bus_count, o.truck_count, o.model_latency_ms, o.function_latency_ms, o.db_latency_ms, o.confidence_threshold, o.raw_detection_count"
        if use_snapshot_cols:
            cols += ", o.snapshot_stored, o.snapshot_url, o.created_at"
        else:
            cols += ", o.created_at"
        sql = f"SELECT {cols} FROM traffic_observations o LEFT JOIN traffic_cameras c ON o.camera_id = c.camera_id WHERE 1=1"
        params = []
        if camera_id:
            sql += " AND o.camera_id = %s"
            params.append(camera_id)
        if region:
            sql += " AND o.region = %s"
            params.append(region)
        if district:
            sql += " AND c.district = %s"
            params.append(district)
        if start_time:
            sql += " AND o.captured_at >= %s"
            params.append(start_time)
        if end_time:
            sql += " AND o.captured_at <= %s"
            params.append(end_time)
        sql += " ORDER BY o.captured_at DESC LIMIT %s OFFSET %s"
        params.extend([limit, offset])
        cur.execute(sql, params)
        return cur.fetchall()

    try:
        rows = _fetch(use_snapshot_cols=True)
        use_snapshot = True
    except Exception:
        rows = _fetch(use_snapshot_cols=False)
        use_snapshot = False

    cur.close()
    conn.close()

    def _build(r):
        base = {
            "id": r[0],
            "camera_id": r[1],
            "camera_name": r[2],
            "region": r[3],
            "district": r[4],
            "image_url": r[5],
            "captured_at": _fmt(r[6]),
            "processed_at": _fmt(r[7]),
            "total_vehicle_count": r[8],
            "car_count": r[9],
            "motorcycle_count": r[10],
            "bus_count": r[11],
            "truck_count": r[12],
            "model_latency_ms": r[13],
            "function_latency_ms": r[14],
            "db_latency_ms": r[15],
            "confidence_threshold": r[16],
            "raw_detection_count": r[17],
        }
        if use_snapshot:
            base.update({"snapshot_stored": r[18], "snapshot_url": r[19], "created_at": _fmt(r[20])})
        else:
            base.update({"snapshot_stored": False, "snapshot_url": None, "created_at": _fmt(r[18])})
        return base

    return [_build(r) for r in rows]


@app.get("/api/raw-data/export")
def api_raw_data_export(
    camera_id: Optional[str] = None,
    region: Optional[str] = None,
    district: Optional[str] = None,
    start_time: Optional[str] = None,
    end_time: Optional[str] = None,
):
    conn = get_db_conn()
    cur = conn.cursor()
    def _fetch_export(use_snapshot_cols=True):
        cols = "o.id, o.camera_id, o.camera_name, o.region, c.district, o.captured_at, o.total_vehicle_count, o.car_count, o.motorcycle_count, o.bus_count, o.truck_count, o.model_latency_ms, o.function_latency_ms, o.db_latency_ms"
        if use_snapshot_cols:
            cols += ", o.snapshot_stored, o.raw_detection_count"
        sql = f"SELECT {cols} FROM traffic_observations o LEFT JOIN traffic_cameras c ON o.camera_id = c.camera_id WHERE 1=1"
        params = []
        if camera_id:
            sql += " AND o.camera_id = %s"
            params.append(camera_id)
        if region:
            sql += " AND o.region = %s"
            params.append(region)
        if district:
            sql += " AND c.district = %s"
            params.append(district)
        if start_time:
            sql += " AND o.captured_at >= %s"
            params.append(start_time)
        if end_time:
            sql += " AND o.captured_at <= %s"
            params.append(end_time)
        sql += " ORDER BY o.captured_at DESC LIMIT 10000"
        cur.execute(sql, params)
        return cur.fetchall()

    try:
        rows = _fetch_export(use_snapshot_cols=True)
        use_snapshot = True
    except Exception:
        rows = _fetch_export(use_snapshot_cols=False)
        use_snapshot = False

    cur.close()
    conn.close()

    output = io.StringIO()
    writer = csv.writer(output)
    headers = [
        "id", "camera_id", "camera_name", "region", "captured_at",
        "total_vehicle_count", "car_count", "motorcycle_count",
        "bus_count", "truck_count",
        "model_latency_ms", "function_latency_ms", "db_latency_ms",
    ]
    if use_snapshot:
        headers += ["snapshot_stored", "raw_detection_count"]
    writer.writerow(headers)
    for r in rows:
        writer.writerow(r)

    output.seek(0)
    return StreamingResponse(
        io.BytesIO(output.getvalue().encode("utf-8")),
        media_type="text/csv",
        headers={"Content-Disposition": "attachment; filename=traffic_observations.csv"},
    )


@app.get("/api/predictions", response_model=List[PredictionItem])
def api_predictions(camera_id: Optional[str] = None, limit: int = 50):
    conn = get_db_conn()
    cur = conn.cursor()
    try:
        sql = """
            SELECT camera_id, prediction_made_at, target_time, horizon_minutes,
                   predicted_vehicle_count, predicted_congestion_level,
                   model_name, model_version
            FROM traffic_predictions
            WHERE 1=1
        """
        params = []
        if camera_id:
            sql += " AND camera_id = %s"
            params.append(camera_id)
        sql += " ORDER BY prediction_made_at DESC LIMIT %s"
        params.append(limit)
        cur.execute(sql, params)
        rows = cur.fetchall()
    except Exception:
        rows = []
    cur.close()
    conn.close()
    return [
        {
            "camera_id": r[0],
            "prediction_made_at": _fmt(r[1]),
            "target_time": _fmt(r[2]),
            "horizon_minutes": r[3],
            "predicted_vehicle_count": float(r[4]) if r[4] is not None else 0.0,
            "predicted_congestion_level": r[5],
            "model_name": r[6],
            "model_version": r[7],
        }
        for r in rows
    ]


@app.get("/api/model-metrics", response_model=List[ModelMetricItem])
def api_model_metrics():
    conn = get_db_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT model_name, model_version, horizon_minutes,
                   num_training_rows, num_test_rows,
                   mae, rmse, baseline_mae, baseline_rmse, notes
            FROM traffic_model_metrics
            ORDER BY horizon_minutes ASC
            """
        )
        rows = cur.fetchall()
    except Exception:
        rows = []
    cur.close()
    conn.close()
    return [
        {
            "model_name": r[0],
            "model_version": r[1],
            "horizon_minutes": r[2],
            "num_training_rows": r[3],
            "num_test_rows": r[4],
            "mae": float(r[5]) if r[5] is not None else None,
            "rmse": float(r[6]) if r[6] is not None else None,
            "baseline_mae": float(r[7]) if r[7] is not None else None,
            "baseline_rmse": float(r[8]) if r[8] is not None else None,
            "notes": r[9],
        }
        for r in rows
    ]


@app.get("/api/busiest-cameras", response_model=List[BusiestCameraItem])
def api_busiest_cameras(limit: int = 10):
    conn = get_db_conn()
    cur = conn.cursor()
    try:
        cur.execute(
            """
            SELECT camera_id, description, region, district,
                   avg_vehicle_count, peak_vehicle_count, sample_count,
                   latest_observation_time
            FROM busiest_cameras
            ORDER BY total_vehicle_count DESC,
                     sample_count DESC,
                     avg_vehicle_count DESC
            LIMIT %s
            """,
            (limit,),
        )
        rows = cur.fetchall()
    except Exception:
        rows = []
    cur.close()
    conn.close()
    return [
        {
            "camera_id": r[0],
            "description": r[1],
            "region": r[2],
            "district": r[3],
            "avg_vehicle_count": float(r[4]) if r[4] is not None else None,
            "peak_vehicle_count": r[5],
            "sample_count": r[6],
            "latest_observation_time": _fmt(r[7]),
        }
        for r in rows
    ]


@app.get("/api/latency-trend", response_model=List[LatencyTrendItem])
def api_latency_trend(hours: int = 24, granularity: str = "1h"):
    conn = get_db_conn()
    cur = conn.cursor()
    bucket_sql = _time_bucket_sql(granularity, alias="time_bucket")
    cur.execute(
        f"""
        SELECT {bucket_sql},
               AVG(model_latency_ms) as avg_model_latency_ms,
               AVG(function_latency_ms) as avg_function_latency_ms,
               AVG(db_latency_ms) as avg_db_latency_ms,
               COUNT(*) as sample_count
        FROM traffic_observations
        WHERE captured_at >= NOW() - (%s * interval '1 hour')
        GROUP BY time_bucket
        ORDER BY time_bucket ASC
        """,
        (hours,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "time_bucket": _fmt(r[0]),
            "avg_model_latency_ms": float(r[1]) if r[1] is not None else None,
            "avg_function_latency_ms": float(r[2]) if r[2] is not None else None,
            "avg_db_latency_ms": float(r[3]) if r[3] is not None else None,
            "sample_count": r[4],
        }
        for r in rows
    ]


@app.get("/api/backtests", response_model=List[BacktestItem])
def api_backtests(
    camera_id: Optional[str] = None,
    model_name: Optional[str] = None,
    model_version: Optional[str] = None,
    limit: int = 100,
):
    conn = get_db_conn()
    cur = conn.cursor()
    try:
        sql = """
            SELECT id, prediction_id, camera_id, prediction_made_at, target_time,
                   horizon_minutes, predicted_vehicle_count, actual_vehicle_count,
                   absolute_error, squared_error,
                   predicted_congestion_level, actual_congestion_level, congestion_match,
                   model_name, model_version, evaluated_at
            FROM traffic_prediction_backtests
            WHERE 1=1
        """
        params = []
        if camera_id:
            sql += " AND camera_id = %s"
            params.append(camera_id)
        if model_name:
            sql += " AND model_name = %s"
            params.append(model_name)
        if model_version:
            sql += " AND model_version = %s"
            params.append(model_version)
        sql += " ORDER BY target_time DESC LIMIT %s"
        params.append(limit)
        cur.execute(sql, params)
        rows = cur.fetchall()
    except Exception:
        rows = []
    cur.close()
    conn.close()
    return [
        {
            "id": r[0],
            "prediction_id": r[1],
            "camera_id": r[2],
            "prediction_made_at": _fmt(r[3]),
            "target_time": _fmt(r[4]),
            "horizon_minutes": r[5],
            "predicted_vehicle_count": float(r[6]) if r[6] is not None else 0.0,
            "actual_vehicle_count": float(r[7]) if r[7] is not None else 0.0,
            "absolute_error": float(r[8]) if r[8] is not None else 0.0,
            "squared_error": float(r[9]) if r[9] is not None else 0.0,
            "predicted_congestion_level": r[10],
            "actual_congestion_level": r[11],
            "congestion_match": r[12],
            "model_name": r[13],
            "model_version": r[14],
            "evaluated_at": _fmt(r[15]),
        }
        for r in rows
    ]


@app.get("/api/snapshots", response_model=List[SnapshotItem])
def api_snapshots(camera_id: Optional[str] = None, limit: int = 50):
    conn = get_db_conn()
    cur = conn.cursor()
    try:
        sql = """
            SELECT id, camera_id, captured_at, snapshot_url, snapshot_stored, total_vehicle_count
            FROM traffic_observations
            WHERE snapshot_stored = TRUE AND snapshot_url IS NOT NULL
        """
        params = []
        if camera_id:
            sql += " AND camera_id = %s"
            params.append(camera_id)
        sql += " ORDER BY captured_at DESC LIMIT %s"
        params.append(limit)
        cur.execute(sql, params)
        rows = cur.fetchall()
    except Exception:
        rows = []
    cur.close()
    conn.close()
    return [
        {
            "id": r[0],
            "camera_id": r[1],
            "captured_at": _fmt(r[2]),
            "snapshot_url": r[3],
            "snapshot_stored": r[4],
            "total_vehicle_count": r[5],
        }
        for r in rows
    ]


@app.get("/api/system/health", response_model=SystemHealthItem)
def api_system_health():
    conn = get_db_conn()
    cur = conn.cursor()

    # Latest observation time
    cur.execute("SELECT MAX(captured_at) FROM traffic_observations")
    last_obs = cur.fetchone()[0]

    # Observations in last 24h
    cur.execute(
        """
        SELECT COUNT(*) FROM traffic_observations
        WHERE captured_at >= NOW() - INTERVAL '24 hours'
        """
    )
    obs_24h = cur.fetchone()[0]

    # Total predictions (gracefully handle missing table)
    try:
        cur.execute("SELECT COUNT(*) FROM traffic_predictions")
        total_preds = cur.fetchone()[0]
    except Exception:
        total_preds = 0

    # Latest model metric (gracefully handle missing table)
    latest_metric = None
    try:
        cur.execute(
            """
            SELECT model_name, model_version, horizon_minutes,
                   num_training_rows, mae, rmse, trained_at
            FROM traffic_model_metrics
            ORDER BY trained_at DESC
            LIMIT 1
            """
        )
        metric_row = cur.fetchone()
        if metric_row:
            latest_metric = {
                "model_name": metric_row[0],
                "model_version": metric_row[1],
                "horizon_minutes": metric_row[2],
                "num_training_rows": metric_row[3],
                "mae": float(metric_row[4]) if metric_row[4] is not None else None,
                "rmse": float(metric_row[5]) if metric_row[5] is not None else None,
                "trained_at": _fmt(metric_row[6]),
            }
    except Exception:
        pass

    # Spark last run approx = latest prediction_made_at or latest metric trained_at
    try:
        cur.execute("SELECT MAX(prediction_made_at) FROM traffic_predictions")
        spark_last = cur.fetchone()[0]
    except Exception:
        spark_last = None

    cur.close()
    conn.close()

    return {
        "last_observation_time": _fmt(last_obs),
        "total_observations_24h": obs_24h,
        "total_predictions": total_preds,
        "latest_model_metric": latest_metric,
        "spark_last_run": _fmt(spark_last),
        "db_status": "connected",
    }


@app.get("/api/regions")
def api_regions():
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute("SELECT DISTINCT region FROM traffic_cameras WHERE region IS NOT NULL ORDER BY region")
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [r[0] for r in rows]


@app.get("/api/districts")
def api_districts(region: Optional[str] = None):
    conn = get_db_conn()
    cur = conn.cursor()
    sql = "SELECT DISTINCT district FROM traffic_cameras WHERE district IS NOT NULL"
    params = []
    if region:
        sql += " AND region = %s"
        params.append(region)
    sql += " ORDER BY district"
    cur.execute(sql, params)
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [r[0] for r in rows]


# ===== 生產環境：serve 前端 build 結果 =====
frontend_dist = os.path.join(os.path.dirname(__file__), "../dashboard/dist")
if os.path.exists(frontend_dist):
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="static")
