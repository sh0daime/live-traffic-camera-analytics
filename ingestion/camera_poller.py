#!/usr/bin/env python3
"""Poll public traffic camera URLs and send snapshots to the OpenFaaS image-pipeline."""

from __future__ import annotations

import argparse
import base64
import json
import statistics
import sys
import time
from concurrent.futures import ThreadPoolExecutor, as_completed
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


def _build_payload(
    camera: dict[str, Any], captured_at: str, image_b64: str
) -> dict[str, Any]:
    cam_id = camera["camera_id"]
    payload: dict[str, Any] = {
        "camera_id": cam_id,
        "camera_name": camera.get("camera_name"),
        "region": camera.get("region"),
        "image_url": camera["image_url"],
        "captured_at": captured_at,
        "image_b64": image_b64,
    }
    if "district" in camera:
        payload["district"] = camera["district"]
    if "latitude" in camera:
        payload["latitude"] = camera["latitude"]
    if "longitude" in camera:
        payload["longitude"] = camera["longitude"]
    return payload


def process_camera(
    camera: dict[str, Any],
    args: argparse.Namespace,
    round_number: int,
) -> dict[str, Any]:
    """Fetch one camera snapshot and optionally POST to OpenFaaS. Thread-safe."""
    _ = round_number  # reserved for scheduling / correlation in future variants
    cam_id = camera["camera_id"]
    t_total0 = time.perf_counter()

    def finish(
        success: bool,
        *,
        error: str | None = None,
        fetch_bytes: int = 0,
        function_status_code: int | None = None,
        total_vehicle_count: Any | None = None,
        db_inserted: Any | None = None,
        request_latency_ms: float | None = None,
        snapshot_stored: Any | None = None,
        snapshot_object_key: Any | None = None,
        snapshot_url: Any | None = None,
    ) -> dict[str, Any]:
        return {
            "camera_id": cam_id,
            "success": success,
            "error": error,
            "fetch_bytes": fetch_bytes,
            "function_status_code": function_status_code,
            "total_vehicle_count": total_vehicle_count,
            "db_inserted": db_inserted,
            "request_latency_ms": request_latency_ms,
            "snapshot_stored": snapshot_stored,
            "snapshot_object_key": snapshot_object_key,
            "snapshot_url": snapshot_url,
            "total_latency_ms": (time.perf_counter() - t_total0) * 1000.0,
        }

    try:
        ok_dl, img_bytes, dl_err = _fetch_image(
            camera["image_url"], args.request_timeout_sec
        )
        if not ok_dl or img_bytes is None:
            return finish(False, error=dl_err or "download failed")

        fetch_bytes = len(img_bytes)
        image_b64 = base64.b64encode(img_bytes).decode("ascii")
        captured_at = _utc_now_iso_z()
        payload = _build_payload(camera, captured_at, image_b64)

        if args.dry_run:
            return finish(True, fetch_bytes=fetch_bytes)

        t_req0 = time.perf_counter()
        sent, status, resp_json, call_err = _call_function(
            args.function_url,
            payload,
            args.request_timeout_sec,
            dry_run=False,
        )
        req_ms = (time.perf_counter() - t_req0) * 1000.0

        if not sent:
            return finish(
                False,
                error=call_err or "function request failed",
                fetch_bytes=fetch_bytes,
                request_latency_ms=req_ms,
            )

        if status is None:
            return finish(
                False,
                error="missing HTTP status",
                fetch_bytes=fetch_bytes,
                request_latency_ms=req_ms,
            )

        if status != 200:
            return finish(
                False,
                error=f"HTTP {status}",
                fetch_bytes=fetch_bytes,
                function_status_code=status,
                request_latency_ms=req_ms,
            )

        if not isinstance(resp_json, dict):
            return finish(
                False,
                error="invalid JSON response",
                fetch_bytes=fetch_bytes,
                function_status_code=status,
                request_latency_ms=req_ms,
            )

        total = resp_json.get("total_vehicle_count")
        db_ins = resp_json.get("db_inserted")
        snap_ok = resp_json.get("snapshot_stored")
        snap_key = resp_json.get("snapshot_object_key")
        snap_url = resp_json.get("snapshot_url")
        return finish(
            True,
            fetch_bytes=fetch_bytes,
            function_status_code=status,
            total_vehicle_count=total,
            db_inserted=db_ins,
            request_latency_ms=req_ms,
            snapshot_stored=snap_ok,
            snapshot_object_key=snap_key,
            snapshot_url=snap_url,
        )
    except Exception as e:
        return finish(False, error=f"unexpected exception: {e}")


