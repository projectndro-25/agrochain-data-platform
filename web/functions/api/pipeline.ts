import {
  type Env,
  errorResponse,
  getSqlClient,
  jsonResponse,
  toNullableNum,
  toNum,
} from "../_lib/db";

interface SqlCatalogEntry {
  id: string;
  title: string;
  businessQuestion: string;
  sqlTechniques: string[];
  viewSource: string;
  query: string;
}

const SQL_CATALOG: SqlCatalogEntry[] = [
  {
    id: "Q1",
    title: "Tren Pertumbuhan Bulanan & Kontribusi Musiman",
    businessQuestion:
      "Bagaimana tren panen, susut tertimbang, pertumbuhan MoM, dan akumulasi margin bersih selama 12 bulan operasional?",
    sqlTechniques: ["CTE", "LAG()", "SUM() OVER", "Weighted Ratio"],
    viewSource: "vw_kpi_monthly",
    query: `SELECT
    year_month, month_name, season_type, batch_count,
    total_harvested_kg, weighted_shrinkage_pct, grade_a_share_pct,
    total_net_margin_idr, mom_harvest_growth_pct,
    mom_margin_growth_pct, cumulative_net_margin_idr
FROM vw_kpi_monthly
ORDER BY year, month;`,
  },
  {
    id: "Q2",
    title: "Efisiensi Operasional Wilayah vs Beban Curah Hujan",
    businessQuestion:
      "Sentra tani mana yang menghasilkan margin bersih tertinggi dan rasio susut paling efisien relatif terhadap curah hujan tahunan?",
    sqlTechniques: ["Anti-Fan-Out CTE", "LEFT JOIN", "RANK()"],
    viewSource: "vw_regional_performance",
    query: `SELECT
    margin_rank, efficiency_rank, region_code, region_name,
    province, elevation_m, batch_count, total_harvested_kg,
    weighted_shrinkage_pct, grade_a_share_pct, avg_lead_time_hours,
    total_rainfall_mm, avg_temp_c, total_net_margin_idr
FROM vw_regional_performance
ORDER BY margin_rank;`,
  },
  {
    id: "Q3",
    title: "Peringkat Margin Bersih vs Risiko Susut Komoditas",
    businessQuestion:
      "Komoditas strategis mana yang paling menguntungkan dan mana yang melampaui ambang batas susut operasional (AT_RISK)?",
    sqlTechniques: ["CTE", "CASE WHEN", "FILTER", "RANK()"],
    viewSource: "vw_commodity_margin",
    query: `SELECT
    margin_rank, commodity_code, commodity_name, category,
    shelf_life_days, batch_count, target_shrinkage_pct,
    weighted_shrinkage_pct, shrinkage_variance_pct, risk_status,
    grade_a_share_pct, net_margin_per_kg_idr, total_net_margin_idr
FROM vw_commodity_margin
ORDER BY margin_rank;`,
  },
  {
    id: "Q4",
    title: "Dampak Curah Hujan Lebat pada Hortikultura Grade A",
    businessQuestion:
      "Seberapa tajam peningkatan susut dan penurunan proporsi Grade A komoditas Hortikultura saat panen jatuh pada hari hujan lebat (>30 mm)?",
    sqlTechniques: ["CASE WHEN", "Composite Fact Join", "Weighted Ratio"],
    viewSource: "vw_weather_impact",
    query: `SELECT
    rainfall_bucket, rainfall_label, season_type, category,
    batch_count, avg_rainfall_mm, avg_temp_c,
    weighted_shrinkage_pct, grade_a_share_pct, avg_lead_time_hours
FROM vw_weather_impact
WHERE category = 'Hortikultura'
ORDER BY rainfall_bucket, season_type;`,
  },
  {
    id: "Q5",
    title: "Audit Top 10 Mitra Tani dengan Kebocoran Susut Tertinggi",
    businessQuestion:
      "Kombinasi koperasi/gapoktan dan komoditas mana yang menimbulkan estimasi kerugian Rupiah terbesar akibat susut di atas target?",
    sqlTechniques: ["CTE", "GREATEST()", "DENSE_RANK()", "FILTER"],
    viewSource: "vw_shrinkage_anomalies",
    query: `SELECT
    severity_rank, supplier_code, supplier_name, certification_status,
    region_name, commodity_name, total_batches, breach_batches,
    breach_rate_pct, target_shrinkage_pct, actual_shrinkage_pct,
    excess_shrinkage_kg, estimated_loss_idr
FROM vw_shrinkage_anomalies
ORDER BY severity_rank, estimated_loss_idr DESC
LIMIT 10;`,
  },
  {
    id: "Q6",
    title: "Audit Kualitas Pipeline ETL & Distribusi Karantina Run Terbaru",
    businessQuestion:
      "Bagaimana keandalan proses ekstraksi dan profil anomali fatal yang berhasil dicegat masuk ke Data Warehouse pada run ETL terakhir?",
    sqlTechniques: ["CTE", "Latest-Run Scoping", "JSONB Audit"],
    viewSource: "etl_pipeline_runs + etl_quarantine_logs",
    query: `WITH latest_run AS (
    SELECT run_id, status, raw_rows_extracted, clean_rows_loaded,
           duplicate_rows_removed, quarantined_rows
    FROM etl_pipeline_runs
    ORDER BY started_at DESC
    LIMIT 1
)
SELECT
    lr.run_id, lr.status, q.error_reason,
    COUNT(q.quarantine_id)::INT AS rejected_count,
    ROUND((COUNT(q.quarantine_id)::NUMERIC / NULLIF(lr.quarantined_rows, 0)) * 100.0, 2) AS share_of_quarantine_pct
FROM latest_run lr
LEFT JOIN etl_quarantine_logs q ON lr.run_id = q.run_id
GROUP BY lr.run_id, lr.status, lr.quarantined_rows, q.error_reason
ORDER BY rejected_count DESC, q.error_reason;`,
  },
];

