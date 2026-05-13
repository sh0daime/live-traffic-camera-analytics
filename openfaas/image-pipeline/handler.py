import base64
import binascii
import json
import os
import re
import time
import uuid
from datetime import datetime, timezone
from io import BytesIO
from urllib.parse import quote

import cv2
import numpy as np
import requests

import psycopg2

DEFAULT_YOLO_URL = (
    "http://yolo-service.default.svc.cluster.local:8501/v1/models/yolo26n:predict"
)
DEFAULT_DB_HOST = "traffic-postgres.default.svc.cluster.local"
DEFAULT_MINIO_ENDPOINT = "traffic-minio.default.svc.cluster.local:9000"

# YOLO class IDs for vehicles (YOLO26n COCO-style mapping)
_CLASS_CAR = 2
_CLASS_MOTORCYCLE = 3
_CLASS_BUS = 5
_CLASS_TRUCK = 7


def _env_bool(key, default=False):
    val = os.environ.get(key)
    if val is None:
        return default
    return str(val).strip().lower() in ("1", "true", "yes", "on")


def _env_int(key, default):
    val = os.environ.get(key)
    if val is None or str(val).strip() == "":
        return default
    try:
        return int(val)
    except ValueError:
        return default


def _env_float(key, default):
    val = os.environ.get(key)
    if val is None or str(val).strip() == "":
        return default
    try:
        return float(val)
    except ValueError:
        return default


def _get_config():
    return {
        "YOLO_URL": os.environ.get("YOLO_URL", DEFAULT_YOLO_URL).strip(),
        "MODEL_TIMEOUT_SECONDS": _env_int("MODEL_TIMEOUT_SECONDS", 10),
        "CONF_THRESHOLD": _env_float("CONF_THRESHOLD", 0.2),
        "DB_ENABLED": _env_bool("DB_ENABLED", False),
        "DB_HOST": os.environ.get("DB_HOST", DEFAULT_DB_HOST).strip(),
        "DB_PORT": _env_int("DB_PORT", 5432),
        "DB_NAME": os.environ.get("DB_NAME", "traffic_monitoring").strip(),
        "DB_USER": os.environ.get("DB_USER", "traffic_user").strip(),
        "DB_PASSWORD": os.environ.get("DB_PASSWORD", "traffic_password"),
        "DB_CONNECT_TIMEOUT_SECONDS": _env_int("DB_CONNECT_TIMEOUT_SECONDS", 5),
        "SNAPSHOT_STORAGE_ENABLED": _env_bool("SNAPSHOT_STORAGE_ENABLED", False),
        "MINIO_ENDPOINT": os.environ.get(
            "MINIO_ENDPOINT", DEFAULT_MINIO_ENDPOINT
        ).strip(),
        "MINIO_ACCESS_KEY": os.environ.get(
            "MINIO_ACCESS_KEY", "traffic_minio"
        ).strip(),
        "MINIO_SECRET_KEY": os.environ.get(
            "MINIO_SECRET_KEY", "traffic_minio_password"
        ),
        "MINIO_BUCKET": os.environ.get(
            "MINIO_BUCKET", "traffic-snapshots"
        ).strip(),
        "MINIO_SECURE": _env_bool("MINIO_SECURE", False),
        "SNAPSHOT_PUBLIC_BASE_URL": os.environ.get(
            "SNAPSHOT_PUBLIC_BASE_URL", ""
        ).strip(),
    }


def _parse_timestamp(value):
    if value is None or (isinstance(value, str) and value.strip() == ""):
        return datetime.now(timezone.utc)
    if isinstance(value, str):
        s = value.strip()
        if s.endswith("Z"):
            s = s[:-1] + "+00:00"
        try:
            dt = datetime.fromisoformat(s)
            if dt.tzinfo is None:
                dt = dt.replace(tzinfo=timezone.utc)
            return dt.astimezone(timezone.utc)
        except ValueError:
            return datetime.now(timezone.utc)
    return datetime.now(timezone.utc)


def _json_response(status_code, payload):
    return {"statusCode": status_code, "body": json.dumps(payload)}


def _decode_image_bytes(image_bytes):
    np_buf = np.frombuffer(image_bytes, dtype=np.uint8)
    return cv2.imdecode(np_buf, cv2.IMREAD_COLOR)