def _log_round_result(round_no: int, r: dict[str, Any], dry_run: bool) -> None:
    cid = r["camera_id"]
    pref = f"Round {round_no} | {cid}"
    ms = r["total_latency_ms"]
    if r["success"]:
        if dry_run:
            _log(
                f"{pref} | dry-run OK | fetch_bytes={r['fetch_bytes']} | "
                f"total_latency_ms={ms:.1f}"
            )
        else:
            req = r.get("request_latency_ms")
            req_s = f"{req:.1f}" if req is not None else "n/a"
            ss = r.get("snapshot_stored")
            snap_log = "snapshot=true" if ss is True else "snapshot=false"
            _log(
                f"{pref} | OK | status={r.get('function_status_code')} | "
                f"total_vehicle_count={r.get('total_vehicle_count')} | "
                f"db_inserted={r.get('db_inserted')} | {snap_log} | "
                f"request_latency_ms={req_s} | total_latency_ms={ms:.1f}"
            )
    else:
        code = r.get("function_status_code")
        cs = "" if code is None else f" | http={code}"
        _log(f"{pref} | FAILED{cs} | {r.get('error')}")


def _print_round_summary(
    round_no: int,
    results: list[dict[str, Any]],
    round_duration_sec: float,
    dry_run: bool,
) -> None:
    attempted = len(results)
    success_count = sum(1 for x in results if x["success"])
    failure_count = attempted - success_count

    totals = [x["total_latency_ms"] for x in results]
    reqs = [
        float(x["request_latency_ms"])
        for x in results
        if x.get("request_latency_ms") is not None
    ]
    vehicles: list[float] = []
    if not dry_run:
        for x in results:
            if x["success"]:
                tv = x.get("total_vehicle_count")
                if isinstance(tv, (int, float)):
                    vehicles.append(float(tv))

    avg_total = statistics.mean(totals) if totals else 0.0
    avg_req = statistics.mean(reqs) if reqs else 0.0
    avg_veh = statistics.mean(vehicles) if vehicles else 0.0

    _log("")
    _log(f"Round {round_no} summary:")
    _log(f"  cameras_attempted={attempted}")
    _log(f"  success_count={success_count}")
    _log(f"  failure_count={failure_count}")
    _log(f"  round_duration_sec={round_duration_sec:.2f}")
    _log(f"  average_request_latency_ms={avg_req:.2f}")
    _log(f"  average_total_latency_ms={avg_total:.2f}")
    if dry_run:
        _log("  average_vehicle_count=n/a (dry-run)")
    else:
        _log(f"  average_vehicle_count={avg_veh:.4f} (successful non-empty only)")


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
        help="Target seconds between round start times (default: 60)",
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
    p.add_argument(
        "--max-workers",
        type=int,
        default=1,
        help="Max concurrent cameras per round (1 = sequential, default: 1)",
    )
    p.add_argument(
        "--limit",
        type=int,
        default=0,
        help="Use only first N cameras from config (0 = all, default: 0)",
    )
    args = p.parse_args(argv)

    if args.max_workers < 1:
        _log("error: --max-workers must be >= 1")
        return 1
    if args.limit < 0:
        _log("error: --limit must be >= 0")
        return 1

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

    if args.limit > 0:
        cameras = cameras[: args.limit]
        _log(f"using first {len(cameras)} camera(s) (--limit {args.limit})")

    round_no = 0
    while True:
        round_no += 1
        t_round0 = time.perf_counter()
        results: list[dict[str, Any]] = []

        with ThreadPoolExecutor(max_workers=args.max_workers) as executor:
            future_to_cam: dict[object, str] = {}
            for cam in cameras:
                fut = executor.submit(process_camera, cam, args, round_no)
                future_to_cam[fut] = cam["camera_id"]

            for fut in as_completed(future_to_cam):
                cam_id_fallback = future_to_cam[fut]
                try:
                    r = fut.result()
                except Exception as e:
                    r = {
                        "camera_id": cam_id_fallback,
                        "success": False,
                        "error": f"future failed: {e}",
                        "fetch_bytes": 0,
                        "function_status_code": None,
                        "total_vehicle_count": None,
                        "db_inserted": None,
                        "request_latency_ms": None,
                        "snapshot_stored": None,
                        "snapshot_object_key": None,
                        "snapshot_url": None,
                        "total_latency_ms": 0.0,
                    }
                results.append(r)
                _log_round_result(round_no, r, args.dry_run)

        round_duration_sec = time.perf_counter() - t_round0
        _print_round_summary(
            round_no, results, round_duration_sec, args.dry_run
        )

        if args.iterations > 0 and round_no >= args.iterations:
            break

        if args.iterations == 0 or round_no < args.iterations:
            elapsed = time.perf_counter() - t_round0
            if args.interval_sec > 0:
                if elapsed < args.interval_sec:
                    time.sleep(args.interval_sec - elapsed)
                else:
                    _log(
                        f"Round took {elapsed:.1f}s, which exceeds interval "
                        f"{args.interval_sec}s."
                    )

    return 0


if __name__ == "__main__":
    sys.exit(main())
