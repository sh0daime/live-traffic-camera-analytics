#!/usr/bin/env python3
"""Quick database status check for start-dev.bat display."""

import psycopg2

DB_CONFIG = {
    "host": "localhost",
    "port": 15432,
    "dbname": "traffic_monitoring",
    "user": "traffic_user",
    "password": "traffic_password",
}


def main() -> int:
    try:
        conn = psycopg2.connect(**DB_CONFIG)
        cur = conn.cursor()

        cur.execute("SELECT COUNT(*) FROM traffic_observations")
        total_obs = cur.fetchone()[0]

        cur.execute(
            "SELECT COUNT(*) FROM traffic_cameras WHERE camera_id LIKE 'FAKE-%'"
        )
        fake_cam = cur.fetchone()[0]

        cur.execute(
            "SELECT COUNT(*) FROM traffic_cameras WHERE camera_id NOT LIKE 'FAKE-%'"
        )
        real_cam = cur.fetchone()[0]

        cur.close()
        conn.close()

        if fake_cam > 0 and real_cam == 0:
            print(
                f"  [Data] {total_obs:,} observations from {fake_cam} DEMO cameras"
            )
            print("  [Hint] Run 'start-poller.bat' for real traffic data.")
        elif real_cam > 0 and fake_cam == 0:
            print(
                f"  [Data] {total_obs:,} observations from {real_cam} real cameras"
            )
        elif real_cam > 0 and fake_cam > 0:
            print(
                f"  [Data] {total_obs:,} observations "
                f"({fake_cam} demo + {real_cam} real)"
            )
        else:
            print(
                "  [Data] Database is empty."
            )
            print(
                "  [Hint] Run seed_fake_data.py (demo) or start-poller.bat (real)."
            )
        return 0

    except Exception as e:
        print(f"  [Data] Could not check database ({e})")
        print("  [Hint] Wait a few seconds for port-forward to establish.")
        return 1


if __name__ == "__main__":
    exit(main())
