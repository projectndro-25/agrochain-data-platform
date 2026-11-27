-- =============================================================================
-- AgroChain Harvest & Supply Analytics
-- Analytical SQL Views Layer (Neon PostgreSQL Compatible)
-- File: sql/02_analytical_views.sql
-- =============================================================================
-- Engineering Invariants:
--   * Fully idempotent via CREATE OR REPLACE VIEW.
--   * Zero join fan-out: multi-grain facts aggregated in isolated CTEs first.
--   * Aggregate shrinkage always weighted: SUM(shrinkage_kg) / SUM(harvested_kg).
-- =============================================================================

-- -----------------------------------------------------------------------------
-- 1. vw_kpi_monthly
--    Monthly KPI rollup with MoM harvest/margin growth (LAG) and running margin.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_kpi_monthly AS
WITH monthly_base AS (
    SELECT
        d.year,
        d.month,
        d.month_name,
        d.season_type,
        LPAD(d.year::TEXT, 4, '0') || '-' || LPAD(d.month::TEXT, 2, '0') AS year_month,
        COUNT(*)::INT AS batch_count,
        ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
        ROUND(SUM(f.delivered_kg), 2) AS total_delivered_kg,
        ROUND(SUM(f.shrinkage_kg), 2) AS total_shrinkage_kg,
        ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
        ROUND(SUM(f.gross_revenue_idr), 2) AS total_gross_revenue_idr,
        ROUND(SUM(f.logistics_cost_idr), 2) AS total_logistics_cost_idr,
        ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr,
        ROUND(
            (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
            2
        ) AS grade_a_share_pct
    FROM fact_harvest_supply f
    INNER JOIN dim_date d
        ON f.harvest_date_key = d.date_key
    GROUP BY d.year, d.month, d.month_name, d.season_type
),
monthly_windowed AS (
    SELECT
        mb.*,
        LAG(mb.total_harvested_kg) OVER (ORDER BY mb.year, mb.month) AS prev_harvested_kg,
        LAG(mb.total_net_margin_idr) OVER (ORDER BY mb.year, mb.month) AS prev_net_margin_idr,
        ROUND(
            SUM(mb.total_net_margin_idr) OVER (
                ORDER BY mb.year, mb.month
                ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
            ),
            2
        ) AS cumulative_net_margin_idr
    FROM monthly_base mb
)
SELECT
    year,
    month,
    month_name,
    season_type,
    year_month,
    batch_count,
    total_harvested_kg,
    total_delivered_kg,
    total_shrinkage_kg,
    weighted_shrinkage_pct,
    total_gross_revenue_idr,
    total_logistics_cost_idr,
    total_net_margin_idr,
    grade_a_share_pct,
    CASE
        WHEN prev_harvested_kg IS NULL OR prev_harvested_kg = 0 THEN NULL
        ELSE ROUND(((total_harvested_kg - prev_harvested_kg) / prev_harvested_kg) * 100.0, 2)
    END AS mom_harvest_growth_pct,
    CASE
        WHEN prev_net_margin_idr IS NULL OR prev_net_margin_idr = 0 THEN NULL
        ELSE ROUND(((total_net_margin_idr - prev_net_margin_idr) / ABS(prev_net_margin_idr)) * 100.0, 2)
    END AS mom_margin_growth_pct,
    cumulative_net_margin_idr
FROM monthly_windowed
ORDER BY year, month;

-- -----------------------------------------------------------------------------
-- 2. vw_regional_performance
--    Anti-fan-out regional scorecard separating harvest & weather aggregations.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_regional_performance AS
WITH harvest_by_region AS (
    SELECT
        f.region_id,
        COUNT(*)::INT AS batch_count,
        ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
        ROUND(SUM(f.delivered_kg), 2) AS total_delivered_kg,
        ROUND(SUM(f.shrinkage_kg), 2) AS total_shrinkage_kg,
        ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
        ROUND(AVG(f.lead_time_hours), 2) AS avg_lead_time_hours,
        ROUND(
            (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
            2
        ) AS grade_a_share_pct,
        ROUND(SUM(f.gross_revenue_idr), 2) AS total_gross_revenue_idr,
        ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
    FROM fact_harvest_supply f
    GROUP BY f.region_id
),
weather_by_region AS (
    SELECT
        w.region_id,
        ROUND(SUM(w.rainfall_mm), 2) AS total_rainfall_mm,
        ROUND(AVG(w.temp_mean_c), 2) AS avg_temp_c
    FROM fact_daily_weather w
    GROUP BY w.region_id
)
SELECT
    r.region_id,
    r.region_code,
    r.region_name,
    r.province,
    r.elevation_m,
    COALESCE(h.batch_count, 0)::INT AS batch_count,
    COALESCE(h.total_harvested_kg, 0.00) AS total_harvested_kg,
    COALESCE(h.total_delivered_kg, 0.00) AS total_delivered_kg,
    COALESCE(h.weighted_shrinkage_pct, 0.00) AS weighted_shrinkage_pct,
    COALESCE(h.avg_lead_time_hours, 0.00) AS avg_lead_time_hours,
    COALESCE(h.grade_a_share_pct, 0.00) AS grade_a_share_pct,
    COALESCE(h.total_gross_revenue_idr, 0.00) AS total_gross_revenue_idr,
    COALESCE(h.total_net_margin_idr, 0.00) AS total_net_margin_idr,
    COALESCE(w.total_rainfall_mm, 0.00) AS total_rainfall_mm,
    COALESCE(w.avg_temp_c, 0.00) AS avg_temp_c,
    RANK() OVER (ORDER BY COALESCE(h.total_net_margin_idr, 0.00) DESC)::INT AS margin_rank,
    RANK() OVER (ORDER BY COALESCE(h.weighted_shrinkage_pct, 100.00) ASC)::INT AS efficiency_rank
FROM dim_region r
LEFT JOIN harvest_by_region h
    ON r.region_id = h.region_id
LEFT JOIN weather_by_region w
    ON r.region_id = w.region_id
ORDER BY margin_rank, r.region_code;

-- -----------------------------------------------------------------------------
-- 3. vw_commodity_margin
--    Commodity profitability, grade mix, shrinkage variance, and risk status.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_commodity_margin AS
WITH commodity_agg AS (
    SELECT
        c.commodity_id,
        c.commodity_code,
        c.commodity_name,
        c.category,
        c.shelf_life_days,
        c.target_shrinkage_pct,
        COUNT(f.batch_id)::INT AS batch_count,
        ROUND(COALESCE(SUM(f.harvested_kg), 0.00), 2) AS total_harvested_kg,
        ROUND(COALESCE(SUM(f.delivered_kg), 0.00), 2) AS total_delivered_kg,
        ROUND(COALESCE(SUM(f.shrinkage_kg), 0.00), 2) AS total_shrinkage_kg,
        ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
        ROUND(
            (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(f.batch_id), 0)) * 100.0,
            2
        ) AS grade_a_share_pct,
        ROUND(
            (COUNT(*) FILTER (WHERE f.quality_grade = 'B')::NUMERIC / NULLIF(COUNT(f.batch_id), 0)) * 100.0,
            2
        ) AS grade_b_share_pct,
        ROUND(
            (COUNT(*) FILTER (WHERE f.quality_grade = 'C')::NUMERIC / NULLIF(COUNT(f.batch_id), 0)) * 100.0,
            2
        ) AS grade_c_share_pct,
        ROUND(AVG(f.selling_price_idr), 2) AS avg_selling_price_idr,
        ROUND(COALESCE(SUM(f.gross_revenue_idr), 0.00), 2) AS total_gross_revenue_idr,
        ROUND(COALESCE(SUM(f.logistics_cost_idr), 0.00), 2) AS total_logistics_cost_idr,
        ROUND(COALESCE(SUM(f.net_margin_idr), 0.00), 2) AS total_net_margin_idr
    FROM dim_commodity c
    LEFT JOIN fact_harvest_supply f
        ON c.commodity_id = f.commodity_id
    GROUP BY
        c.commodity_id,
        c.commodity_code,
        c.commodity_name,
        c.category,
        c.shelf_life_days,
        c.target_shrinkage_pct
)
SELECT
    commodity_id,
    commodity_code,
    commodity_name,
    category,
    shelf_life_days,
    target_shrinkage_pct,
    batch_count,
    total_harvested_kg,
    total_delivered_kg,
    total_shrinkage_kg,
    COALESCE(weighted_shrinkage_pct, 0.00) AS weighted_shrinkage_pct,
    ROUND(COALESCE(weighted_shrinkage_pct, 0.00) - target_shrinkage_pct, 2) AS shrinkage_variance_pct,
    CASE
        WHEN COALESCE(weighted_shrinkage_pct, 0.00) > target_shrinkage_pct THEN 'AT_RISK'
        ELSE 'ON_TARGET'
    END AS risk_status,
    COALESCE(grade_a_share_pct, 0.00) AS grade_a_share_pct,
    COALESCE(grade_b_share_pct, 0.00) AS grade_b_share_pct,
    COALESCE(grade_c_share_pct, 0.00) AS grade_c_share_pct,
    COALESCE(avg_selling_price_idr, 0.00) AS avg_selling_price_idr,
    total_gross_revenue_idr,
    total_logistics_cost_idr,
    total_net_margin_idr,
    ROUND(total_net_margin_idr / NULLIF(total_delivered_kg, 0), 2) AS net_margin_per_kg_idr,
    RANK() OVER (ORDER BY total_net_margin_idr DESC)::INT AS margin_rank
FROM commodity_agg
ORDER BY margin_rank, commodity_code;

-- -----------------------------------------------------------------------------
-- 4. vw_weather_impact
--    Daily rainfall bucket impact on shrinkage, Grade A quality, and lead time.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_weather_impact AS
WITH harvest_with_weather AS (
    SELECT
        f.batch_id,
        f.harvested_kg,
        f.shrinkage_kg,
        f.quality_grade,
        f.lead_time_hours,
        d.season_type,
        c.category,
        w.rainfall_mm,
        w.temp_mean_c,
        CASE
            WHEN w.rainfall_mm = 0 THEN '1_Kering'
            WHEN w.rainfall_mm > 0 AND w.rainfall_mm <= 10 THEN '2_Ringan'
            WHEN w.rainfall_mm > 10 AND w.rainfall_mm <= 30 THEN '3_Sedang'
            ELSE '4_Lebat'
        END AS rainfall_bucket,
        CASE
            WHEN w.rainfall_mm = 0 THEN 'Kering (0 mm)'
            WHEN w.rainfall_mm > 0 AND w.rainfall_mm <= 10 THEN 'Ringan (0.1-10 mm)'
            WHEN w.rainfall_mm > 10 AND w.rainfall_mm <= 30 THEN 'Sedang (10.1-30 mm)'
            ELSE 'Lebat (>30 mm)'
        END AS rainfall_label
    FROM fact_harvest_supply f
    INNER JOIN fact_daily_weather w
        ON f.harvest_date_key = w.date_key
        AND f.region_id = w.region_id
    INNER JOIN dim_date d
        ON f.harvest_date_key = d.date_key
    INNER JOIN dim_commodity c
        ON f.commodity_id = c.commodity_id
)
SELECT
    rainfall_bucket,
    rainfall_label,
    season_type,
    category,
    COUNT(*)::INT AS batch_count,
    ROUND(AVG(rainfall_mm), 2) AS avg_rainfall_mm,
    ROUND(AVG(temp_mean_c), 2) AS avg_temp_c,
    ROUND((SUM(shrinkage_kg) / NULLIF(SUM(harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
    ROUND(
        (COUNT(*) FILTER (WHERE quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
        2
    ) AS grade_a_share_pct,
    ROUND(AVG(lead_time_hours), 2) AS avg_lead_time_hours
FROM harvest_with_weather
GROUP BY rainfall_bucket, rainfall_label, season_type, category
ORDER BY rainfall_bucket, season_type, category;

-- -----------------------------------------------------------------------------
-- 5. vw_shrinkage_anomalies
--    Supplier x Region x Commodity leakage audit ranked by estimated IDR loss.
-- -----------------------------------------------------------------------------
CREATE OR REPLACE VIEW vw_shrinkage_anomalies AS
WITH supplier_commodity_audit AS (
    SELECT
        s.supplier_code,
        s.supplier_name,
        s.certification_status,
        r.region_code,
        r.region_name,
        c.commodity_code,
        c.commodity_name,
        c.target_shrinkage_pct,
        COUNT(*)::INT AS total_batches,
        COUNT(*) FILTER (WHERE f.shrinkage_rate_pct > c.target_shrinkage_pct)::INT AS breach_batches,
        ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
        ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS actual_shrinkage_pct,
        ROUND(
            SUM(GREATEST(f.shrinkage_kg - (f.harvested_kg * c.target_shrinkage_pct / 100.0), 0)),
            2
        ) AS excess_shrinkage_kg,
        ROUND(
            SUM(
                GREATEST(f.shrinkage_kg - (f.harvested_kg * c.target_shrinkage_pct / 100.0), 0)
                * f.selling_price_idr
            ),
            2
        ) AS estimated_loss_idr
    FROM fact_harvest_supply f
    INNER JOIN dim_supplier s
        ON f.supplier_id = s.supplier_id
    INNER JOIN dim_region r
        ON f.region_id = r.region_id
    INNER JOIN dim_commodity c
        ON f.commodity_id = c.commodity_id
    GROUP BY
        s.supplier_code,
        s.supplier_name,
        s.certification_status,
        r.region_code,
        r.region_name,
        c.commodity_code,
        c.commodity_name,
        c.target_shrinkage_pct
)
SELECT
    supplier_code,
    supplier_name,
    certification_status,
    region_code,
    region_name,
    commodity_code,
    commodity_name,
    target_shrinkage_pct,
    total_batches,
    breach_batches,
    ROUND((breach_batches::NUMERIC / NULLIF(total_batches, 0)) * 100.0, 2) AS breach_rate_pct,
    total_harvested_kg,
    actual_shrinkage_pct,
    ROUND(GREATEST(actual_shrinkage_pct - target_shrinkage_pct, 0.00), 2) AS excess_shrinkage_pct,
    excess_shrinkage_kg,
    estimated_loss_idr,
    DENSE_RANK() OVER (ORDER BY estimated_loss_idr DESC)::INT AS severity_rank
FROM supplier_commodity_audit
WHERE actual_shrinkage_pct > target_shrinkage_pct
   OR breach_batches > 0
ORDER BY severity_rank, supplier_code, commodity_code;
