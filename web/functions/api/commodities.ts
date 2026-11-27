import {
  type Env,
  errorResponse,
  getSqlClient,
  jsonResponse,
  toNum,
} from "../_lib/db";

export const onRequestGet: PagesFunction<Env> = async ({ env }) => {
  try {
    const sql = getSqlClient(env);

    const [commodityRows, sparklineRows, supplierRows, anomalyRows] =
      await Promise.all([
        sql`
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
            weighted_shrinkage_pct,
            shrinkage_variance_pct,
            risk_status,
            grade_a_share_pct,
            grade_b_share_pct,
            grade_c_share_pct,
            avg_selling_price_idr,
            total_gross_revenue_idr,
            total_logistics_cost_idr,
            total_net_margin_idr,
            net_margin_per_kg_idr,
            margin_rank
          FROM vw_commodity_margin
          ORDER BY margin_rank, commodity_code
        `,
        sql`
          SELECT
            c.commodity_code,
            d.year,
            d.month,
            LPAD(d.year::TEXT, 4, '0') || '-' || LPAD(d.month::TEXT, 2, '0') AS year_month,
            ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
            ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
            ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
          FROM fact_harvest_supply f
          INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
          INNER JOIN dim_date d ON f.harvest_date_key = d.date_key
          GROUP BY c.commodity_code, d.year, d.month
          ORDER BY c.commodity_code, d.year, d.month
        `,
        sql`
          SELECT
            c.commodity_code,
            s.supplier_code,
            s.supplier_name,
            s.certification_status,
            r.region_code,
            r.region_name,
            COUNT(*)::INT AS batch_count,
            ROUND(SUM(f.harvested_kg), 2) AS total_harvested_kg,
            ROUND((SUM(f.shrinkage_kg) / NULLIF(SUM(f.harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
            ROUND(
              (COUNT(*) FILTER (WHERE f.quality_grade = 'A')::NUMERIC / NULLIF(COUNT(*), 0)) * 100.0,
              2
            ) AS grade_a_share_pct,
            ROUND(SUM(f.net_margin_idr), 2) AS total_net_margin_idr
          FROM fact_harvest_supply f
          INNER JOIN dim_commodity c ON f.commodity_id = c.commodity_id
          INNER JOIN dim_supplier s ON f.supplier_id = s.supplier_id
          INNER JOIN dim_region r ON f.region_id = r.region_id
          GROUP BY
            c.commodity_code,
            s.supplier_code,
            s.supplier_name,
            s.certification_status,
            r.region_code,
            r.region_name
          ORDER BY c.commodity_code, total_net_margin_idr DESC
        `,
        sql`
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
            breach_rate_pct,
            total_harvested_kg,
            actual_shrinkage_pct,
            excess_shrinkage_pct,
            excess_shrinkage_kg,
            estimated_loss_idr,
            severity_rank
          FROM vw_shrinkage_anomalies
          ORDER BY severity_rank, supplier_code, commodity_code
        `,
      ]);

    const sparklinesByCommodity: Record<
      string,
      Array<{
        yearMonth: string;
        totalHarvestedKg: number;
        weightedShrinkagePct: number;
        totalNetMarginIdr: number;
      }>
    > = {};

    for (const row of sparklineRows) {
      const code = String(row.commodity_code);
      if (!sparklinesByCommodity[code]) {
        sparklinesByCommodity[code] = [];
      }
      sparklinesByCommodity[code].push({
        yearMonth: String(row.year_month),
        totalHarvestedKg: toNum(row.total_harvested_kg),
        weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
        totalNetMarginIdr: toNum(row.total_net_margin_idr),
      });
    }

    const supplierBreakdownByCommodity: Record<
      string,
      Array<{
        supplierCode: string;
        supplierName: string;
        certificationStatus: string;
        regionCode: string;
        regionName: string;
        batchCount: number;
        totalHarvestedKg: number;
        weightedShrinkagePct: number;
        gradeASharePct: number;
        totalNetMarginIdr: number;
      }>
    > = {};

    for (const row of supplierRows) {
      const code = String(row.commodity_code);
      if (!supplierBreakdownByCommodity[code]) {
        supplierBreakdownByCommodity[code] = [];
      }
      supplierBreakdownByCommodity[code].push({
        supplierCode: String(row.supplier_code),
        supplierName: String(row.supplier_name),
        certificationStatus: String(row.certification_status),
        regionCode: String(row.region_code),
        regionName: String(row.region_name),
        batchCount: toNum(row.batch_count),
        totalHarvestedKg: toNum(row.total_harvested_kg),
        weightedShrinkagePct: toNum(row.weighted_shrinkage_pct),
        gradeASharePct: toNum(row.grade_a_share_pct),
        totalNetMarginIdr: toNum(row.total_net_margin_idr),
      });
    }

    return jsonResponse(
      {
        commodities: commodityRows.map((row) => ({
          commodityId: toNum(row.commodity_id),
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
          riskStatus:
            String(row.risk_status) === "AT_RISK" ? "AT_RISK" : "ON_TARGET",
          gradeASharePct: toNum(row.grade_a_share_pct),
          gradeBSharePct: toNum(row.grade_b_share_pct),
          gradeCSharePct: toNum(row.grade_c_share_pct),
          avgSellingPriceIdr: toNum(row.avg_selling_price_idr),
          totalGrossRevenueIdr: toNum(row.total_gross_revenue_idr),
          totalLogisticsCostIdr: toNum(row.total_logistics_cost_idr),
          totalNetMarginIdr: toNum(row.total_net_margin_idr),
          netMarginPerKgIdr: toNum(row.net_margin_per_kg_idr),
          marginRank: toNum(row.margin_rank),
        })),
        sparklinesByCommodity,
        supplierBreakdownByCommodity,
        shrinkageAnomalies: anomalyRows.map((row) => ({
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
          severityRank: toNum(row.severity_rank),
        })),
      },
      200,
      60
    );
  } catch {
    return errorResponse("Unable to load commodity analytics data.", 500);
  }
};
