"""
Seed fake data into Postgres for frontend development.
Run this when you don't have real poller data yet.

Prerequisite:
    kubectl port-forward svc/traffic-postgres 15432:5432

Usage:
    cd frontend/backend
    python seed_fake_data.py
"""

import os
import random
from datetime import datetime, timedelta, timezone

import psycopg2

DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", "15432")),
    "dbname": os.environ.get("DB_NAME", "traffic_monitoring"),
    "user": os.environ.get("DB_USER", "traffic_user"),
    "password": os.environ.get("DB_PASSWORD", "traffic_password"),
}

REGIONS = ["Hong Kong Island", "Kowloon", "New Territories"]


def get_db_conn():
    return psycopg2.connect(**DB_CONFIG)


def seed_cameras(cur):
    """Insert fake cameras if not enough exist."""
    cur.execute("SELECT COUNT(*) FROM traffic_cameras")
    count = cur.fetchone()[0]
    if count >= 10:
        print(f"[seed] traffic_cameras already has {count} rows, skipping camera seed.")
        return

    for i, region in enumerate(REGIONS):
        for j in range(5):
            cam_id = f"FAKE-{region[:3].upper()}-{j:02d}"
            lat = 22.2 + random.random() * 0.3
            lng = 113.9 + random.random() * 0.4
            cur.execute(
                """
                INSERT INTO traffic_cameras
                (camera_id, region, district, description, latitude, longitude, image_url, is_active)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                ON CONFLICT (camera_id) DO NOTHING
                """,
                (
                    cam_id,
                    region,
                    f"District-{j}",
                    f"Fake Road {j} in {region}",
                    lat,
                    lng,
                    "https://tdcctv.data.one.gov.hk/H307F.JPG",
                    True,
                ),
            )
    print("[seed] Inserted fake cameras.")


def seed_observations(cur, cameras):
    """Insert 7 days of fake observations."""
    now = datetime.now(timezone.utc)
    total_rows = 0

    for cam in cameras:
        cam_id = cam[0]
        region = cam[1] if cam[1] else random.choice(REGIONS)
        for h in range(24 * 7):
            ts = now - timedelta(hours=h)
            total = random.randint(0, 50)
            car = int(total * 0.6)
            mc = int(total * 0.15)
            bus = int(total * 0.1)
            truck = total - car - mc - bus

            cur.execute(
                """
                INSERT INTO traffic_observations
                (camera_id, camera_name, region, image_url, captured_at, processed_at,
                 total_vehicle_count, car_count, motorcycle_count, bus_count, truck_count,
                 model_latency_ms, function_latency_ms, confidence_threshold, raw_detection_count)
                VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    cam_id,
                    f"Camera {cam_id}",
                    region,
                    "https://tdcctv.data.one.gov.hk/H307F.JPG",
                    ts,
                    ts,
                    total,
                    car,
                    mc,
                    bus,
                    truck,
                    random.randint(50, 200),
                    random.randint(100, 500),
                    0.2,
                    total + random.randint(5, 20),
                ),
            )
            total_rows += 1

    print(f"[seed] Inserted {total_rows} fake observations.")


def main():
    print("[seed] Connecting to Postgres...")
    conn = get_db_conn()
    cur = conn.cursor()

    seed_cameras(cur)

    cur.execute("SELECT camera_id, region FROM traffic_cameras LIMIT 50")
    cameras = cur.fetchall()

    if not cameras:
        print("[seed] ERROR: No cameras found after seeding. Abort.")
        cur.close()
        conn.close()
        return

    seed_observations(cur, cameras)

    conn.commit()
    cur.close()
    conn.close()

    # Verify
    conn2 = get_db_conn()
    cur2 = conn2.cursor()
    cur2.execute("SELECT COUNT(*) FROM traffic_observations")
    obs_count = cur2.fetchone()[0]
    cur2.close()
    conn2.close()

    print(f"[seed] Done! traffic_observations now has {obs_count} rows.")


if __name__ == "__main__":
    main()
