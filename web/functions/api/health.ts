import {
  type Env,
  errorResponse,
  getSqlClient,
  jsonResponse,
  toNum,
} from "../_lib/db";

const EXPECTED_VIEWS = [
  "vw_kpi_monthly",
  "vw_regional_performance",
  "vw_commodity_margin",
  "vw_weather_impact",
  "vw_shrinkage_anomalies",
];

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const sql = getSqlClient(env);

    const [timeRows, countRows, viewRows] = await Promise.all([
      sql`SELECT NOW() AS server_time`,
      sql`
        SELECT
          (SELECT COUNT(*) FROM fact_harvest_supply) AS fact_harvest_supply,
          (SELECT COUNT(*) FROM fact_daily_weather) AS fact_daily_weather,
          (SELECT COUNT(*) FROM etl_pipeline_runs) AS etl_pipeline_runs,
          (SELECT COUNT(*) FROM etl_quarantine_logs) AS etl_quarantine_logs
      `,
      sql`
        SELECT table_name
        FROM information_schema.views
        WHERE table_schema = 'public'
          AND table_name IN (
            'vw_kpi_monthly',
            'vw_regional_performance',
            'vw_commodity_margin',
            'vw_weather_impact',
            'vw_shrinkage_anomalies'
          )
        ORDER BY table_name
      `,
    ]);

    const counts = countRows[0] ?? {};
    const verifiedViews = viewRows.map((row) => String(row.table_name));
    const serverTimeRaw = timeRows[0]?.server_time;
    const serverTimeUtc =
      serverTimeRaw instanceof Date
        ? serverTimeRaw.toISOString()
        : String(serverTimeRaw ?? new Date().toISOString());

    return jsonResponse(
      {
        status: verifiedViews.length === EXPECTED_VIEWS.length ? "ok" : "degraded",
        database: "connected",
        serverTimeUtc,
        tables: {
          factHarvestSupply: toNum(counts.fact_harvest_supply),
          factDailyWeather: toNum(counts.fact_daily_weather),
          etlPipelineRuns: toNum(counts.etl_pipeline_runs),
          etlQuarantineLogs: toNum(counts.etl_quarantine_logs),
        },
        views: {
          expectedCount: EXPECTED_VIEWS.length,
          verifiedCount: verifiedViews.length,
          names: verifiedViews,
        },
      },
      200,
      30
    );
  } catch {
    return errorResponse("Unable to verify database health status.", 500);
  }
};
