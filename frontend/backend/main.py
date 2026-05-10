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

import os
from datetime import datetime, timedelta, timezone
from typing import List, Optional

import psycopg2
from fastapi import FastAPI, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel

app = FastAPI(title="Traffic Analytics API")

# ===== CORS：開發時讓前端 localhost:5173 可以呼叫 =====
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


def get_db_conn():
    try:
        return psycopg2.connect(**DB_CONFIG)
    except Exception as e:
        raise HTTPException(status_code=500, detail=f"DB connection failed: {e}")


# ===== Pydantic Models =====
class SummaryItem(BaseModel):
    region: Optional[str]
    total: int
    average: float


class CameraPoint(BaseModel):
    camera_id: str
    lat: Optional[float]
    lng: Optional[float]
    description: Optional[str]
    region: Optional[str]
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
    created_at: Optional[str]


class PredictionItem(BaseModel):
    id: int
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


# ===== API Endpoints =====

@app.get("/api/raw-data", response_model=List[RawDataItem])
def api_raw_data(
    camera_id: Optional[str] = None,
    limit: int = 50,
    offset: int = 0,
):
    """返回原始觀測資料，支持分頁和按 camera_id 過濾"""
    conn = get_db_conn()
    cur = conn.cursor()

    sql = """
        SELECT id, camera_id, camera_name, region, image_url,
               captured_at, processed_at,
               total_vehicle_count, car_count, motorcycle_count,
               bus_count, truck_count,
               model_latency_ms, function_latency_ms, db_latency_ms,
               confidence_threshold, raw_detection_count, created_at
        FROM traffic_observations
        WHERE 1=1
    """
    params = []

    if camera_id:
        sql += " AND camera_id = %s"
        params.append(camera_id)

    sql += " ORDER BY captured_at DESC LIMIT %s OFFSET %s"
    params.extend([limit, offset])

    cur.execute(sql, params)
    rows = cur.fetchall()
    cur.close()
    conn.close()

    def _fmt(dt):
        return dt.isoformat() if dt else None

    return [
        {
            "id": r[0],
            "camera_id": r[1],
            "camera_name": r[2],
            "region": r[3],
            "image_url": r[4],
            "captured_at": _fmt(r[5]),
            "processed_at": _fmt(r[6]),
            "total_vehicle_count": r[7],
            "car_count": r[8],
            "motorcycle_count": r[9],
            "bus_count": r[10],
            "truck_count": r[11],
            "model_latency_ms": r[12],
            "function_latency_ms": r[13],
            "db_latency_ms": r[14],
            "confidence_threshold": r[15],
            "raw_detection_count": r[16],
            "created_at": _fmt(r[17]),
        }
        for r in rows
    ]


@app.get("/api/predictions", response_model=List[PredictionItem])
def api_predictions(camera_id: Optional[str] = None, limit: int = 50):
    """Return traffic predictions from Spark model."""
    conn = get_db_conn()
    cur = conn.cursor()
    sql = """
        SELECT id, camera_id, prediction_made_at, target_time, horizon_minutes,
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
    cur.close()
    conn.close()
    return [
        {
            "id": r[0],
            "camera_id": r[1],
            "prediction_made_at": r[2].isoformat() if r[2] else None,
            "target_time": r[3].isoformat() if r[3] else None,
            "horizon_minutes": r[4],
            "predicted_vehicle_count": float(r[5]) if r[5] is not None else 0.0,
            "predicted_congestion_level": r[6],
            "model_name": r[7],
            "model_version": r[8],
        }
        for r in rows
    ]


@app.get("/api/model-metrics", response_model=List[ModelMetricItem])
def api_model_metrics():
    """Return model performance metrics."""
    conn = get_db_conn()
    cur = conn.cursor()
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


@app.get("/api/health")
def health():
    return {"status": "ok", "timestamp": datetime.now(timezone.utc).isoformat()}


@app.get("/api/summary", response_model=List[SummaryItem])
def api_summary(hours: int = 24):
    """最近 N 小時各區總車流量"""
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT region,
               COALESCE(SUM(total_vehicle_count), 0) as total,
               COALESCE(AVG(total_vehicle_count), 0) as avg_count
        FROM traffic_observations
        WHERE captured_at >= NOW() - INTERVAL '%s hours'
          AND region IS NOT NULL
        GROUP BY region
        ORDER BY total DESC
        """,
        (hours,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {"region": r[0], "total": int(r[1]), "average": round(float(r[2]), 2)}
        for r in rows
    ]


@app.get("/api/cameras", response_model=List[CameraPoint])
def api_cameras():
    """所有相機位置 + 最新車流量，給地圖用"""
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT c.camera_id, c.latitude, c.longitude,
               c.description, c.region,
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
    )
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
            "latest_count": r[5],
            "latest_time": r[6].isoformat() if r[6] else None,
        }
        for r in rows
    ]


@app.get("/api/trends", response_model=List[TrendPoint])
def api_trends(region: Optional[str] = None, hours: int = 24):
    """逐小時車流量趨勢"""
    conn = get_db_conn()
    cur = conn.cursor()
    sql = """
        SELECT DATE_TRUNC('hour', captured_at) as hr,
               region,
               SUM(total_vehicle_count) as total
        FROM traffic_observations
        WHERE captured_at >= NOW() - INTERVAL '%s hours'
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
            "hour": r[0].isoformat() if r[0] else None,
            "region": r[1],
            "total_vehicle_count": int(r[2]),
        }
        for r in rows
    ]


@app.get("/api/camera/{camera_id}", response_model=List[CameraDetailItem])
def api_camera_detail(camera_id: str):
    """單一相機最近 24 小時的資料"""
    conn = get_db_conn()
    cur = conn.cursor()
    cur.execute(
        """
        SELECT captured_at, total_vehicle_count,
               car_count, motorcycle_count, bus_count, truck_count
        FROM traffic_observations
        WHERE camera_id = %s
          AND captured_at >= NOW() - INTERVAL '24 hours'
        ORDER BY captured_at DESC
        LIMIT 100
        """,
        (camera_id,),
    )
    rows = cur.fetchall()
    cur.close()
    conn.close()
    return [
        {
            "captured_at": r[0].isoformat() if r[0] else None,
            "total_vehicle_count": r[1],
            "car_count": r[2],
            "motorcycle_count": r[3],
            "bus_count": r[4],
            "truck_count": r[5],
        }
        for r in rows
    ]


# ===== 生產環境：serve 前端 build 結果 =====
frontend_dist = os.path.join(os.path.dirname(__file__), "../dashboard/dist")
if os.path.exists(frontend_dist):
    app.mount("/", StaticFiles(directory=frontend_dist, html=True), name="static")