def _extract_predictions(result):
    preds = result.get("predictions")
    if preds is None or not isinstance(preds, list) or len(preds) == 0:
        return None
    inner = preds[0]
    if not isinstance(inner, list):
        return None
    return inner


def _count_vehicles(predictions_list, confidence_threshold):
    car_count = 0
    motorcycle_count = 0
    bus_count = 0
    truck_count = 0
    raw_detection_count = len(predictions_list)

    for box in predictions_list:
        if not isinstance(box, (list, tuple)) or len(box) < 6:
            continue
        conf = float(box[4])
        class_id = int(box[5])
        if conf <= confidence_threshold:
            continue
        if class_id == _CLASS_CAR:
            car_count += 1
        elif class_id == _CLASS_MOTORCYCLE:
            motorcycle_count += 1
        elif class_id == _CLASS_BUS:
            bus_count += 1
        elif class_id == _CLASS_TRUCK:
            truck_count += 1

    total_vehicle_count = (
        car_count + motorcycle_count + bus_count + truck_count
    )
    return {
        "car_count": car_count,
        "motorcycle_count": motorcycle_count,
        "bus_count": bus_count,
        "truck_count": truck_count,
        "total_vehicle_count": total_vehicle_count,
        "raw_detection_count": raw_detection_count,
    }


def _short_err(msg: str, max_len: int = 200) -> str:
    msg = str(msg).strip()
    if len(msg) > max_len:
        return msg[: max_len - 3] + "..."
    return msg


def _sanitize_camera_id(camera_id: str) -> str:
    s = str(camera_id).strip()
    if not s:
        return "unknown"
    return re.sub(r"[^a-zA-Z0-9._-]+", "_", s)


def _build_snapshot_object_key(camera_id: str, captured_at_dt: datetime) -> str:
    safe = _sanitize_camera_id(camera_id)
    ca = captured_at_dt.astimezone(timezone.utc)
    y = ca.strftime("%Y")
    m = ca.strftime("%m")
    d = ca.strftime("%d")
    hhmmss = ca.strftime("%H%M%S")
    short = uuid.uuid4().hex[:8]
    return f"snapshots/{safe}/{y}/{m}/{d}/{hhmmss}_{short}.jpg"


def _build_public_snapshot_url(base_url: str, bucket: str, object_key: str) -> str:
    base = base_url.rstrip("/")
    enc_bucket = quote(bucket, safe="")
    enc_key = quote(object_key, safe="/")
    return f"{base}/{enc_bucket}/{enc_key}"


def _minio_put_object(
    endpoint,
    access_key,
    secret_key,
    secure,
    bucket,
    object_key,
    data,
    content_type,
):
    """Upload bytes to MinIO (extracted for tests via patch)."""
    from minio import Minio

    client = Minio(
        endpoint,
        access_key=access_key,
        secret_key=secret_key,
        secure=secure,
    )
    client.put_object(
        bucket,
        object_key,
        BytesIO(data),
        length=len(data),
        content_type=content_type,
    )


def _try_snapshot_upload(config, camera_id, captured_at_dt, image_bytes):
    """Upload original snapshot bytes to MinIO when enabled; never raises."""
    empty = {
        "snapshot_stored": False,
        "snapshot_bucket": None,
        "snapshot_object_key": None,
        "snapshot_url": None,
        "snapshot_error": None,
    }
    if not config["SNAPSHOT_STORAGE_ENABLED"]:
        return empty

    bucket = config["MINIO_BUCKET"]
    object_key = _build_snapshot_object_key(camera_id, captured_at_dt)
    try:
        _minio_put_object(
            config["MINIO_ENDPOINT"],
            config["MINIO_ACCESS_KEY"],
            config["MINIO_SECRET_KEY"],
            config["MINIO_SECURE"],
            bucket,
            object_key,
            image_bytes,
            "image/jpeg",
        )
        out = {
            "snapshot_stored": True,
            "snapshot_bucket": bucket,
            "snapshot_object_key": object_key,
            "snapshot_url": None,
            "snapshot_error": None,
        }
        pub = config["SNAPSHOT_PUBLIC_BASE_URL"]
        if pub:
            out["snapshot_url"] = _build_public_snapshot_url(
                pub, bucket, object_key
            )
        return out
    except Exception as e:
        empty["snapshot_error"] = _short_err(e)
        return empty


