import base64
import json
import requests
import cv2
import numpy as np

def test_http(img_path):
    with open(img_path, "rb") as image_file:
        encoded_string = base64.b64encode(image_file.read()).decode('utf-8')
    params = {"inputs": {"images": [{"b64": encoded_string}]}}
#    print(params)
    data = json.dumps(params)
    rep = requests.post("http://localhost:8501/v1/models/yolo26n:predict", data=data)
    return rep.json()


def test_http(img_path):
    # 1. Load and preprocess image to match model input
    img = cv2.imread(img_path)
    img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)  # Convert BGR to RGB
    img = cv2.resize(img, (640, 640))           # Resize to 640x640
    img = img.astype(np.float32)                # Convert to float32
    img = img / 255.0                           # Normalize to [0, 1] (common for YOLO)
#    img = np.expand_dims(img, axis=0)           # Add batch dimension -> (1, 640, 640, 3)
    
    # 2. Convert to list format for JSON serialization
    images_list = img.tolist()
    
    # 3. Build request (use "instances" format for REST API)
    payload = {"instances": [{"images": images_list}]}
    # Alternative format if above doesn't work:
    # payload = {"inputs": {"images": images_list}}
    
    # 4. Send request
    headers = {"Content-Type": "application/json"}
    response = requests.post(
        "http://localhost:8501/v1/models/yolo26n:predict",
        data=json.dumps(payload),
        headers=headers
    )
    return response.json()

result = test_http("H307F.JPG")
print(result)
