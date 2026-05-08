import tensorflow as tf

# Replace with the path to your SavedModel directory
model_path = 'yolo26n/1'

# Load the model
loaded_model = tf.saved_model.load(model_path)

# Get the default serving signature
serving_fn = loaded_model.signatures['serving_default']

# Print the structure of the input
# This shows the expected keys and their tensor specifications
print(serving_fn.structured_input_signature)
