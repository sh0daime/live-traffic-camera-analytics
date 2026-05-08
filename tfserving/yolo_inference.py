from ultralytics import YOLO

# Load the exported TF SavedModel model
tf_savedmodel_model = YOLO("./yolo26n_saved_model")

# Run inference
results = tf_savedmodel_model("https://tdcctv.data.one.gov.hk/H307F.JPG")

print(results)
