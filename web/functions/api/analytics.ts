import {
  ALLOWED_CATEGORIES,
  ALLOWED_REGIONS,
  type Env,
  errorResponse,
  getSqlClient,
  jsonResponse,
  parseAllowlistParam,
  toNum,
} from "../_lib/db";

export const onRequestGet: PagesFunction<Env> = async ({ request, env }) => {
  const url = new URL(request.url);
  const region = parseAllowlistParam(
    url.searchParams.get("region"),
    ALLOWED_REGIONS,
    "ALL"
  );
  const category = parseAllowlistParam(
    url.searchParams.get("category"),
    ALLOWED_CATEGORIES,
    "ALL"
  );

  if (!region) {
    return errorResponse("Invalid region filter parameter.", 400);
  }
  if (!category) {
    return errorResponse("Invalid category filter parameter.", 400);
  }

  try {
    const sql = getSqlClient(env);

    const [regionalRows, weatherRows, seasonalRows] = await Promise.all([
      region === "ALL" && category === "ALL"
        ? sql`
            SELECT
              region_id,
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
              INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
              WHERE (${category} = 'ALL' OR c.category = ${category})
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
            LEFT JOIN harvest_by_region h ON r.region_id = h.region_id
            LEFT JOIN weather_by_region w ON r.region_id = w.region_id
            WHERE (${region} = 'ALL' OR r.region_code = ${region})
            ORDER BY margin_rank, r.region_code
          `,
      region === "ALL" && category === "ALL"
        ? sql`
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
            ORDER BY rainfall_bucket, season_type, category
          `
        : sql`
            WITH filtered_weather AS (
              SELECT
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
                ON f.harvest_date_key = w.date_key AND f.region_id = w.region_id
              INNER JOIN dim_date d ON f.harvest_date_key = d.date_key
              INNER JOIN dim_region r ON f.region_id = r.region_id
              INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
              WHERE (${region} = 'ALL' OR r.region_code = ${region})
                AND (${category} = 'ALL' OR c.category = ${category})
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
            FROM filtered_weather
            GROUP BY rainfall_bucket, rainfall_label, season_type, category
            ORDER BY rainfall_bucket, season_type, category
          `,
      sql`
        WITH harvest_season AS (
          SELECT
            d.season_type,
            COUNT(*)::INT AS batch_count,
            ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
            ROUND(SUM(f.delivered_kg), 2) AS total_delivered_kg,
            ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
            ROUND(
              (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
              2
            ) AS grade_a_share_pct,
            ROUND(AVG(f.lead_time_hours), 2) AS avg_lead_time_hours,
            ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
          FROM fact_harvest_supply f
          INNER JOIN dim_date d ON f.harvest_date_key = d.date_key
          INNER JOIN dim_region r ON f.region_id = r.region_id
          INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
          WHERE (${region} = 'ALL' OR r.region_code = ${region})
            AND (${category} = 'ALL' OR c.category = ${category})
          GROUP BY d.season_type
        ),
        weather_season AS (
          SELECT
            d.season_type,
            ROUND(AVG(w.rainfall_mm), 2) AS avg_rainfall_mm
          FROM fact_daily_weather w
          INNER JOIN dim_date d ON w.date_key = d.date_key
          INNER JOIN dim_region r ON w.region_id = r.region_id
          WHERE (${region} = 'ALL' OR r.region_code = ${region})
          GROUP BY d.season_type
        )
        SELECT
          hs.season_type,
          hs.batch_count,
          hs.total_harvested_kg,
          hs.total_delivered_kg,
          hs.weighted_shrinkage_pct,
          hs.grade_a_share_pct,
          hs.avg_lead_time_hours,
          hs.total_net_margin_idr,
          COALESCE(ws.avg_rainfall_mm, 0.00) AS avg_rainfall_mm
        FROM harvest_season hs
        LEFT JOIN weather_season ws ON hs.season_type = ws.season_type
        ORDER BY hs.season_type
      `,
    ]);

    return jsonResponse(
      {
        filters: { region, category },
        regionalPerformance: regionalRows.map((row) => ({
          regionId: toNum(row.region_id),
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
        weatherImpact: weatherRows.map((row) => ({
          rainfallBucket: String(row.rainfall_bucket),
          rainfallLabel: String(row.rainfall_label),
          seasonType: String(row.season_type),
          category: String(row.category),
          batchCount: toNum(row.batch_count),
          avgRainfallMm: toNum(row.avg_rainfall_mm),
          avgTempC: toNum(row.avg_temp_c),
          weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
          gradeASharePct: toNum(row.grade_a_share_pct),
          avgLeadTimeHours: toNum(row.avg_lead_time_hours),
        })),
        seasonalSummary: seasonalRows.map((row) => ({
          seasonType: String(row.season_type),
          batchCount: toNum(row.batch_count),
          totalHarvestedKg: toNum(row.total_harvested_kg),
          totalDeliveredKg: toNum(row.total_delivered_kg),
          weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
          gradeASharePct: toNum(row.grade_a_share_pct),
          avgLeadTimeHours: toNum(row.avg_lead_time_hours),
          totalNetMarginIdr: toNum(row.total_net_margin_idr),
          avgRainfallMm: toNum(row.avg_rainfall_mm),
        })),
      },
      200,
      60
    );
  } catch {
    return errorResponse("Unable to load regional and weather analytics data.", 500);
  }
};
