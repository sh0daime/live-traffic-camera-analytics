#!/usr/bin/env python3
"""Generate a camera JSON config for camera_poller.py from traffic camera XML."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from camera_xml import load_camera_rows_from_xml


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
        help="If set, keep only the first N cameras after filters.",
    )
    args = p.parse_args(argv)

    if not args.xml_file.is_file():
        print(f"error: XML file not found: {args.xml_file.resolve()}", file=sys.stderr)
        return 1

    try:
        rows = load_camera_rows_from_xml(args.xml_file)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    out: list[dict] = []
    want_region = args.region.strip() if args.region else None
    want_district = args.district.strip() if args.district else None

    for row in rows:
        if want_region is not None and row["region"] != want_region:
            continue
        if want_district is not None and row["district"] != want_district:
            continue

        rec = {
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
        out.append(rec)

    if args.limit is not None:
        if args.limit < 1:
            print("error: --limit must be >= 1", file=sys.stderr)
            return 1
        out = out[: args.limit]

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
