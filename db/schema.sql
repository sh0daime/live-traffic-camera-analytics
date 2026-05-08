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
