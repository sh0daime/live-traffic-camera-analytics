"""
Test for local image pipeline function (before deployment). Make sure to run the function locally before running this test.

Usage:
faas-cli local-run image-pipeline
python image-pipeline-localtest.py

"""


import base64
import requests

with open("H307F.JPG", "rb") as f:
    image_b64 = base64.b64encode(f.read()).decode("ascii")

payload = {
    "camera_id": "cam-001",
    "image_b64": image_b64
}

resp = requests.post(
    "http://127.0.0.1:8080",
    json=payload
)
print(resp.json())
