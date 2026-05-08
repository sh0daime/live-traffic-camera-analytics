import base64
from datetime import datetime, timezone

import requests

IMAGE_URL = "https://tdcctv.data.one.gov.hk/TH101F.JPG"
FUNCTION_URL = "http://127.0.0.1:8080/function/image-pipeline"


def main():
    resp = requests.get(IMAGE_URL, timeout=10)
    resp.raise_for_status()
    image_b64 = base64.b64encode(resp.content).decode("ascii")

    captured_at = datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    payload = {
        "camera_id": "TH101F",
        "camera_name": "Traffic Camera TH101F",
        "region": "Hong Kong",
        "image_url": IMAGE_URL,
        "captured_at": captured_at,
        "image_b64": image_b64,
    }

    r = requests.post(FUNCTION_URL, json=payload, timeout=60)
    print(f"status={r.status_code}")

    try:
        body = r.json()
    except ValueError:
        print(r.text)
        return

    print("camera_id:", body.get("camera_id"))
    print("total_vehicle_count:", body.get("total_vehicle_count"))
    print("car_count:", body.get("car_count"))
    print("motorcycle_count:", body.get("motorcycle_count"))
    print("bus_count:", body.get("bus_count"))
    print("truck_count:", body.get("truck_count"))
    print("model_latency_ms:", body.get("model_latency_ms"))
    print("function_latency_ms:", body.get("function_latency_ms"))
    print("db_latency_ms:", body.get("db_latency_ms"))
    print("confidence_threshold:", body.get("confidence_threshold"))
    print("raw_detection_count:", body.get("raw_detection_count"))
    print("db_inserted:", body.get("db_inserted"))
    print("num_of_vehicles (compat):", body.get("num_of_vehicles"))
    if body.get("db_error"):
        print("db_error:", body.get("db_error"))


if __name__ == "__main__":
    main()
