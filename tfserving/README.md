# Description

This folder is specifically for building a docker image for YOLO inferencing that can be deployed in kubernetes cluster. 

If you just want to deploy, don't need to go through this. The image is built and ready in docker hub, which can be deployed using `deploy/yolo.yaml`

# 1 Export YOLO Model as TF Saved Model format

Please check yolo_conversion.py

The model exported should be in `./yolo26n_saved_model`

Currently the folder structure is `[model_name]/[model files including .pb]`.

Note that TF Serving expect a model folder that have a structure of `[model_name]/0/[model files including .pb]`. A subdirectory of 0 should be created and move all the model files into folder 0. 


# 2 Build the image based on tf-serving base image

```bash

docker run -d --name serving_base tensorflow/serving
docker cp yolo26n_saved_model serving_base:/models/yolo26n

docker commit --change "ENV MODEL_NAME yolo26n" serving_base yolo_serving

docker kill serving_base
docker rm serving_base

docker run -p 8501:8501 -t yolo_serving & # optional, for testing the image locally (check tfx_docker_inference.py)

```

Push the image to docker hub (replace with your docker hub info)

```bash
docker login
docker tag yolo_serving imwilsonwu/comp4651s26g3-yolo-serving
docker push imwilsonwu/comp4651s26g3-yolo-serving
```

Write the yaml file for this kubernetes deployment/services (please check deploy/yolo.yaml). And deploy by `kubectl apply -f yolo.yaml`

