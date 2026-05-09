# Runs the traffic prediction job with Spark local[*] inside Kubernetes.
# JDBC driver is baked in so the container does not need network access for --packages.

FROM spark:3.5.8-python3

USER root

RUN mkdir -p /app \
    && wget -q -O /opt/spark/jars/postgresql-42.7.3.jar \
        https://jdbc.postgresql.org/download/postgresql-42.7.3.jar

WORKDIR /app
COPY requirements.txt /app/requirements.txt
COPY traffic_prediction_job.py /app/traffic_prediction_job.py

# Pin PySpark to the same minor line as the Spark distribution in the base image.
RUN pip install --no-cache-dir -r /app/requirements.txt

USER spark

ENV PATH="/opt/spark/bin:${PATH}"

# Default: submit the job; Kubernetes args can override spark-submit options.
ENTRYPOINT ["/opt/spark/bin/spark-submit"]
CMD ["--jars", "/opt/spark/jars/postgresql-42.7.3.jar", "/app/traffic_prediction_job.py"]
