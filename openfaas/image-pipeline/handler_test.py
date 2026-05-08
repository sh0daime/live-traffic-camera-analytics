import base64
import json
from unittest.mock import MagicMock, patch

import cv2
import numpy as np
import requests

from handler import handle


def _make_jpeg_b64():
    img = np.zeros((10, 10, 3), dtype=np.uint8)
    ok, buf = cv2.imencode(".jpg", img)
    assert ok
    return base64.b64encode(buf.tobytes()).decode("ascii")


def _event(data_dict):
    class E:
        def __init__(self, d):
            self.body = json.dumps(d)

    return E(data_dict)


def test_invalid_json_returns_400():
    class E:
        body = "{ not json"

    r = handle(E(), None)
    assert r["statusCode"] == 400
    body = json.loads(r["body"])
    assert "error" in body


def test_missing_camera_id_returns_400():
    image_b64 = _make_jpeg_b64()
    r = handle(_event({"image_b64": image_b64}), None)
    assert r["statusCode"] == 400
    body = json.loads(r["body"])
    assert body.get("error") == "Missing required field: camera_id"


def test_empty_camera_id_returns_400():
    image_b64 = _make_jpeg_b64()
    r = handle(
        _event({"camera_id": "   ", "image_b64": image_b64}),
        None,
    )
    assert r["statusCode"] == 400
    body = json.loads(r["body"])
    assert body.get("error") == "Missing required field: camera_id"


def test_missing_image_b64_returns_400():
    r = handle(_event({"camera_id": "x"}), None)
    assert r["statusCode"] == 400


def test_invalid_image_b64_returns_400():
    r = handle(
        _event({"camera_id": "x", "image_b64": "@@@not-valid-base64!!!"}),
        None,
    )
    assert r["statusCode"] == 400


@patch("handler.requests.post")
def test_valid_image_counts_vehicles(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {
        "predictions": [
            [
                [0, 0, 1, 1, 0.95, 2],
                [0, 0, 1, 1, 0.9, 3],
                [0, 0, 1, 1, 0.85, 5],
                [0, 0, 1, 1, 0.8, 7],
                [0, 0, 1, 1, 0.1, 2],
            ]
        ]
    }
    mock_post.return_value = mock_resp

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 200
    body = json.loads(r["body"])
    assert body["car_count"] == 1
    assert body["motorcycle_count"] == 1
    assert body["bus_count"] == 1
    assert body["truck_count"] == 1
    assert body["total_vehicle_count"] == 4
    assert body["num_of_vehicles"] == 4
    assert body["db_inserted"] is False
    assert body["confidence_threshold"] == 0.2
    assert body["raw_detection_count"] == 5
    assert body["db_latency_ms"] is None
    assert "function_latency_ms" in body
    mock_post.assert_called_once()


@patch("handler.psycopg2.connect")
@patch("handler.requests.post")
def test_db_enabled_false_skips_connect(mock_post, mock_connect, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"predictions": [[[0, 0, 1, 1, 0.9, 2]]]}
    mock_post.return_value = mock_resp

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 200
    mock_connect.assert_not_called()


@patch("handler.psycopg2.connect")
@patch("handler.requests.post")
def test_db_enabled_insert_success(mock_post, mock_connect, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "true")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"predictions": [[[0, 0, 1, 1, 0.9, 2]]]}
    mock_post.return_value = mock_resp

    mock_cur = MagicMock()
    mock_cur.fetchone.return_value = (42,)
    mock_conn = MagicMock()
    mock_conn.cursor.return_value.__enter__.return_value = mock_cur
    mock_conn.cursor.return_value.__exit__.return_value = None
    mock_connect.return_value = mock_conn

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 200
    body = json.loads(r["body"])
    assert body["db_inserted"] is True
    assert body["db_latency_ms"] is not None
    assert body["raw_detection_count"] == 1
    assert body["confidence_threshold"] == 0.2
    assert mock_cur.execute.call_count == 2


@patch("handler.requests.post")
def test_yolo_timeout_returns_504(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")
    mock_post.side_effect = requests.Timeout()

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 504


@patch("handler.requests.post")
def test_yolo_connection_error_returns_502(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")
    mock_post.side_effect = requests.ConnectionError("Connection refused")

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 502
    body = json.loads(r["body"])
    assert "YOLO request failed" in body["error"]
    assert "refused" in body["error"].lower() or "Connection" in body["error"]


@patch("handler.requests.post")
def test_yolo_generic_request_exception_returns_502(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")

    class Boom(requests.RequestException):
        pass

    mock_post.side_effect = Boom("upstream failure")

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 502
    body = json.loads(r["body"])
    assert "YOLO request failed" in body["error"]


@patch("handler.requests.post")
def test_yolo_non_200_returns_502(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")
    mock_resp = MagicMock()
    mock_resp.status_code = 503
    mock_post.return_value = mock_resp

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 502


@patch("handler.requests.post")
def test_yolo_non_json_returns_502(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.side_effect = ValueError("not json")
    mock_post.return_value = mock_resp

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 502


@patch("handler.requests.post")
def test_missing_predictions_returns_502(mock_post, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "false")
    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"foo": []}
    mock_post.return_value = mock_resp

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 502


@patch("handler.psycopg2.connect")
@patch("handler.requests.post")
def test_db_insert_failure_still_200(mock_post, mock_connect, monkeypatch):
    monkeypatch.setenv("DB_ENABLED", "true")

    mock_resp = MagicMock()
    mock_resp.status_code = 200
    mock_resp.json.return_value = {"predictions": [[[0, 0, 1, 1, 0.9, 2]]]}
    mock_post.return_value = mock_resp

    mock_connect.side_effect = Exception("connection refused")

    image_b64 = _make_jpeg_b64()
    r = handle(_event({"camera_id": "c1", "image_b64": image_b64}), None)
    assert r["statusCode"] == 200
    body = json.loads(r["body"])
    assert body["db_inserted"] is False
    assert "db_error" in body
    assert body["db_latency_ms"] is not None
