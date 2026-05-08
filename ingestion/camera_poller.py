#!/usr/bin/env python3
"""Poll public traffic camera URLs and send snapshots to the OpenFaaS image-pipeline."""

from __future__ import annotations

import argparse
import base64
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

import requests


def _utc_now_iso_z() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def _log(msg: str) -> None:
    ts = _utc_now_iso_z()
    print(f"[{ts}] {msg}", flush=True)


def _load_cameras(path: Path) -> list[dict[str, Any]]:
    raw = path.read_text(encoding="utf-8")
    data = json.loads(raw)
    if not isinstance(data, list):
        raise ValueError("camera config must be a JSON array")
    return data


def _normalize_camera(entry: dict[str, Any], index: int) -> dict[str, Any] | None:
    cam_id = entry.get("camera_id")
    url = entry.get("image_url")
    if not cam_id or not url:
        _log(
            f"camera index {index}: skipping — missing camera_id or image_url"
        )
        return None
    out: dict[str, Any] = {
        "camera_id": str(cam_id),
        "camera_name": entry.get("camera_name"),
        "region": entry.get("region"),
        "image_url": str(url),
    }
    if "district" in entry:
        out["district"] = entry.get("district")
    if "latitude" in entry:
        out["latitude"] = entry.get("latitude")
    if "longitude" in entry:
        out["longitude"] = entry.get("longitude")
    return out


def _fetch_image(url: str, timeout: float) -> tuple[bool, bytes | None, str | None]:
    try:
        r = requests.get(url, timeout=timeout)
        r.raise_for_status()
        return True, r.content, None
    except requests.Timeout:
        return False, None, "download timeout"
    except requests.RequestException as e:
        return False, None, str(e)


def _call_function(
    function_url: str,
    payload: dict[str, Any],
    timeout: float,
    dry_run: bool,
) -> tuple[bool, int | None, dict[str, Any] | None, str | None]:
    if dry_run:
        return True, None, None, "dry-run (not sent)"

    try:
        r = requests.post(function_url, json=payload, timeout=timeout)
    except requests.Timeout:
        return False, None, None, "function request timeout"
    except requests.RequestException as e:
        return False, None, None, str(e)

    body: dict[str, Any] | None = None
    try:
        if r.text:
            body = r.json()
    except ValueError:
        body = None

    return True, r.status_code, body, None


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description="Poll traffic cameras and POST images to OpenFaaS image-pipeline."
    )
    p.add_argument(
        "--camera-config",
        type=Path,
        default=Path("ingestion/cameras.example.json"),
        help="Path to camera JSON config (default: ingestion/cameras.example.json)",
    )
    p.add_argument(
        "--function-url",
        default="http://127.0.0.1:8080/function/image-pipeline",
        help="OpenFaaS function HTTP URL",
    )
    p.add_argument(
        "--interval-sec",
        type=float,
        default=60.0,
        help="Seconds between polling rounds (default: 60)",
    )
    p.add_argument(
        "--iterations",
        type=int,
        default=0,
        help="Stop after N rounds (0 = run forever, default: 0)",
    )
    p.add_argument(
        "--request-timeout-sec",
        type=float,
        default=10.0,
        help="Timeout for download and function HTTP calls (default: 10)",
    )
    p.add_argument(
        "--dry-run",
        action="store_true",
        help="Fetch and encode only; do not POST to OpenFaaS",
    )
    args = p.parse_args(argv)

    try:
        raw_cameras = _load_cameras(args.camera_config)
    except (OSError, ValueError, json.JSONDecodeError) as e:
        _log(f"failed to load camera config: {e}")
        return 1

    cameras: list[dict[str, Any]] = []
    for idx, entry in enumerate(raw_cameras):
        if not isinstance(entry, dict):
            _log(f"camera index {idx}: skipping — not an object")
            continue
        norm = _normalize_camera(entry, idx)
        if norm:
            cameras.append(norm)

    if not cameras:
        _log("no valid cameras in config; exiting")
        return 1

    round_no = 0
    while True:
        round_no += 1
        for cam in cameras:
            cam_id = cam["camera_id"]
            ok_dl, img_bytes, dl_err = _fetch_image(
                cam["image_url"], args.request_timeout_sec
            )
            if not ok_dl or img_bytes is None:
                _log(
                    f"Round {round_no} | {cam_id} | fetch failed: {dl_err}"
                )
                continue

            _log(
                f"Round {round_no} | {cam_id} | fetched image: {len(img_bytes)} bytes"
            )

            image_b64 = base64.b64encode(img_bytes).decode("ascii")
            payload: dict[str, Any] = {
                "camera_id": cam_id,
                "camera_name": cam.get("camera_name"),
                "region": cam.get("region"),
                "image_url": cam["image_url"],
                "captured_at": _utc_now_iso_z(),
                "image_b64": image_b64,
            }
            if "district" in cam:
                payload["district"] = cam["district"]
            if "latitude" in cam:
                payload["latitude"] = cam["latitude"]
            if "longitude" in cam:
                payload["longitude"] = cam["longitude"]

            sent, status, resp_json, call_err = _call_function(
                args.function_url,
                payload,
                args.request_timeout_sec,
                args.dry_run,
            )

            if not sent:
                _log(
                    f"Round {round_no} | {cam_id} | function error: {call_err}"
                )
                continue

            if args.dry_run:
                _log(
                    f"Round {round_no} | {cam_id} | {call_err} | "
                    f"would POST {len(image_b64)} b64 chars"
                )
                continue

            assert status is not None
            if status != 200:
                _log(
                    f"Round {round_no} | {cam_id} | function status={status} | "
                    f"body={resp_json!r}"
                )
                continue

            if not isinstance(resp_json, dict):
                _log(
                    f"Round {round_no} | {cam_id} | function status={status} | "
                    "invalid JSON response"
                )
                continue

            total = resp_json.get("total_vehicle_count")
            db_ins = resp_json.get("db_inserted")
            _log(
                f"Round {round_no} | {cam_id} | function status={status} | "
                f"total_vehicle_count={total} | db_inserted={db_ins}"
            )

        if args.iterations > 0 and round_no >= args.iterations:
            break
        if args.iterations == 0 or round_no < args.iterations:
            time.sleep(max(0.0, args.interval_sec))

    return 0


if __name__ == "__main__":
    sys.exit(main())
