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

ALTER TABLE traffic_observations
ADD COLUMN IF NOT EXISTS snapshot_bucket TEXT;

ALTER TABLE traffic_observations
ADD COLUMN IF NOT EXISTS snapshot_object_key TEXT;

ALTER TABLE traffic_observations
ADD COLUMN IF NOT EXISTS snapshot_url TEXT;

ALTER TABLE traffic_observations
ADD COLUMN IF NOT EXISTS snapshot_stored BOOLEAN NOT NULL DEFAULT FALSE;

ALTER TABLE traffic_observations
ADD COLUMN IF NOT EXISTS snapshot_error TEXT;

CREATE INDEX IF NOT EXISTS idx_traffic_observations_snapshot_object
ON traffic_observations (snapshot_object_key)
WHERE snapshot_object_key IS NOT NULL;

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
    o.raw_detection_count,
    o.snapshot_bucket,
    o.snapshot_object_key,
    o.snapshot_url,
    o.snapshot_stored,
    o.snapshot_error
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
    MAX(o.captured_at) AS latest_observation_time,
    SUM(o.total_vehicle_count) AS total_vehicle_count
FROM traffic_observations o
LEFT JOIN traffic_cameras c
    ON o.camera_id = c.camera_id
GROUP BY
    o.camera_id,
    c.description,
    c.region,
    c.district,
    c.latitude,
    c.longitude;

CREATE TABLE IF NOT EXISTS traffic_predictions (
    id BIGSERIAL PRIMARY KEY,
    camera_id TEXT NOT NULL,
    prediction_made_at TIMESTAMPTZ NOT NULL,
    target_time TIMESTAMPTZ NOT NULL,
    horizon_minutes INTEGER NOT NULL,

    predicted_vehicle_count DOUBLE PRECISION NOT NULL,
    predicted_congestion_level TEXT,

    model_name TEXT NOT NULL,
    model_version TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_traffic_predictions_camera_time
ON traffic_predictions (camera_id, prediction_made_at DESC);

CREATE INDEX IF NOT EXISTS idx_traffic_predictions_target_time
ON traffic_predictions (target_time DESC);

CREATE TABLE IF NOT EXISTS traffic_model_metrics (
    id BIGSERIAL PRIMARY KEY,
    model_name TEXT NOT NULL,
    model_version TEXT,
    trained_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    horizon_minutes INTEGER NOT NULL,
    num_training_rows INTEGER,
    num_test_rows INTEGER,
    mae DOUBLE PRECISION,
    rmse DOUBLE PRECISION,
    baseline_mae DOUBLE PRECISION,
    baseline_rmse DOUBLE PRECISION,
    notes TEXT
);

CREATE OR REPLACE VIEW latest_traffic_predictions AS
SELECT DISTINCT ON (p.camera_id)
    p.camera_id,
    c.description,
    c.region,
    c.district,
    c.latitude,
    c.longitude,
    p.prediction_made_at,
    p.target_time,
    p.horizon_minutes,
    p.predicted_vehicle_count,
    p.predicted_congestion_level,
    p.model_name,
    p.model_version
FROM traffic_predictions p
LEFT JOIN traffic_cameras c
    ON p.camera_id = c.camera_id
ORDER BY p.camera_id, p.prediction_made_at DESC;

CREATE TABLE IF NOT EXISTS traffic_prediction_backtests (
    id BIGSERIAL PRIMARY KEY,
    prediction_id BIGINT NOT NULL,
    camera_id TEXT NOT NULL,
    prediction_made_at TIMESTAMPTZ NOT NULL,
    target_time TIMESTAMPTZ NOT NULL,
    horizon_minutes INTEGER NOT NULL,

    predicted_vehicle_count DOUBLE PRECISION NOT NULL,
    actual_vehicle_count DOUBLE PRECISION NOT NULL,
    absolute_error DOUBLE PRECISION NOT NULL,
    squared_error DOUBLE PRECISION NOT NULL,

    predicted_congestion_level TEXT,
    actual_congestion_level TEXT,
    congestion_match BOOLEAN,

    model_name TEXT NOT NULL,
    model_version TEXT,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),

    CONSTRAINT uq_traffic_prediction_backtests_prediction_id
    UNIQUE (prediction_id)
);

CREATE INDEX IF NOT EXISTS idx_prediction_backtests_camera_time
ON traffic_prediction_backtests (camera_id, target_time DESC);

CREATE INDEX IF NOT EXISTS idx_prediction_backtests_model_time
ON traffic_prediction_backtests (model_name, model_version, target_time DESC);

CREATE OR REPLACE VIEW latest_prediction_backtest_summary AS
SELECT
    model_name,
    model_version,
    horizon_minutes,
    COUNT(*) AS evaluated_predictions,
    AVG(absolute_error) AS mae,
    SQRT(AVG(squared_error)) AS rmse,
    AVG(CASE WHEN congestion_match THEN 1.0 ELSE 0.0 END) AS congestion_accuracy,
    MIN(target_time) AS first_target_time,
    MAX(target_time) AS latest_target_time,
    MAX(evaluated_at) AS latest_evaluated_at
FROM traffic_prediction_backtests
GROUP BY model_name, model_version, horizon_minutes
ORDER BY latest_evaluated_at DESC;

-- =============================================================================
-- Migrations: Ensure columns exist (idempotent, handles partial schema init)
-- =============================================================================
DO $$
BEGIN
    -- traffic_predictions: add id if missing
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'traffic_predictions' AND column_name = 'id'
    ) THEN
        ALTER TABLE traffic_predictions ADD COLUMN id BIGSERIAL PRIMARY KEY;
        RAISE NOTICE 'Added id column to traffic_predictions';
    END IF;

    -- traffic_predictions: add created_at if missing
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'traffic_predictions' AND column_name = 'created_at'
    ) THEN
        ALTER TABLE traffic_predictions ADD COLUMN created_at TIMESTAMPTZ NOT NULL DEFAULT NOW();
        RAISE NOTICE 'Added created_at column to traffic_predictions';
    END IF;

    -- traffic_observations: add id if missing (fallback for legacy tables)
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'traffic_observations' AND column_name = 'id'
    ) THEN
        ALTER TABLE traffic_observations ADD COLUMN id BIGSERIAL PRIMARY KEY;
        RAISE NOTICE 'Added id column to traffic_observations';
    END IF;

    -- traffic_cameras: add id if missing
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'traffic_cameras' AND column_name = 'id'
    ) THEN
        ALTER TABLE traffic_cameras ADD COLUMN id BIGSERIAL PRIMARY KEY;
        RAISE NOTICE 'Added id column to traffic_cameras';
    END IF;

    -- traffic_model_metrics: add id if missing
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'traffic_model_metrics' AND column_name = 'id'
    ) THEN
        ALTER TABLE traffic_model_metrics ADD COLUMN id BIGSERIAL PRIMARY KEY;
        RAISE NOTICE 'Added id column to traffic_model_metrics';
    END IF;

    -- traffic_prediction_backtests: add id if missing
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_name = 'traffic_prediction_backtests' AND column_name = 'id'
    ) THEN
        ALTER TABLE traffic_prediction_backtests ADD COLUMN id BIGSERIAL PRIMARY KEY;
        RAISE NOTICE 'Added id column to traffic_prediction_backtests';
    END IF;
END $$;
