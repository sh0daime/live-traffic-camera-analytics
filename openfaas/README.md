# Description

This folder contains the serverless function that can be deployed in OpenFaas (Replacement of AWS Lambda function)

|Function Name|Description|
|----|----|
|image-pipeline|A simple function that accepts a image in b64 format, processes it, sends the image to the yolo serving pods, returns the number of cars detected in the image. (Note that the final goal of this function is to store the camera location and numbers of car in a database for traffic analytics. )|

# 0 Prerequisite

The kubernetes cluster is running and OpenFaas is installed in the cluster. 

# 1 Connect to OpenFaas Gateway

```bash
# Check if openfaas is running
kubectl rollout status -n openfaas deploy/gateway

# Forward the openfaas gateway port from the pod to the local machine
kubectl port-forward -n openfaas svc/gateway 8080:8080 &

# Connect and login
# Note that the default login address for faas-cli is 127.0.0.1:8080, which is consistent with the above commands. If you modify the above command or are operating a remote cluster with different address, you need to adjust correspondingly. 
PASSWORD=$(kubectl get secret -n openfaas basic-auth -o jsonpath="{.data.basic-auth-password}" | base64 --decode; echo)
echo -n $PASSWORD | faas-cli login --username admin --password-stdin
 
# Check the connection
faas-cli list 
```

# 2 Deploy Existing Serverless Functions

Follow this guide to deploy the serverless functions using stack.yaml to the openfaas service. Note that, this part will not build a new image from the source code in `\image-pipeline`. Instead, it will use a image that is already built and pushed to [docker hub](https://hub.docker.com/r/imwilsonwu/comp4651s26g3-image-pipeline), as specified in stack.yaml. 

```bash
# Make sure you are in the folder that contains the stack.yaml

faas-cli deploy
```

# 3 Create and Deploy a new Serverless Function

You can reference to [this youtube video](https://www.youtube.com/watch?v=igv9LRPzZbE&t=208s) for a reference. 

Below is a summary:

```bash
faas-cli new --lang python3-http-debian --prefix [YOUR DOCKER HUB USER NAME] image-pipeline 

# python3-http-debian is one of the templates
# image-pipeline is the name of the function
# need to enter your docker hub username under --prefix (And the image built will be pushed to your docker hub by default)

# After creation, you can modify the source code in the corresponding folder


faas-cli local-run image-pipeline # Local testing. You can reference to image-pipeline-localtest.py

faas-cli build
faas-cli push
faas-cli deploy
```






