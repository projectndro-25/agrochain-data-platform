import {
  ALLOWED_COMMODITIES,
  ALLOWED_REGIONS,
  type Env,
  errorResponse,
  getSqlClient,
  jsonResponse,
  parseAllowlistParam,
  toNullableNum,
  toNum,
} from "../_lib/db";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const region = parseAllowlistParam(
    url.searchParams.get("region"),
    ALLOWED_REGIONS,
    "ALL"
  );
  const commodity = parseAllowlistParam(
    url.searchParams.get("commodity"),
    ALLOWED_COMMODITIES,
    "ALL"
  );

  if (!region) {
    return errorResponse("Invalid region filter parameter.", 400);
  }
  if (!commodity) {
    return errorResponse("Invalid commodity filter parameter.", 400);
  }

  try {
    const sql = getSqlClient(env);

    const [monthlyRows, regionalRows, commodityRows, anomalyRows] =
      await Promise.all([
        region === "ALL" && commodity === "ALL"
          ? sql`
              SELECT
                year_month,
                month_name,
                season_type,
                batch_count,
                total_harvested_kg,
                total_delivered_kg,
                total_shrinkage_kg,
                weighted_shrinkage_pct,
                grade_a_share_pct,
                total_gross_revenue_idr,
                total_logistics_cost_idr,
                total_net_margin_idr,
                mom_harvest_growth_pct,
                mom_margin_growth_pct,
                cumulative_net_margin_idr
              FROM vw_kpi_monthly
              ORDER BY year, month
            `
          : sql`
              WITH monthly_filtered AS (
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
                  ROUND(
                    (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
                    2
                  ) AS grade_a_share_pct,
                  ROUND(SUM(f.gross_revenue_idr), 2) AS total_gross_revenue_idr,
                  ROUND(SUM(f.logistics_cost_idr), 2) AS total_logistics_cost_idr,
                  ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
                FROM fact_harvest_supply f
                INNER JOIN dim_date d ON f.harvest_date_key = d.date_key
                INNER JOIN dim_region r ON f.region_id = r.region_id
                INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
                WHERE (${region} = 'ALL' OR r.region_code = ${region})
                  AND (${commodity} = 'ALL' OR c.commodity_code = ${commodity})
                GROUP BY d.year, d.month, d.month_name, d.season_type
              ),
              monthly_windowed AS (
                SELECT
                  mf.*,
                  LAG(mf.total_harvested_kg) OVER (ORDER BY mf.year, mf.month) AS prev_h,
                  LAG(mf.total_net_margin_idr) OVER (ORDER BY mf.year, mf.month) AS prev_m,
                  ROUND(
                    SUM(mf.total_net_margin_idr) OVER (
                      ORDER BY mf.year, mf.month
                      ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                    ),
                    2
                  ) AS cumulative_net_margin_idr
                FROM monthly_filtered mf
              )
              SELECT
                year_month,
                month_name,
                season_type,
                batch_count,
                total_harvested_kg,
                total_delivered_kg,
                total_shrinkage_kg,
                weighted_shrinkage_pct,
                grade_a_share_pct,
                total_gross_revenue_idr,
                total_logistics_cost_idr,
                total_net_margin_idr,
                CASE
                  WHEN prev_h IS NULL OR prev_h = 0 THEN NULL
                  ELSE ROUND(((total_harvested_kg - prev_h) / prev_h) * 100.0, 2)
                END AS mom_harvest_growth_pct,
                CASE
                  WHEN prev_m IS NULL OR prev_m = 0 THEN NULL
                  ELSE ROUND(((total_net_margin_idr - prev_m) / ABS(prev_m)) * 100.0, 2)
                END AS mom_margin_growth_pct,
                cumulative_net_margin_idr
              FROM monthly_windowed
              ORDER BY year, month
            `,
        region === "ALL" && commodity === "ALL"
          ? sql`
              SELECT
                region_code,
                region_name,
                province,
                elevation_m,
                batch_count,
                total_harvested_kg,
                total_delivered_kg,
                weighted_shrinkage_pct,
                avg_lead_time_hours,
                grade_a_share_pct,
                total_gross_revenue_idr,
                total_net_margin_idr,
                total_rainfall_mm,
                avg_temp_c,
                margin_rank,
                efficiency_rank
              FROM vw_regional_performance
              ORDER BY margin_rank, region_code
            `
          : sql`
              WITH harvest_by_region AS (
                SELECT
                  f.region_id,
                  COUNT(*)::INT AS batch_count,
                  ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
                  ROUND(SUM(f.delivered_kg), 2) AS total_delivered_kg,
                  ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
                  ROUND(AVG(f.lead_time_hours), 2) AS avg_lead_time_hours,
                  ROUND(
                    (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
                    2
                  ) AS grade_a_share_pct,
                  ROUND(SUM(f.gross_revenue_idr), 2) AS total_gross_revenue_idr,
                  ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
                FROM fact_harvest_supply f
                INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
                WHERE (${commodity} = 'ALL' OR c.commodity_code = ${commodity})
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
              INNER JOIN harvest_by_region h ON r.region_id = h.region_id
              LEFT JOIN weather_by_region w ON r.region_id = w.region_id
              WHERE (${region} = 'ALL' OR r.region_code = ${region})
              ORDER BY margin_rank, r.region_code
            `,
        region === "ALL" && commodity === "ALL"
          ? sql`
              SELECT
                commodity_code,
                commodity_name,
                category,
                shelf_life_days,
                target_shrinkage_pct,
                batch_count,
                total_harvested_kg,
                total_delivered_kg,
                total_shrinkage_kg,
                weighted_shrinkage_pct,
                shrinkage_variance_pct,
                risk_status,
                grade_a_share_pct,
                avg_selling_price_idr,
                total_gross_revenue_idr,
                total_logistics_cost_idr,
                total_net_margin_idr,
                net_margin_per_kg_idr,
                margin_rank
              FROM vw_commodity_margin
              ORDER BY margin_rank, commodity_code
            `
          : sql`
              WITH comm_filtered AS (
                SELECT
                  c.commodity_code,
                  c.commodity_name,
                  c.category,
                  c.shelf_life_days,
                  c.target_shrinkage_pct,
                  COUNT(*)::INT AS batch_count,
                  ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
                  ROUND(SUM(f.delivered_kg), 2) AS total_delivered_kg,
                  ROUND(SUM(f.shrinkage_kg), 2) AS total_shrinkage_kg,
                  ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
                  ROUND(
                    (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
                    2
                  ) AS grade_a_share_pct,
                  ROUND(AVG(f.selling_price_idr), 2) AS avg_selling_price_idr,
                  ROUND(SUM(f.gross_revenue_idr), 2) AS total_gross_revenue_idr,
                  ROUND(SUM(f.logistics_cost_idr), 2) AS total_logistics_cost_idr,
                  ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
                FROM fact_harvest_supply f
                INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
                INNER JOIN dim_region r ON f.region_id = r.region_id
                WHERE (${region} = 'ALL' OR r.region_code = ${region})
                  AND (${commodity} = 'ALL' OR c.commodity_code = ${commodity})
                GROUP BY
                  c.commodity_code,
                  c.commodity_name,
                  c.category,
                  c.shelf_life_days,
                  c.target_shrinkage_pct
              )
              SELECT
                commodity_code,
                commodity_name,
                category,
                shelf_life_days,
                target_shrinkage_pct,
                batch_count,
                total_harvested_kg,
                total_delivered_kg,
                total_shrinkage_kg,
                weighted_shrinkage_pct,
                ROUND(weighted_shrinkage_pct - target_shrinkage_pct, 2) AS shrinkage_variance_pct,
                CASE
                  WHEN weighted_shrinkage_pct > target_shrinkage_pct THEN 'AT_RISK'
                  ELSE 'ON_TARGET'
                END AS risk_status,
                grade_a_share_pct,
                avg_selling_price_idr,
                total_gross_revenue_idr,
                total_logistics_cost_idr,
                total_net_margin_idr,
                ROUND(total_net_margin_idr / NULLIF(total_delivered_kg, 0), 2) AS net_margin_per_kg_idr,
                RANK() OVER (ORDER BY total_net_margin_idr DESC)::INT AS margin_rank
              FROM comm_filtered
              ORDER BY margin_rank, commodity_code
            `,
        sql`
          SELECT
            severity_rank,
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
            breach_rate_pct,
            total_harvested_kg,
            actual_shrinkage_pct,
            excess_shrinkage_pct,
            excess_shrinkage_kg,
            estimated_loss_idr
          FROM vw_shrinkage_anomalies
          WHERE (${region} = 'ALL' OR region_code = ${region})
            AND (${commodity} = 'ALL' OR commodity_code = ${commodity})
          ORDER BY severity_rank, supplier_code, commodity_code
        `,
      ]);

    return jsonResponse(
      {
        generatedAt: new Date().toISOString(),
        appliedFilters: { region, commodity },
        monthlySummary: monthlyRows.map((row) => ({
          yearMonth: String(row.year_month),
          monthName: String(row.month_name),
          seasonType: String(row.season_type),
          batchCount: toNum(row.batch_count),
          totalHarvestedKg: toNum(row.total_harvested_kg),
          totalDeliveredKg: toNum(row.total_delivered_kg),
          totalShrinkageKg: toNum(row.total_shrinkage_kg),
          weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
          gradeASharePct: toNum(row.grade_a_share_pct),
          totalGrossRevenueIdr: toNum(row.total_gross_revenue_idr),
          totalLogisticsCostIdr: toNum(row.total_logistics_cost_idr),
          totalNetMarginIdr: toNum(row.total_net_margin_idr),
          momHarvestGrowthPct: toNullableNum(row.mom_harvest_growth_pct),
          momMarginGrowthPct: toNullableNum(row.mom_margin_growth_pct),
          cumulativeNetMarginIdr: toNum(row.cumulative_net_margin_idr),
        })),
        regionalSummary: regionalRows.map((row) => ({
          regionCode: String(row.region_code),
          regionName: String(row.region_name),
          province: String(row.province),
          elevationM: toNum(row.elevation_m),
          batchCount: toNum(row.batch_count),
          totalHarvestedKg: toNum(row.total_harvested_kg),
          totalDeliveredKg: toNum(row.total_delivered_kg),
          weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
          avgLeadTimeHours: toNum(row.avg_lead_time_hours),
          gradeASharePct: toNum(row.grade_a_share_pct),
          totalGrossRevenueIdr: toNum(row.total_gross_revenue_idr),
          totalNetMarginIdr: toNum(row.total_net_margin_idr),
          totalRainfallMm: toNum(row.total_rainfall_mm),
          avgTempC: toNum(row.avg_temp_c),
          marginRank: toNum(row.margin_rank),
          efficiencyRank: toNum(row.efficiency_rank),
        })),
        commoditySummary: commodityRows.map((row) => ({
          commodityCode: String(row.commodity_code),
          commodityName: String(row.commodity_name),
          category: String(row.category),
          shelfLifeDays: toNum(row.shelf_life_days),
          targetShrinkagePct: toNum(row.target_shrinkage_pct),
          batchCount: toNum(row.batch_count),
          totalHarvestedKg: toNum(row.total_harvested_kg),
          totalDeliveredKg: toNum(row.total_delivered_kg),
          totalShrinkageKg: toNum(row.total_shrinkage_kg),
          weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
          shrinkageVariancePct: toNum(row.shrinkage_variance_pct),
          riskStatus: String(row.risk_status),
          gradeASharePct: toNum(row.grade_a_share_pct),
          avgSellingPriceIdr: toNum(row.avg_selling_price_idr),
          totalGrossRevenueIdr: toNum(row.total_gross_revenue_idr),
          totalLogisticsCostIdr: toNum(row.total_logistics_cost_idr),
          totalNetMarginIdr: toNum(row.total_net_margin_idr),
          netMarginPerKgIdr: toNum(row.net_margin_per_kg_idr),
          marginRank: toNum(row.margin_rank),
        })),
        shrinkageAnomalies: anomalyRows.map((row) => ({
          severityRank: toNum(row.severity_rank),
          supplierCode: String(row.supplier_code),
          supplierName: String(row.supplier_name),
          certificationStatus: String(row.certification_status),
          regionCode: String(row.region_code),
          regionName: String(row.region_name),
          commodityCode: String(row.commodity_code),
          commodityName: String(row.commodity_name),
          targetShrinkagePct: toNum(row.target_shrinkage_pct),
          totalBatches: toNum(row.total_batches),
          breachBatches: toNum(row.breach_batches),
          breachRatePct: toNum(row.breach_rate_pct),
          totalHarvestedKg: toNum(row.total_harvested_kg),
          actualShrinkagePct: toNum(row.actual_shrinkage_pct),
          excessShrinkagePct: toNum(row.excess_shrinkage_pct),
          excessShrinkageKg: toNum(row.excess_shrinkage_kg),
          estimatedLossIdr: toNum(row.estimated_loss_idr),
        })),
      },
      200,
      30
    );
  } catch {
    return errorResponse("Unable to generate export dataset.", 500);
  }
};