def _attach_snapshot_to_payload(payload, snap, storage_enabled):
    payload["snapshot_storage_enabled"] = storage_enabled
    payload["snapshot_stored"] = snap["snapshot_stored"]
    payload["snapshot_bucket"] = snap["snapshot_bucket"]
    payload["snapshot_object_key"] = snap["snapshot_object_key"]
    payload["snapshot_url"] = snap["snapshot_url"]
    err = snap.get("snapshot_error")
    if err:
        payload["snapshot_error"] = err


def _insert_observation(config, record, t_function_start):
    """INSERT row then UPDATE latency columns so DB matches full wall time."""
    t_db_start = time.perf_counter()
    try:
        conn = psycopg2.connect(
            host=config["DB_HOST"],
            port=config["DB_PORT"],
            dbname=config["DB_NAME"],
            user=config["DB_USER"],
            password=config["DB_PASSWORD"],
            connect_timeout=config["DB_CONNECT_TIMEOUT_SECONDS"],
        )
        try:
            with conn.cursor() as cur:
                cur.execute(
                    """
                    INSERT INTO traffic_observations (
                        camera_id, camera_name, region, image_url, captured_at,
                        total_vehicle_count,
                        car_count, motorcycle_count, bus_count, truck_count,
                        model_latency_ms, function_latency_ms,
                        db_latency_ms,
                        confidence_threshold,
                        raw_detection_count,
                        snapshot_bucket, snapshot_object_key, snapshot_url,
                        snapshot_stored, snapshot_error
                    ) VALUES (
                        %s, %s, %s, %s, %s,
                        %s, %s, %s, %s, %s,
                        %s, NULL,
                        NULL,
                        %s, %s,
                        %s, %s, %s, %s, %s
                    ) RETURNING id
                    """,
                    (
                        record["camera_id"],
                        record.get("camera_name"),
                        record.get("region"),
                        record.get("image_url"),
                        record["captured_at"],
                        record["total_vehicle_count"],
                        record["car_count"],
                        record["motorcycle_count"],
                        record["bus_count"],
                        record["truck_count"],
                        record.get("model_latency_ms"),
                        record.get("confidence_threshold"),
                        record.get("raw_detection_count"),
                        record.get("snapshot_bucket"),
                        record.get("snapshot_object_key"),
                        record.get("snapshot_url"),
                        record.get("snapshot_stored"),
                        record.get("snapshot_error"),
                    ),
                )
                row = cur.fetchone()
                rid = row[0] if row else None
                db_ms = (time.perf_counter() - t_db_start) * 1000.0
                fn_ms = (time.perf_counter() - t_function_start) * 1000.0
                if rid is not None:
                    cur.execute(
                        """
                        UPDATE traffic_observations
                        SET function_latency_ms = %s, db_latency_ms = %s
                        WHERE id = %s
                        """,
                        (fn_ms, db_ms, rid),
                    )
            conn.commit()
        finally:
            conn.close()
        return True, None, db_ms
    except Exception as e:
        db_ms = (time.perf_counter() - t_db_start) * 1000.0
        msg = _short_err(e)
        return False, msg, db_ms


