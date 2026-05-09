CREATE TABLE IF NOT EXISTS traffic_observations (
    id BIGSERIAL PRIMARY KEY,
    camera_id TEXT NOT NULL,
    camera_name TEXT,
    region TEXT,
    image_url TEXT,
    captured_at TIMESTAMPTZ NOT NULL,
    processed_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    total_vehicle_count INTEGER NOT NULL,
    car_count INTEGER NOT NULL DEFAULT 0,
    motorcycle_count INTEGER NOT NULL DEFAULT 0,
    bus_count INTEGER NOT NULL DEFAULT 0,
    truck_count INTEGER NOT NULL DEFAULT 0,

    model_latency_ms DOUBLE PRECISION,
    function_latency_ms DOUBLE PRECISION,
    db_latency_ms DOUBLE PRECISION,
    confidence_threshold DOUBLE PRECISION,

    raw_detection_count INTEGER,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

ALTER TABLE traffic_observations
ADD COLUMN IF NOT EXISTS db_latency_ms DOUBLE PRECISION;

CREATE INDEX IF NOT EXISTS idx_traffic_observations_camera_time
ON traffic_observations (camera_id, captured_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_observations_time
ON traffic_observations (captured_at DESC);

CREATE TABLE IF NOT EXISTS traffic_cameras (
    camera_id TEXT PRIMARY KEY,
    region TEXT NOT NULL,
    district TEXT NOT NULL,
    description TEXT NOT NULL,
    easting DOUBLE PRECISION,
    northing DOUBLE PRECISION,
    latitude DOUBLE PRECISION,
    longitude DOUBLE PRECISION,
    image_url TEXT NOT NULL,
    is_active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_traffic_cameras_region
ON traffic_cameras(region);

CREATE INDEX IF NOT EXISTS idx_traffic_cameras_district
ON traffic_cameras(district);

-- ============================================================
-- Dashboard-friendly views
-- ============================================================

CREATE OR REPLACE VIEW latest_camera_observations AS
SELECT DISTINCT ON (o.camera_id)
    o.camera_id,
    c.description,
    c.region,
    c.district,
    c.latitude,
    c.longitude,
    c.image_url,
    o.captured_at,
    o.processed_at,
    o.total_vehicle_count,
    o.car_count,
    o.motorcycle_count,
    o.bus_count,
    o.truck_count,
    o.model_latency_ms,
    o.db_latency_ms,
    o.function_latency_ms,
    o.confidence_threshold,
    o.raw_detection_count
FROM traffic_observations o
LEFT JOIN traffic_cameras c
    ON o.camera_id = c.camera_id
ORDER BY o.camera_id, o.captured_at DESC;


CREATE OR REPLACE VIEW traffic_counts_per_minute AS
SELECT
    date_trunc('minute', o.captured_at) AS minute,
    o.camera_id,
    c.description,
    c.region,
    c.district,
    AVG(o.total_vehicle_count) AS avg_vehicle_count,
    MAX(o.total_vehicle_count) AS max_vehicle_count,
    MIN(o.total_vehicle_count) AS min_vehicle_count,
    COUNT(*) AS sample_count
FROM traffic_observations o
LEFT JOIN traffic_cameras c
    ON o.camera_id = c.camera_id
GROUP BY
    minute,
    o.camera_id,
    c.description,
    c.region,
    c.district
ORDER BY minute DESC;


CREATE OR REPLACE VIEW hourly_traffic_summary AS
SELECT
    date_trunc('hour', o.captured_at) AS hour,
    o.camera_id,
    c.description,
    c.region,
    c.district,
    AVG(o.total_vehicle_count) AS avg_vehicle_count,
    MAX(o.total_vehicle_count) AS peak_vehicle_count,
    AVG(o.car_count) AS avg_car_count,
    AVG(o.motorcycle_count) AS avg_motorcycle_count,
    AVG(o.bus_count) AS avg_bus_count,
    AVG(o.truck_count) AS avg_truck_count,
    AVG(o.model_latency_ms) AS avg_model_latency_ms,
    AVG(o.function_latency_ms) AS avg_function_latency_ms,
    COUNT(*) AS sample_count
FROM traffic_observations o
LEFT JOIN traffic_cameras c
    ON o.camera_id = c.camera_id
GROUP BY
    hour,
    o.camera_id,
    c.description,
    c.region,
    c.district
ORDER BY hour DESC;


CREATE OR REPLACE VIEW busiest_cameras AS
SELECT
    o.camera_id,
    c.description,
    c.region,
    c.district,
    c.latitude,
    c.longitude,
    AVG(o.total_vehicle_count) AS avg_vehicle_count,
    MAX(o.total_vehicle_count) AS peak_vehicle_count,
    COUNT(*) AS sample_count,
    MAX(o.captured_at) AS latest_observation_time
FROM traffic_observations o
LEFT JOIN traffic_cameras c
    ON o.camera_id = c.camera_id
GROUP BY
    o.camera_id,
    c.description,
    c.region,
    c.district,
    c.latitude,
    c.longitude
ORDER BY avg_vehicle_count DESC;