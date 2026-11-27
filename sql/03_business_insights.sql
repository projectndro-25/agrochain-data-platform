-- =============================================================================
-- AgroChain Harvest & Supply Analytics
-- Curated Executive Business Insights SQL Queries
-- File: sql/03_business_insights.sql
-- =============================================================================
-- Ready-to-run PostgreSQL queries powering executive diagnostics and the
-- Inspect SQL reference catalog.
-- =============================================================================

-- -----------------------------------------------------------------------------
-- Q1: Tren Pertumbuhan Bulanan & Kontribusi Musiman (CTE + LAG + Running Total)
-- Pertanyaan Bisnis: Bagaimana tren panen, susut tertimbang, pertumbuhan MoM,
-- dan akumulasi margin bersih selama 12 bulan operasional (Hujan vs Kemarau)?
-- -----------------------------------------------------------------------------
SELECT
    year_month,
    month_name,
    season_type,
    batch_count,
    total_harvested_kg,
    weighted_shrinkage_pct,
    grade_a_share_pct,
    total_net_margin_idr,
    mom_harvest_growth_pct,
    mom_margin_growth_pct,
    cumulative_net_margin_idr
FROM vw_kpi_monthly
ORDER BY year, month;

-- -----------------------------------------------------------------------------
-- Q2: Efisiensi Operasional Wilayah vs Beban Curah Hujan (Anti-Fan-Out + RANK)
-- Pertanyaan Bisnis: Sentra tani mana yang menghasilkan margin bersih tertinggi
-- dan rasio susut paling efisien relatif terhadap beban curah hujan tahunan?
-- -----------------------------------------------------------------------------
SELECT
    margin_rank,
    efficiency_rank,
    region_code,
    region_name,
    province,
    elevation_m,
    batch_count,
    total_harvested_kg,
    weighted_shrinkage_pct,
    grade_a_share_pct,
    avg_lead_time_hours,
    total_rainfall_mm,
    avg_temp_c,
    total_net_margin_idr
FROM vw_regional_performance
ORDER BY margin_rank;

-- -----------------------------------------------------------------------------
-- Q3: Peringkat Margin Bersih vs Risiko Susut Komoditas (CASE WHEN + RANK)
-- Pertanyaan Bisnis: Komoditas strategis mana yang paling menguntungkan dan
-- mana yang melampaui ambang batas susut operasional (AT_RISK)?
-- -----------------------------------------------------------------------------
SELECT
    margin_rank,
    commodity_code,
    commodity_name,
    category,
    shelf_life_days,
    batch_count,
    target_shrinkage_pct,
    weighted_shrinkage_pct,
    shrinkage_variance_pct,
    risk_status,
    grade_a_share_pct,
    net_margin_per_kg_idr,
    total_net_margin_idr
FROM vw_commodity_margin
ORDER BY margin_rank;

-- -----------------------------------------------------------------------------
-- Q4: Dampak Curah Hujan Lebat pada Hortikultura Grade A (CASE WHEN + Weather Join)
-- Pertanyaan Bisnis: Seberapa tajam peningkatan susut dan penurunan proporsi
-- Grade A komoditas Hortikultura saat panen jatuh pada hari hujan lebat (>30 mm)?
-- -----------------------------------------------------------------------------
SELECT
    rainfall_bucket,
    rainfall_label,
    season_type,
    category,
    batch_count,
    avg_rainfall_mm,
    avg_temp_c,
    weighted_shrinkage_pct,
    grade_a_share_pct,
    avg_lead_time_hours
FROM vw_weather_impact
WHERE category = 'Hortikultura'
ORDER BY rainfall_bucket, season_type;

-- -----------------------------------------------------------------------------
-- Q5: Audit Top 10 Mitra Tani dengan Kebocoran Susut Tertinggi (DENSE_RANK)
-- Pertanyaan Bisnis: Kombinasi koperasi/gapoktan dan komoditas mana yang
-- menimbulkan estimasi kerugian Rupiah terbesar akibat susut di atas target?
-- -----------------------------------------------------------------------------
SELECT
    severity_rank,
    supplier_code,
    supplier_name,
    certification_status,
    region_name,
    commodity_name,
    total_batches,
    breach_batches,
    breach_rate_pct,
    target_shrinkage_pct,
    actual_shrinkage_pct,
    excess_shrinkage_kg,
    estimated_loss_idr
FROM vw_shrinkage_anomalies
ORDER BY severity_rank, estimated_loss_idr DESC
LIMIT 10;

-- -----------------------------------------------------------------------------
-- Q6: Audit Kualitas Pipeline ETL & Distribusi Karantina Run Terbaru (CTE)
-- Pertanyaan Bisnis: Bagaimana keandalan proses ekstraksi dan profil anomali
-- fatal yang berhasil dicegat masuk ke Data Warehouse pada run ETL terakhir?
-- -----------------------------------------------------------------------------
WITH latest_run AS (
    SELECT
        run_id,
        status,
        started_at,
        raw_rows_extracted,
        clean_rows_loaded,
        duplicate_rows_removed,
        quarantined_rows,
        api_records_fetched,
        duration_seconds
    FROM etl_pipeline_runs
    ORDER BY started_at DESC
    LIMIT 1
)
SELECT
    lr.run_id,
    lr.status,
    lr.raw_rows_extracted,
    lr.clean_rows_loaded,
    lr.duplicate_rows_removed,
    lr.quarantined_rows,
    q.error_reason,
    COUNT(q.quarantine_id)::INT AS rejected_count,
    ROUND(
        (COUNT(q.quarantine_id)::NUMERIC / NULLIF(lr.quarantined_rows, 0)) * 100.0,
        2
    ) AS share_of_quarantine_pct
FROM latest_run lr
LEFT JOIN etl_quarantine_logs q
    ON lr.run_id = q.run_id
GROUP BY
    lr.run_id,
    lr.status,
    lr.raw_rows_extracted,
    lr.clean_rows_loaded,
    lr.duplicate_rows_removed,
    lr.quarantined_rows,
    q.error_reason
ORDER BY rejected_count DESC, q.error_reason;
