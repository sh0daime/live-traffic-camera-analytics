import base64
import requests

#with open("H307F.JPG", "rb") as f:
#    image_b64 = base64.b64encode(f.read()).decode("ascii")

import requests

resp = requests.get("https://tdcctv.data.one.gov.hk/TH101F.JPG", timeout=10)
resp.raise_for_status()
image_b64 = base64.b64encode(resp.content).decode("ascii")

payload = {
    "camera_id": "cam-001",
    "image_b64": image_b64
}

resp = requests.post(
    "http://127.0.0.1:8080/function/image-pipeline",
    json=payload
)
print(resp)
print(resp.json())
