import {
  ALLOWED_REGIONS,
  ALLOWED_SEASONS,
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
  const season = parseAllowlistParam(
    url.searchParams.get("season"),
    ALLOWED_SEASONS,
    "ALL"
  );

  if (!region) {
    return errorResponse("Invalid region filter parameter.", 400);
  }
  if (!season) {
    return errorResponse("Invalid season filter parameter.", 400);
  }

  try {
    const sql = getSqlClient(env);

    const [
      monthlyRows,
      kpiRows,
      regionListRows,
      topRegionRows,
      riskCommodityRows,
      latestRunRows,
    ] = await Promise.all([
      region === "ALL" && season === "ALL"
        ? sql`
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
              mom_harvest_growth_pct,
              mom_margin_growth_pct,
              cumulative_net_margin_idr
            FROM vw_kpi_monthly
            ORDER BY year, month
          `
        : sql`
            WITH filtered_monthly AS (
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
              INNER JOIN dim_date d ON f.harvest_date_key = d.date_key
              INNER JOIN dim_region r ON f.region_id = r.region_id
              WHERE (${region} = 'ALL' OR r.region_code = ${region})
                AND (${season} = 'ALL' OR d.season_type = ${season})
              GROUP BY d.year, d.month, d.month_name, d.season_type
            ),
            windowed AS (
              SELECT
                fm.*,
                LAG(fm.total_harvested_kg) OVER (ORDER BY fm.year, fm.month) AS prev_harvest,
                LAG(fm.total_net_margin_idr) OVER (ORDER BY fm.year, fm.month) AS prev_margin,
                ROUND(
                  SUM(fm.total_net_margin_idr) OVER (
                    ORDER BY fm.year, fm.month
                    ROWS BETWEEN UNBOUNDED PRECEDING AND CURRENT ROW
                  ),
                  2
                ) AS cumulative_net_margin_idr
              FROM filtered_monthly fm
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
                WHEN prev_harvest IS NULL OR prev_harvest = 0 THEN NULL
                ELSE ROUND(((total_harvested_kg - prev_harvest) / prev_harvest) * 100.0, 2)
              END AS mom_harvest_growth_pct,
              CASE
                WHEN prev_margin IS NULL OR prev_margin = 0 THEN NULL
                ELSE ROUND(((total_net_margin_idr - prev_margin) / ABS(prev_margin)) * 100.0, 2)
              END AS mom_margin_growth_pct,
              cumulative_net_margin_idr
            FROM windowed
            ORDER BY year, month
          `,
      sql`
        SELECT
          COUNT(*)::INT AS batch_count,
          ROUND(COALESCE(SUM(f.harvested_kg), 0), 2) AS total_harvested_kg,
          ROUND(COALESCE(SUM(f.delivered_kg), 0), 2) AS total_delivered_kg,
          ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
          ROUND(COALESCE(SUM(f.net_margin_idr), 0), 2) AS total_net_margin_idr,
          ROUND(
            (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
            2
          ) AS grade_a_share_pct
        FROM fact_harvest_supply f
        INNER JOIN dim_date d ON f.harvest_date_key = d.date_key
        INNER JOIN dim_region r ON f.region_id = r.region_id
        WHERE (${region} = 'ALL' OR r.region_code = ${region})
          AND (${season} = 'ALL' OR d.season_type = ${season})
      `,
      sql`
        SELECT region_code, region_name
        FROM dim_region
        ORDER BY region_name
      `,
      sql`
        SELECT region_code, region_name, province, total_net_margin_idr, weighted_shrinkage_pct
        FROM vw_regional_performance
        WHERE (${region} = 'ALL' OR region_code = ${region})
        ORDER BY margin_rank
        LIMIT 1
      `,
      sql`
        SELECT
          commodity_code,
          commodity_name,
          weighted_shrinkage_pct,
          target_shrinkage_pct,
          shrinkage_variance_pct,
          risk_status
        FROM vw_commodity_margin
        ORDER BY shrinkage_variance_pct DESC
        LIMIT 1
      `,
      sql`
        SELECT
          run_id,
          status,
          started_at,
          clean_rows_loaded,
          quarantined_rows,
          api_records_fetched
        FROM etl_pipeline_runs
        ORDER BY started_at DESC
        LIMIT 1
      `,
    ]);

    const monthlyTrend = monthlyRows.map((row) => ({
      year: toNum(row.year),
      month: toNum(row.month),
      monthName: String(row.month_name),
      seasonType: String(row.season_type),
      yearMonth: String(row.year_month),
      batchCount: toNum(row.batch_count),
      totalHarvestedKg: toNum(row.total_harvested_kg),
      totalDeliveredKg: toNum(row.total_delivered_kg),
      totalShrinkageKg: toNum(row.total_shrinkage_kg),
      weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
      totalGrossRevenueIdr: toNum(row.total_gross_revenue_idr),
      totalLogisticsCostIdr: toNum(row.total_logistics_cost_idr),
      totalNetMarginIdr: toNum(row.total_net_margin_idr),
      gradeASharePct: toNum(row.grade_a_share_pct),
      momHarvestGrowthPct: toNullableNum(row.mom_harvest_growth_pct),
      momMarginGrowthPct: toNullableNum(row.mom_margin_growth_pct),
      cumulativeNetMarginIdr: toNum(row.cumulative_net_margin_idr),
    }));

    const latestMonth = monthlyTrend[monthlyTrend.length - 1];
    const kpi = kpiRows[0] ?? {};
    const topRegion = topRegionRows[0] ?? null;
    const highestRiskCommodity = riskCommodityRows[0] ?? null;
    const latestRun = latestRunRows[0] ?? null;

    return jsonResponse(
      {
        filters: {
          region,
          season,
          availableRegions: regionListRows.map((r) => ({
            regionCode: String(r.region_code),
            regionName: String(r.region_name),
          })),
          availableSeasons: ["ALL", "Hujan", "Kemarau"],
        },
        kpis: {
          totalHarvestedKg: toNum(kpi.total_harvested_kg),
          totalDeliveredKg: toNum(kpi.total_delivered_kg),
          weightedShrinkagePct: toNum(kpi.weighted_shrinkage_pct),
          totalNetMarginIdr: toNum(kpi.total_net_margin_idr),
          gradeASharePct: toNum(kpi.grade_a_share_pct),
          batchCount: toNum(kpi.batch_count),
          latestMomHarvestPct: latestMonth ? latestMonth.momHarvestGrowthPct : null,
          latestMomMarginPct: latestMonth ? latestMonth.momMarginGrowthPct : null,
        },
        monthlyTrend,
        spotlights: {
          topRegion: topRegion
            ? {
                regionCode: String(topRegion.region_code),
                regionName: String(topRegion.region_name),
                province: String(topRegion.province),
                totalNetMarginIdr: toNum(topRegion.total_net_margin_idr),
                weightedShrinkagePct: toNum(topRegion.weighted_shrinkage_pct),
              }
            : null,
          highestRiskCommodity: highestRiskCommodity
            ? {
                commodityCode: String(highestRiskCommodity.commodity_code),
                commodityName: String(highestRiskCommodity.commodity_name),
                weightedShrinkagePct: toNum(highestRiskCommodity.weighted_shrinkage_pct),
                targetShrinkagePct: toNum(highestRiskCommodity.target_shrinkage_pct),
                shrinkageVariancePct: toNum(highestRiskCommodity.shrinkage_variance_pct),
                riskStatus: String(highestRiskCommodity.risk_status),
              }
            : null,
          latestRun: latestRun
            ? {
                runId: String(latestRun.run_id),
                status: String(latestRun.status),
                startedAt:
                  latestRun.started_at instanceof Date
                    ? latestRun.started_at.toISOString()
                    : String(latestRun.started_at),
                cleanRowsLoaded: toNum(latestRun.clean_rows_loaded),
                quarantinedRows: toNum(latestRun.quarantined_rows),
                apiRecordsFetched: toNum(latestRun.api_records_fetched),
              }
            : null,
        },
      },
      200,
      60
    );
  } catch {
    return errorResponse("Unable to load overview analytics data.", 500);
  }
};
