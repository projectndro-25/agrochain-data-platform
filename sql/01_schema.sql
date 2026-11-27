-- =============================================================================
-- AgroChain Harvest & Supply Analytics
-- PostgreSQL Star Schema & ETL Governance DDL (Neon PostgreSQL Compatible)
-- File: sql/01_schema.sql
-- =============================================================================
-- Notes:
--   * Fully idempotent (CREATE TABLE IF NOT EXISTS / CREATE INDEX IF NOT EXISTS).
--   * Compatible with Neon PostgreSQL pooled endpoints (-pooler / PgBouncer).
--   * Monetary figures stored in IDR using NUMERIC(12,2) and NUMERIC(16,2).
--   * Mass metrics normalized to kilograms (kg) using NUMERIC(12,2).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. DIMENSION TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS dim_date (
    date_key INT PRIMARY KEY,
    full_date DATE UNIQUE NOT NULL,
    year SMALLINT NOT NULL,
    quarter SMALLINT NOT NULL CHECK (quarter BETWEEN 1 AND 4),
    month SMALLINT NOT NULL CHECK (month BETWEEN 1 AND 12),
    month_name VARCHAR(20) NOT NULL,
    week_of_year SMALLINT NOT NULL CHECK (week_of_year BETWEEN 1 AND 53),
    day_of_week SMALLINT NOT NULL CHECK (day_of_week BETWEEN 1 AND 7),
    season_type VARCHAR(20) NOT NULL CHECK (season_type IN ('Hujan', 'Kemarau'))
);

CREATE TABLE IF NOT EXISTS dim_region (
    region_id SERIAL PRIMARY KEY,
    region_code VARCHAR(16) UNIQUE NOT NULL,
    region_name VARCHAR(80) NOT NULL,
    province VARCHAR(80) NOT NULL,
    latitude NUMERIC(9,6) NOT NULL CHECK (latitude BETWEEN -90 AND 90),
    longitude NUMERIC(9,6) NOT NULL CHECK (longitude BETWEEN -180 AND 180),
    elevation_m INT NOT NULL CHECK (elevation_m >= 0)
);

CREATE TABLE IF NOT EXISTS dim_commodity (
    commodity_id SERIAL PRIMARY KEY,
    commodity_code VARCHAR(16) UNIQUE NOT NULL,
    commodity_name VARCHAR(80) NOT NULL,
    category VARCHAR(40) NOT NULL,
    shelf_life_days INT NOT NULL CHECK (shelf_life_days > 0),
    target_shrinkage_pct NUMERIC(5,2) NOT NULL CHECK (target_shrinkage_pct >= 0 AND target_shrinkage_pct <= 100),
    base_price_idr NUMERIC(12,2) NOT NULL CHECK (base_price_idr > 0)
);

CREATE TABLE IF NOT EXISTS dim_supplier (
    supplier_id SERIAL PRIMARY KEY,
    supplier_code VARCHAR(20) UNIQUE NOT NULL,
    supplier_name VARCHAR(120) NOT NULL,
    region_id INT NOT NULL REFERENCES dim_region(region_id),
    farm_area_ha NUMERIC(8,2) NOT NULL CHECK (farm_area_ha > 0),
    certification_status VARCHAR(40) NOT NULL
);

