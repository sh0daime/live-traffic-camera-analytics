[![Review Assignment Due Date](https://classroom.github.com/assets/deadline-readme-button-22041afd0340ce965d47ae6ef1cefeee28c7c493a6346c4f15d667ab976d596c.svg)](https://classroom.github.com/a/rq4uekxF)

# Large-Scale Traffic Camera Image Processing for Traffic Anlytics

The goal is to provide an open-source replacement for [AWS Image Processing Application](https://github.com/aws-samples/lambda-refarch-imagerecognition) but have a focus on traffic camera data processing. 

Basically it involves the following step

1. Edge traffic cameras continues to upload image to S3 storage in large scale (simulated by a python scripts that emitting real-time traffic CCTV snapshot images retrived from [HK OpenData Platform](https://data.gov.hk/en-data/dataset/hk-td-tis_2-traffic-snapshot-images))
2. The upload triggers a serverless function (deployed in OpenFaas, replacing AWS Lambda) that processes one image. It will call several other services for analytics (step 3). 
3. The serverless functions will mainly call the computer vision model (YOLO) deployed in the cluster, as a replacement of AWS rekognition. It will analyze the number of cars in the image and return to the serverless function. (Can have more analysis and processing in parallel)
4. The serverless functions store the analytics result (mainly the location, time and number of cars) into a Postgres database (as a replacement of AWS dynamodb). 
5. Historical data is visualized in a frontend (also deployed as a serverless function in openfaas; or in other methods) that visualize the traffic trend in different regions and time.  

Things are decoupled and deployed in kubernetes cluster, the serverless functions and computer vision model serving can scale easily and independently, which can allow a very large parallel processing of city-wise camera images. 

# Progress

Currently only two key steps are implemented. Basically 

1. The serverless function is PARTIALLY implemented (Directly accepting an image in b64, call the yolo serving, return the number of cars)
2. The yolo model service

# Deployment

## 1 Creating a Kubernetes Cluster and Install OpenFaas

### 1.1 Install Minikube
For convenience, use minikube as a single-machine kubernetes cluster for development. Simply follow until step 2 in [MiniKube Doc](https://minikube.sigs.k8s.io/docs/start/)

Minikube contains a kubectl that can be used to interact with the cluster, which can be accessed by `minikube kubectl` (e.g. `minikube kubectl -- get po -A`). To complete the following step, we need to map `minkube kubectl` to `kubectl` so that we can directly use `kubectl` to interact with the cluster. 

```bash
ln -s $(which minikube) /usr/local/bin/kubectl
```

### 1.2 Install OpenFaas

Makesure your kubectl is connected to the cluster, and then run 

```bash
arkade install openfaas-ce

# Check if the deployment success
kubectl rollout status -n openfaas deploy/gateway
```


## 2 Deploy Kubernetes Services 

To deploy the kubernetes services (currently only the yolo inferencing service), you can directly deploy using a built docker image pushed in docker hub (image url defined in `deploy/yolo.yaml`). Check `/tfserving` folder for how the image was built.  

To deploy, inside `/deploy` folder, call

```bash
# Make sure your kubectl is connected to the cluster
kubectl apply
```

## 3 Deploy OpenFaas Serverless Function

To deploy the openfaas serverless functions, you can directly deploy using built docker images pushed in docker hub (image url defined in `openfaas/stack.yaml`). Check `/openfaas` folder for how the image was built.  

To deploy, check step 0-2 in `/openfaas/README.md`.

## 4 Testing
You can check faas-test.py for a current outcome. 

# Development

Please check `/openfaas` for the development of openfaas serverless functions. 

Check `/tfserving` for building an image for YOLO inferencing that can work in kubernetes cluster. 
