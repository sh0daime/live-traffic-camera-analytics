#!/usr/bin/env python3
r"""Generate fake prediction data for frontend development.

Usage:
    cd frontend/backend
    venv\Scripts\activate.bat
    python seed_predictions.py

Prerequisite:
    kubectl port-forward svc/traffic-postgres 15432:5432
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

MODEL_NAME = "spark-xgboost-v1"
MODEL_VERSION = "1.0.0"
HORIZONS = [30, 60, 120]  # minutes
CONGESTION_LEVELS = ["low", "moderate", "high", "severe"]


def get_cameras(conn):
    cur = conn.cursor()
    cur.execute("SELECT camera_id, region FROM traffic_cameras LIMIT 20")
    rows = cur.fetchall()
    cur.close()
    return rows


def seed_predictions(conn, cameras, num_predictions_per_cam=12):
    cur = conn.cursor()
    now = datetime.now(timezone.utc)

    # Clear old fake predictions
    cur.execute("DELETE FROM traffic_predictions WHERE model_name = %s", (MODEL_NAME,))
    deleted = cur.rowcount
    print(f"Cleared {deleted} old predictions for model {MODEL_NAME}")

    total = 0
    for cam_id, region in cameras:
        base_count = random.randint(5, 40)
        for i in range(num_predictions_per_cam):
            horizon = random.choice(HORIZONS)
            prediction_made_at = now - timedelta(hours=i)
            target_time = prediction_made_at + timedelta(minutes=horizon)

            # Predicted count with some trend
            trend = random.gauss(0, 5)
            predicted = max(0, int(base_count + trend + random.randint(-3, 3)))

            # Congestion level based on predicted count
            if predicted <= 10:
                congestion = "low"
            elif predicted <= 25:
                congestion = "moderate"
            elif predicted <= 40:
                congestion = "high"
            else:
                congestion = "severe"

            cur.execute(
                """
                INSERT INTO traffic_predictions (
                    camera_id, prediction_made_at, target_time, horizon_minutes,
                    predicted_vehicle_count, predicted_congestion_level,
                    model_name, model_version
                ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s)
                """,
                (
                    cam_id,
                    prediction_made_at,
                    target_time,
                    horizon,
                    predicted,
                    congestion,
                    MODEL_NAME,
                    MODEL_VERSION,
                ),
            )
            total += 1

    conn.commit()
    cur.close()
    print(f"Inserted {total} fake predictions for {len(cameras)} cameras.")


def seed_model_metrics(conn):
    cur = conn.cursor()
    cur.execute("DELETE FROM traffic_model_metrics WHERE model_name = %s", (MODEL_NAME,))

    for horizon in HORIZONS:
        cur.execute(
            """
            INSERT INTO traffic_model_metrics (
                model_name, model_version, horizon_minutes,
                num_training_rows, num_test_rows,
                mae, rmse, baseline_mae, baseline_rmse, notes
            ) VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
            """,
            (
                MODEL_NAME,
                MODEL_VERSION,
                horizon,
                random.randint(5000, 15000),
                random.randint(1000, 3000),
                round(random.uniform(2.0, 5.0), 3),
                round(random.uniform(3.0, 7.0), 3),
                round(random.uniform(4.0, 8.0), 3),
                round(random.uniform(5.0, 10.0), 3),
                f"Trained on {horizon}min horizon with Spark XGBoost",
            ),
        )

    conn.commit()
    cur.close()
    print(f"Inserted model metrics for horizons: {HORIZONS}")


def main():
    conn = psycopg2.connect(**DB_CONFIG)
    cameras = get_cameras(conn)
    if not cameras:
        print("No cameras found in traffic_cameras table.")
        print("Please run seed_fake_data.py or start-poller.bat first.")
        conn.close()
        return

    print(f"Found {len(cameras)} cameras.")
    seed_predictions(conn, cameras)
    seed_model_metrics(conn)
    conn.close()
    print("Done! You can now query /api/predictions and /api/model-metrics.")


if __name__ == "__main__":
    main()