-- -----------------------------------------------------------------------------
-- 2. FACT TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS fact_harvest_supply (
    batch_id VARCHAR(32) PRIMARY KEY,
    harvest_date_key INT NOT NULL REFERENCES dim_date(date_key),
    region_id INT NOT NULL REFERENCES dim_region(region_id),
    commodity_id INT NOT NULL REFERENCES dim_commodity(commodity_id),
    supplier_id INT NOT NULL REFERENCES dim_supplier(supplier_id),
    quality_grade CHAR(1) NOT NULL CHECK (quality_grade IN ('A', 'B', 'C')),
    harvested_kg NUMERIC(12,2) NOT NULL CHECK (harvested_kg > 0),
    delivered_kg NUMERIC(12,2) NOT NULL CHECK (delivered_kg >= 0 AND delivered_kg <= harvested_kg),
    shrinkage_kg NUMERIC(12,2) NOT NULL CHECK (shrinkage_kg >= 0),
    shrinkage_rate_pct NUMERIC(5,2) NOT NULL CHECK (shrinkage_rate_pct >= 0 AND shrinkage_rate_pct <= 100),
    lead_time_hours NUMERIC(6,2) NOT NULL CHECK (lead_time_hours > 0),
    selling_price_idr NUMERIC(12,2) NOT NULL CHECK (selling_price_idr > 0),
    gross_revenue_idr NUMERIC(16,2) NOT NULL,
    logistics_cost_idr NUMERIC(16,2) NOT NULL CHECK (logistics_cost_idr >= 0),
    net_margin_idr NUMERIC(16,2) NOT NULL,
    loaded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS fact_daily_weather (
    weather_id BIGSERIAL PRIMARY KEY,
    date_key INT NOT NULL REFERENCES dim_date(date_key),
    region_id INT NOT NULL REFERENCES dim_region(region_id),
    rainfall_mm NUMERIC(8,2) NOT NULL CHECK (rainfall_mm >= 0),
    temp_mean_c NUMERIC(5,2) NOT NULL,
    humidity_pct NUMERIC(5,2) CHECK (humidity_pct >= 0 AND humidity_pct <= 100),
    weather_condition VARCHAR(40) NOT NULL,
    fetched_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    UNIQUE (date_key, region_id)
);

-- -----------------------------------------------------------------------------
-- 3. ETL GOVERNANCE & DATA QUALITY AUDIT TABLES
-- -----------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS etl_pipeline_runs (
    run_id VARCHAR(40) PRIMARY KEY,
    started_at TIMESTAMPTZ NOT NULL,
    finished_at TIMESTAMPTZ,
    status VARCHAR(20) NOT NULL CHECK (status IN ('RUNNING', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED')),
    raw_rows_extracted INT NOT NULL DEFAULT 0 CHECK (raw_rows_extracted >= 0),
    clean_rows_loaded INT NOT NULL DEFAULT 0 CHECK (clean_rows_loaded >= 0),
    quarantined_rows INT NOT NULL DEFAULT 0 CHECK (quarantined_rows >= 0),
    duplicate_rows_removed INT NOT NULL DEFAULT 0 CHECK (duplicate_rows_removed >= 0),
    api_records_fetched INT NOT NULL DEFAULT 0 CHECK (api_records_fetched >= 0),
    duration_seconds NUMERIC(8,2) CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
    trigger_source VARCHAR(32) NOT NULL DEFAULT 'manual',
    notes TEXT
);

CREATE TABLE IF NOT EXISTS etl_quarantine_logs (
    quarantine_id BIGSERIAL PRIMARY KEY,
    run_id VARCHAR(40) NOT NULL REFERENCES etl_pipeline_runs(run_id) ON DELETE CASCADE,
    source_file VARCHAR(160) NOT NULL,
    raw_batch_id VARCHAR(64),
    error_reason VARCHAR(160) NOT NULL,
    raw_payload_json JSONB NOT NULL,
    quarantined_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- -----------------------------------------------------------------------------
-- 4. B-TREE PERFORMANCE INDEXES
-- -----------------------------------------------------------------------------

CREATE INDEX IF NOT EXISTS idx_dim_supplier_region
    ON dim_supplier (region_id);

CREATE INDEX IF NOT EXISTS idx_fact_harvest_date
    ON fact_harvest_supply (harvest_date_key);

CREATE INDEX IF NOT EXISTS idx_fact_harvest_region
    ON fact_harvest_supply (region_id);

CREATE INDEX IF NOT EXISTS idx_fact_harvest_commodity
    ON fact_harvest_supply (commodity_id);

CREATE INDEX IF NOT EXISTS idx_fact_harvest_supplier
    ON fact_harvest_supply (supplier_id);

CREATE INDEX IF NOT EXISTS idx_fact_harvest_date_region
    ON fact_harvest_supply (harvest_date_key, region_id);

CREATE INDEX IF NOT EXISTS idx_fact_weather_date_region
    ON fact_daily_weather (date_key, region_id);

CREATE INDEX IF NOT EXISTS idx_fact_weather_region
    ON fact_daily_weather (region_id);

CREATE INDEX IF NOT EXISTS idx_pipeline_runs_started_at
    ON etl_pipeline_runs (started_at DESC);

CREATE INDEX IF NOT EXISTS idx_quarantine_run_id
    ON etl_quarantine_logs (run_id);

CREATE INDEX IF NOT EXISTS idx_quarantine_error_reason
    ON etl_quarantine_logs (error_reason);
