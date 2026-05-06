import base64
import json
import requests
import cv2
import numpy as np

"""
YOLO26n Class Mapping Reference

{0: 'person', 1: 'bicycle', 2: 'car', 3: 'motorcycle', 4: 'airplane', 5: 'bus', 6: 'train', 7: 'truck', 8: 'boat', 9: 'traffic light', 10: 'fire hydrant', 11: 'stop sign', 12: 'parking meter', 13: 'bench', 14: 'bird', 15: 'cat', 16: 'dog', 17: 'horse', 18: 'sheep', 19: 'cow', 20: 'elephant', 21: 'bear', 22: 'zebra', 23: 'giraffe', 24: 'backpack', 25: 'umbrella', 26: 'handbag', 27: 'tie', 28: 'suitcase', 29: 'frisbee', 30: 'skis', 31: 'snowboard', 32: 'sports ball', 33: 'kite', 34: 'baseball bat', 35: 'baseball glove', 36: 'skateboard', 37: 'surfboard', 38: 'tennis racket', 39: 'bottle', 40: 'wine glass', 41: 'cup', 42: 'fork', 43: 'knife', 44: 'spoon', 45: 'bowl', 46: 'banana', 47: 'apple', 48: 'sandwich', 49: 'orange', 50: 'broccoli', 51: 'carrot', 52: 'hot dog', 53: 'pizza', 54: 'donut', 55: 'cake', 56: 'chair', 57: 'couch', 58: 'potted plant', 59: 'bed', 60: 'dining table', 61: 'toilet', 62: 'tv', 63: 'laptop', 64: 'mouse', 65: 'remote', 66: 'keyboard', 67: 'cell phone', 68: 'microwave', 69: 'oven', 70: 'toaster', 71: 'sink', 72: 'refrigerator', 73: 'book', 74: 'clock', 75: 'vase', 76: 'scissors', 77: 'teddy bear', 78: 'hair drier', 79: 'toothbrush'}

"""

def _json_response(status_code, payload):
    return {
        "statusCode": status_code,
        "body": json.dumps(payload)
    }

def _decode_image_bytes(image_bytes):
    np_buf = np.frombuffer(image_bytes, dtype=np.uint8)
    return cv2.imdecode(np_buf, cv2.IMREAD_COLOR)

def handle(event, context):
    body = event.body
    body_text = body if isinstance(body, str) else body.decode("utf-8")
    try:
        data = json.loads(body_text)
    except json.JSONDecodeError:
        return _json_response(400, {"error": "Invalid JSON body"})

    camera_id = data.get("camera_id")
    image_b64 = data.get("image_b64")
    if not image_b64:
        return _json_response(400, {"error": "Missing image_b64"})
    try:
        image_bytes = base64.b64decode(image_b64)
    except (ValueError, TypeError):
        return _json_response(400, {"error": "Invalid image_b64"})

    img = _decode_image_bytes(image_bytes)
    if img is None:
        return _json_response(400, {"error": "Unable to decode image"})

    h_orig, w_orig = img.shape[:2]

    img = cv2.cvtColor(img, cv2.COLOR_BGR2RGB)
    img = cv2.resize(img, (640, 640))
    img = img.astype(np.float32)
    img = img / 255.0

    images_list = img.tolist()
    payload = {"instances": [{"images": images_list}]}

    headers = {"Content-Type": "application/json"}
    response = requests.post(
        "http://yolo-service.default.svc.cluster.local:8501/v1/models/yolo26n:predict",
        data=json.dumps(payload),
        headers=headers
    )
    
    try:
        result = response.json()
    except ValueError:
        return _json_response(502, {"error": "Model response is not JSON"})

    num_of_vehicles = 0

    for box in result['predictions'][0]:
        conf = float(box[4])
        class_id = int(box[5])
        if conf > 0.2 and class_id in [2, 5, 7]:  # car, bus, truck
            num_of_vehicles += 1

            # x1, y1, x2, y2 = box[:4]
    
            # # rescale
            # x1 = int(x1 * scale_x)
            # y1 = int(y1 * scale_y)
            # x2 = int(x2 * scale_x)
            # y2 = int(y2 * scale_y)
    
            # print(f"Box: {[x1,y1,x2,y2]}  Conf: {conf:.2f}")
    
            # # draw
            # cv2.rectangle(original_img, (x1, y1), (x2, y2), (0, 255, 0), 2)
            # cv2.putText(original_img, f"{conf:.2f}", (x1, max(20, y1-10)),
            #             cv2.FONT_HERSHEY_SIMPLEX, 0.6, (0,255,0), 2)

    return _json_response(200, {"camera_id": camera_id, "num_of_vehicles": num_of_vehicles})