function serializeTimestamp(value: unknown): string | null {
  if (value === null || value === undefined) {
    return null;
  }
  return value instanceof Date ? value.toISOString() : String(value);
}

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const sql = getSqlClient(env);

    const [runRows, dimCountRows] = await Promise.all([
      sql`
        SELECT
          run_id,
          started_at,
          finished_at,
          status,
          raw_rows_extracted,
          clean_rows_loaded,
          quarantined_rows,
          duplicate_rows_removed,
          api_records_fetched,
          duration_seconds,
          trigger_source,
          notes
        FROM etl_pipeline_runs
        ORDER BY started_at DESC
        LIMIT 12
      `,
      sql`
        SELECT
          (SELECT COUNT(*) FROM dim_date) AS dates,
          (SELECT COUNT(*) FROM dim_region) AS regions,
          (SELECT COUNT(*) FROM dim_commodity) AS commodities,
          (SELECT COUNT(*) FROM dim_supplier) AS suppliers
      `,
    ]);

    const runHistory = runRows.map((row) => ({
      runId: String(row.run_id),
      startedAt: serializeTimestamp(row.started_at) ?? "",
      finishedAt: serializeTimestamp(row.finished_at),
      status: String(row.status),
      rawRowsExtracted: toNum(row.raw_rows_extracted),
      cleanRowsLoaded: toNum(row.clean_rows_loaded),
      quarantinedRows: toNum(row.quarantined_rows),
      duplicateRowsRemoved: toNum(row.duplicate_rows_removed),
      apiRecordsFetched: toNum(row.api_records_fetched),
      durationSeconds: toNullableNum(row.duration_seconds),
      triggerSource: String(row.trigger_source),
      notes: row.notes === null || row.notes === undefined ? null : String(row.notes),
    }));

    const latestRun = runHistory[0] ?? null;

    let latestQuarantineBreakdown: Array<{
      errorReason: string;
      rejectedCount: number;
      shareOfQuarantinePct: number;
    }> = [];
    let latestQuarantineSamples: Array<{
      quarantineId: number;
      sourceFile: string;
      rawBatchId: string | null;
      errorReason: string;
      rawPayloadJson: Record<string, unknown>;
      quarantinedAt: string;
    }> = [];

    if (latestRun) {
      const [breakdownRows, sampleRows] = await Promise.all([
        sql`
          SELECT
            error_reason,
            COUNT(*)::INT AS rejected_count
          FROM etl_quarantine_logs
          WHERE run_id = ${latestRun.runId}
          GROUP BY error_reason
          ORDER BY rejected_count DESC, error_reason
        `,
        sql`
          SELECT
            quarantine_id,
            source_file,
            raw_batch_id,
            error_reason,
            raw_payload_json,
            quarantined_at
          FROM etl_quarantine_logs
          WHERE run_id = ${latestRun.runId}
          ORDER BY quarantine_id ASC
          LIMIT 15
        `,
      ]);

      const totalLatestQuarantined = breakdownRows.reduce(
        (acc, r) => acc + toNum(r.rejected_count),
        0
      );

      latestQuarantineBreakdown = breakdownRows.map((row) => {
        const count = toNum(row.rejected_count);
        const share =
          totalLatestQuarantined > 0
            ? Math.round((count / totalLatestQuarantined) * 10000) / 100
            : 0;
        return {
          errorReason: String(row.error_reason),
          rejectedCount: count,
          shareOfQuarantinePct: share,
        };
      });

      latestQuarantineSamples = sampleRows.map((row) => ({
        quarantineId: toNum(row.quarantine_id),
        sourceFile: String(row.source_file),
        rawBatchId:
          row.raw_batch_id === null || row.raw_batch_id === undefined
            ? null
            : String(row.raw_batch_id),
        errorReason: String(row.error_reason),
        rawPayloadJson:
          typeof row.raw_payload_json === "object" && row.raw_payload_json !== null
            ? (row.raw_payload_json as Record<string, unknown>)
            : {},
        quarantinedAt: serializeTimestamp(row.quarantined_at) ?? "",
      }));
    }

    const dimCounts = dimCountRows[0] ?? {};
    const rawExtracted = latestRun?.rawRowsExtracted ?? 0;
    const cleanLoaded = latestRun?.cleanRowsLoaded ?? 0;
    const passRatePct =
      rawExtracted > 0
        ? Math.round((cleanLoaded / rawExtracted) * 10000) / 100
        : 0;

    return jsonResponse(
      {
        latestRun,
        runHistory,
        latestQuarantineBreakdown,
        latestQuarantineSamples,
        dataLineageSummary: {
          rawRowsExtracted: rawExtracted,
          duplicateRowsRemoved: latestRun?.duplicateRowsRemoved ?? 0,
          quarantinedRows: latestRun?.quarantinedRows ?? 0,
          cleanRowsLoaded: cleanLoaded,
          weatherRecordsLoaded: latestRun?.apiRecordsFetched ?? 0,
          dataQualityPassRatePct: passRatePct,
          dimensionCounts: {
            dates: toNum(dimCounts.dates),
            regions: toNum(dimCounts.regions),
            commodities: toNum(dimCounts.commodities),
            suppliers: toNum(dimCounts.suppliers),
          },
        },
        sqlCatalog: SQL_CATALOG,
      },
      200,
      30
    );
  } catch {
    return errorResponse("Unable to load ETL pipeline governance data.", 500);
  }
};
