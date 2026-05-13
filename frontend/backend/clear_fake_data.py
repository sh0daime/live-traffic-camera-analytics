r"""
Clear all fake data from Postgres so you can populate with real data via camera_poller.

WARNING: This deletes ALL rows from traffic_observations where camera_id starts with 'FAKE-'.
It does NOT delete real camera records or metadata.

Usage:
    cd frontend/backend
    venv\Scripts\activate.bat
    python clear_fake_data.py

After running this, populate with real data:
    cd ../../ingestion
    python camera_poller.py --camera-config cameras.example.json --iterations 10 --interval-sec 30
"""

import argparse
import os
import psycopg2

DB_CONFIG = {
    "host": os.environ.get("DB_HOST", "localhost"),
    "port": int(os.environ.get("DB_PORT", "15432")),
    "dbname": os.environ.get("DB_NAME", "traffic_monitoring"),
    "user": os.environ.get("DB_USER", "traffic_user"),
    "password": os.environ.get("DB_PASSWORD", "traffic_password"),
}


def main():
    parser = argparse.ArgumentParser(description="Clear fake observation data from Postgres.")
    parser.add_argument("--auto", action="store_true", help="Skip confirmation prompt (for scripted use)")
    args = parser.parse_args()

    print("[clear] Connecting to Postgres...")
    conn = psycopg2.connect(**DB_CONFIG)
    cur = conn.cursor()

    # Count fake observations
    cur.execute("SELECT COUNT(*) FROM traffic_observations WHERE camera_id LIKE 'FAKE-%'")
    fake_count = cur.fetchone()[0]

    # Count total observations
    cur.execute("SELECT COUNT(*) FROM traffic_observations")
    total_count = cur.fetchone()[0]

    print(f"[clear] Found {fake_count} fake observations (of {total_count} total).")

    if fake_count == 0:
        print("[clear] No fake data to delete. Exiting.")
        cur.close()
        conn.close()
        return

    if not args.auto:
        confirm = input(f"Delete {fake_count} fake observation rows? [y/N]: ")
        if confirm.strip().lower() != 'y':
            print("[clear] Aborted.")
            cur.close()
            conn.close()
            return

    cur.execute("DELETE FROM traffic_observations WHERE camera_id LIKE 'FAKE-%'")
    deleted = cur.rowcount
    conn.commit()

    cur.execute("SELECT COUNT(*) FROM traffic_observations")
    remaining = cur.fetchone()[0]

    cur.close()
    conn.close()

    print(f"[clear] Deleted {deleted} rows. {remaining} observations remaining.")
    if not args.auto:
        print("[clear] Next step: run camera_poller.py to insert real data.")


if __name__ == "__main__":
    main()