def handle(event, context):
    t_function_start = time.perf_counter()
    config = _get_config()

    body = event.body
    body_text = body if isinstance(body, str) else body.decode("utf-8")
    try:
        data = json.loads(body_text)
    except json.JSONDecodeError:
        return _json_response(400, {"error": "Invalid JSON body"})

    raw_camera_id = data.get("camera_id")
    if raw_camera_id is None:
        return _json_response(
            400, {"error": "Missing required field: camera_id"}
        )
    if isinstance(raw_camera_id, str):
        camera_id = raw_camera_id.strip()
    else:
        camera_id = str(raw_camera_id).strip()
    if not camera_id:
        return _json_response(
            400, {"error": "Missing required field: camera_id"}
        )

    camera_name = data.get("camera_name")
    region = data.get("region")
    image_url = data.get("image_url")
    captured_at_dt = _parse_timestamp(data.get("captured_at"))

    image_b64 = data.get("image_b64")
    if not image_b64:
        return _json_response(400, {"error": "Missing image_b64"})
    try:
        image_bytes = base64.b64decode(image_b64, validate=True)
    except (ValueError, TypeError, binascii.Error):
        return _json_response(400, {"error": "Invalid image_b64"})

    img = _decode_image_bytes(image_bytes)
    if img is None:
        return _json_response(400, {"error": "Unable to decode image"})

    snap = _try_snapshot_upload(
        config, camera_id, captured_at_dt, image_bytes
    )

    img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    img = cv2.resize(img, (640, 640))
    img = img.astype(np.float32)
    img = img / 255.0

    images_list = img.tolist()
    yolo_payload = {"instances": [{"images": images_list}]}
    headers = {"Content-Type": "application/json"}
    model_timeout = config["MODEL_TIMEOUT_SECONDS"]

    try:
        t_model_start = time.perf_counter()
        response = requests.post(
            config["YOLO_URL"],
            data=json.dumps(yolo_payload),
            headers=headers,
            timeout=model_timeout,
        )
        model_latency_ms = (time.perf_counter() - t_model_start) * 1000.0
    except requests.Timeout:
        return _json_response(
            504, {"error": "YOLO request timed out"}
        )
    except requests.RequestException as e:
        err_text = f"YOLO request failed: {str(e)[:200]}"
        return _json_response(502, {"error": err_text})

    if response.status_code != 200:
        return _json_response(
            502,
            {"error": f"YOLO returned status {response.status_code}"},
        )

    try:
        result = response.json()
    except ValueError:
        return _json_response(502, {"error": "Model response is not JSON"})

    predictions_list = _extract_predictions(result)
    if predictions_list is None:
        return _json_response(
            502, {"error": "Invalid or missing predictions in model response"}
        )

    conf_thr = config["CONF_THRESHOLD"]
    counts = _count_vehicles(predictions_list, conf_thr)

    out = {
        "camera_id": camera_id,
        "total_vehicle_count": counts["total_vehicle_count"],
        "car_count": counts["car_count"],
        "motorcycle_count": counts["motorcycle_count"],
        "bus_count": counts["bus_count"],
        "truck_count": counts["truck_count"],
        "model_latency_ms": round(model_latency_ms, 3),
        "num_of_vehicles": counts["total_vehicle_count"],
        "confidence_threshold": conf_thr,
        "raw_detection_count": counts["raw_detection_count"],
    }
    _attach_snapshot_to_payload(
        out, snap, config["SNAPSHOT_STORAGE_ENABLED"]
    )

    if not config["DB_ENABLED"]:
        fn_ms = (time.perf_counter() - t_function_start) * 1000.0
        out["function_latency_ms"] = round(fn_ms, 3)
        out["db_latency_ms"] = None
        out["db_inserted"] = False
        return _json_response(200, out)

    record = {
        "camera_id": camera_id,
        "camera_name": camera_name,
        "region": region,
        "image_url": image_url,
        "captured_at": captured_at_dt,
        "total_vehicle_count": counts["total_vehicle_count"],
        "car_count": counts["car_count"],
        "motorcycle_count": counts["motorcycle_count"],
        "bus_count": counts["bus_count"],
        "truck_count": counts["truck_count"],
        "model_latency_ms": out["model_latency_ms"],
        "confidence_threshold": conf_thr,
        "raw_detection_count": counts["raw_detection_count"],
        "snapshot_bucket": snap["snapshot_bucket"],
        "snapshot_object_key": snap["snapshot_object_key"],
        "snapshot_url": snap["snapshot_url"],
        "snapshot_stored": snap["snapshot_stored"],
        "snapshot_error": snap["snapshot_error"],
    }

    ok, err, db_ms = _insert_observation(
        config, record, t_function_start
    )
    fn_ms = (time.perf_counter() - t_function_start) * 1000.0
    out["function_latency_ms"] = round(fn_ms, 3)
    out["db_latency_ms"] = round(db_ms, 3)

    if ok:
        out["db_inserted"] = True
    else:
        out["db_inserted"] = False
        out["db_error"] = err or "database error"

    return _json_response(200, out)
