#!/usr/bin/env python3
"""Generate a camera JSON config for camera_poller.py from traffic camera XML."""

from __future__ import annotations

import argparse
import json
import random
import sys
from collections import defaultdict
from pathlib import Path
from typing import Any

from camera_xml import load_camera_rows_from_xml


def _row_to_record(row: dict[str, Any]) -> dict[str, Any]:
    rec: dict[str, Any] = {
        "camera_id": row["camera_id"],
        "camera_name": row["description"],
        "region": row["region"],
        "district": row["district"],
        "image_url": row["image_url"],
    }
    if row["latitude"] is not None:
        rec["latitude"] = row["latitude"]
    if row["longitude"] is not None:
        rec["longitude"] = row["longitude"]
    return rec


def _stratified_random_sample(rows: list[dict[str, Any]], n: int, seed: int | None) -> list[dict[str, Any]]:
    """Round-robin pick from region pools (each shuffled) for geographic spread."""
    rng = random.Random(seed)
    by_region: dict[str, list[dict[str, Any]]] = defaultdict(list)
    for r in rows:
        reg = (r.get("region") or "").strip() or "(unknown)"
        by_region[reg].append(r)

    for reg in by_region:
        rng.shuffle(by_region[reg])

    region_order = list(by_region.keys())
    rng.shuffle(region_order)
    indices = {reg: 0 for reg in region_order}

    out: list[dict[str, Any]] = []
    while len(out) < n:
        progressed = False
        for reg in region_order:
            if len(out) >= n:
                break
            pool = by_region[reg]
            i = indices[reg]
            if i < len(pool):
                out.append(pool[i])
                indices[reg] += 1
                progressed = True
        if not progressed:
            break
    return out


def _uniform_random_sample(rows: list[dict[str, Any]], n: int, seed: int | None) -> list[dict[str, Any]]:
    rng = random.Random(seed)
    dup = list(rows)
    rng.shuffle(dup)
    return dup[:n]


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description=(
            "Generate camera JSON (for camera_poller.py) from HK traffic camera XML."
        )
    )
    p.add_argument(
        "--xml-file",
        type=Path,
        default=Path("data/Traffic_Camera_Locations_En.xml"),
        help="Path to Traffic_Camera_Locations_En.xml (default: data/Traffic_Camera_Locations_En.xml)",
    )
    p.add_argument(
        "--output",
        type=Path,
        default=Path("ingestion/cameras.generated.json"),
        help="Output JSON path (default: ingestion/cameras.generated.json)",
    )
    p.add_argument(
        "--region",
        default=None,
        help="If set, only cameras in this exact region string (after strip).",
    )
    p.add_argument(
        "--district",
        default=None,
        help="If set, only cameras in this exact district string (after strip).",
    )
    p.add_argument(
        "--limit",
        type=int,
        default=None,
        help=(
            "If set, keep only the first N cameras after filters (XML order). "
            "The poller also has its own --limit for a runtime cap."
        ),
    )
    p.add_argument(
        "--sample",
        type=int,
        default=None,
        metavar="N",
        help=(
            "After filters, randomly keep N cameras. "
            "Use with --sample-strategy (default: stratified for regional spread). "
            "Ignored if absent."
        ),
    )
    p.add_argument(
        "--sample-strategy",
        choices=("stratified", "uniform"),
        default="stratified",
        help=(
            "stratified: round-robin random picks across regions (~even spread). "
            "uniform: i.i.d. random over all filtered cameras."
        ),
    )
    p.add_argument(
        "--seed",
        type=int,
        default=None,
        help="RNG seed for repeatable --sample runs.",
    )
    args = p.parse_args(argv)

    if args.limit is not None and args.sample is not None:
        print("error: use only one of --limit or --sample", file=sys.stderr)
        return 1

    if not args.xml_file.is_file():
        print(f"error: XML file not found: {args.xml_file.resolve()}", file=sys.stderr)
        return 1

    try:
        rows = load_camera_rows_from_xml(args.xml_file)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    want_region = args.region.strip() if args.region else None
    want_district = args.district.strip() if args.district else None

    filtered_raw: list[dict[str, Any]] = []
    for row in rows:
        if want_region is not None and row["region"] != want_region:
            continue
        if want_district is not None and row["district"] != want_district:
            continue
        filtered_raw.append(row)

    out: list[dict[str, Any]]

    if args.sample is not None:
        if args.sample < 1:
            print("error: --sample must be >= 1", file=sys.stderr)
            return 1

        if args.sample > len(filtered_raw):
            print(
                f"warning: only {len(filtered_raw)} cameras match filters "
                f"(requested --sample {args.sample}); writing all of them.",
                file=sys.stderr,
            )

        take = min(args.sample, len(filtered_raw))
        if args.sample_strategy == "stratified":
            sampled_rows = _stratified_random_sample(filtered_raw, take, args.seed)
        else:
            sampled_rows = _uniform_random_sample(filtered_raw, take, args.seed)
        out = [_row_to_record(r) for r in sampled_rows]

        by_r: dict[str, int] = defaultdict(int)
        for r in sampled_rows:
            reg = (r.get("region") or "").strip() or "(unknown)"
            by_r[reg] += 1
        print(
            "Sample spread (cameras per region): "
            + ", ".join(f"{k}={v}" for k, v in sorted(by_r.items(), key=lambda x: (-x[1], x[0]))),
            file=sys.stderr,
        )
    elif args.limit is not None:
        if args.limit < 1:
            print("error: --limit must be >= 1", file=sys.stderr)
            return 1
        out = [_row_to_record(r) for r in filtered_raw[: args.limit]]
    else:
        out = [_row_to_record(r) for r in filtered_raw]

    if not out:
        print(
            "warning: no cameras matched filters; writing empty array [].",
            file=sys.stderr,
        )

    try:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(
            json.dumps(out, indent=2, ensure_ascii=False) + "\n",
            encoding="utf-8",
        )
    except OSError as e:
        print(f"error: could not write {args.output}: {e}", file=sys.stderr)
        return 1

    print(f"Wrote {len(out)} cameras to {args.output.resolve()}.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
