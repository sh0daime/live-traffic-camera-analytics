#!/usr/bin/env python3
"""Load traffic camera metadata from XML into Postgres (upsert traffic_cameras)."""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

import psycopg2

from camera_xml import load_camera_rows_from_xml

INSERT_SQL = """
INSERT INTO traffic_cameras (
    camera_id, region, district, description,
    easting, northing, latitude, longitude, image_url
) VALUES (
    %s, %s, %s, %s,
    %s, %s, %s, %s, %s
)
ON CONFLICT (camera_id) DO UPDATE SET
    region = EXCLUDED.region,
    district = EXCLUDED.district,
    description = EXCLUDED.description,
    easting = EXCLUDED.easting,
    northing = EXCLUDED.northing,
    latitude = EXCLUDED.latitude,
    longitude = EXCLUDED.longitude,
    image_url = EXCLUDED.image_url,
    updated_at = NOW()
"""


def main(argv: list[str] | None = None) -> int:
    p = argparse.ArgumentParser(
        description="Import / upsert traffic camera metadata from XML into Postgres."
    )
    p.add_argument(
        "--xml-file",
        type=Path,
        default=Path("data/Traffic_Camera_Locations_En.xml"),
        help="Path to Traffic_Camera_Locations_En.xml (default: data/Traffic_Camera_Locations_En.xml)",
    )
    p.add_argument("--db-host", default="localhost", help="Postgres host (default: localhost)")
    p.add_argument(
        "--db-port", type=int, default=15432, help="Postgres port (default: 15432)"
    )
    p.add_argument(
        "--db-name", default="traffic_monitoring", help="Database name (default: traffic_monitoring)"
    )
    p.add_argument("--db-user", default="traffic_user", help="DB user (default: traffic_user)")
    p.add_argument(
        "--db-password",
        default="traffic_password",
        help="DB password (default: traffic_password)",
    )
    args = p.parse_args(argv)

    if not args.xml_file.is_file():
        print(f"error: XML file not found: {args.xml_file.resolve()}", file=sys.stderr)
        print(
            "Place Traffic_Camera_Locations_En.xml there or pass --xml-file.",
            file=sys.stderr,
        )
        return 1

    try:
        rows = load_camera_rows_from_xml(args.xml_file)
    except ValueError as e:
        print(f"error: {e}", file=sys.stderr)
        return 1

    try:
        conn = psycopg2.connect(
            host=args.db_host,
            port=args.db_port,
            dbname=args.db_name,
            user=args.db_user,
            password=args.db_password,
            connect_timeout=30,
        )
    except psycopg2.Error as e:
        print(f"error: could not connect to Postgres at {args.db_host}:{args.db_port}: {e}", file=sys.stderr)
        print(
            "Tip: kubectl port-forward svc/traffic-postgres 15432:5432",
            file=sys.stderr,
        )
        return 1

    inserted = 0
    updated = 0

    try:
        with conn:
            with conn.cursor() as cur:
                cur.execute("SELECT camera_id FROM traffic_cameras")
                existing = {r[0] for r in cur.fetchall()}

                for row in rows:
                    cid = row["camera_id"]
                    if cid in existing:
                        updated += 1
                    else:
                        inserted += 1
                        existing.add(cid)

                    cur.execute(
                        INSERT_SQL,
                        (
                            cid,
                            row["region"],
                            row["district"],
                            row["description"],
                            row["easting"],
                            row["northing"],
                            row["latitude"],
                            row["longitude"],
                            row["image_url"],
                        ),
                    )
    except psycopg2.Error as e:
        print(f"error: Postgres upsert failed: {e}", file=sys.stderr)
        return 1
    finally:
        conn.close()

    print(f"Parsed {len(rows)} cameras from {args.xml_file}.")
    print(f"Inserted: {inserted} | Updated (upsert overwrite): {updated}")
    print("Done.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
