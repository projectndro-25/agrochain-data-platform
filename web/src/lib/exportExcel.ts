import type { ColInfo, WorkSheet } from "xlsx";
import { fetchExportData } from "./apiClient";

export interface ExportWorkbookResult {
  filename: string;
  sheetCount: number;
  totalRows: number;
}

function buildAutoWidths(rows: Array<Record<string, unknown>>): ColInfo[] {
  if (rows.length === 0) {
    return [];
  }
  const headers = Object.keys(rows[0]);
  return headers.map((header) => {
    let maxLen = header.length;
    for (const row of rows) {
      const value = row[header];
      const text = value === null || value === undefined ? "" : String(value);
      if (text.length > maxLen) {
        maxLen = text.length;
      }
    }
    return { wch: Math.min(Math.max(maxLen + 3, 12), 38) };
  });
}

function formatFileDateStamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, "0");
  const dd = String(date.getDate()).padStart(2, "0");
  return `${yyyy}${mm}${dd}`;
}

export async function exportAnalyticsWorkbook(filters?: {
  region?: string;
  commodity?: string;
}): Promise<ExportWorkbookResult> {
  const [payload, XLSX] = await Promise.all([
    fetchExportData(filters),
    import("xlsx"),
  ]);

  const createStyledSheet = (rows: Array<Record<string, unknown>>): WorkSheet => {
    const sheet = XLSX.utils.json_to_sheet(rows);
    sheet["!cols"] = buildAutoWidths(rows);
    return sheet;
  };

  const monthlySheetRows = payload.monthlySummary.map((r) => ({
    "Year-Month": r.yearMonth,
    Month: r.monthName,
    Season: r.seasonType,
    Batches: r.batchCount,
    "Harvested (kg)": r.totalHarvestedKg,
    "Delivered (kg)": r.totalDeliveredKg,
    "Shrinkage (kg)": r.totalShrinkageKg,
    "Weighted Shrinkage (%)": r.weightedShrinkagePct,
    "Grade A Share (%)": r.gradeASharePct,
    "Gross Revenue (IDR)": r.totalGrossRevenueIdr,
    "Logistics Cost (IDR)": r.totalLogisticsCostIdr,
    "Net Margin (IDR)": r.totalNetMarginIdr,
    "MoM Harvest (%)": r.momHarvestGrowthPct ?? "",
    "MoM Margin (%)": r.momMarginGrowthPct ?? "",
    "Cumulative Margin (IDR)": r.cumulativeNetMarginIdr,
  }));

  const regionalSheetRows = payload.regionalSummary.map((r) => ({
    "Margin Rank": r.marginRank,
    "Efficiency Rank": r.efficiencyRank,
    "Region Code": r.regionCode,
    Region: r.regionName,
    Province: r.province,
    "Elevation (m)": r.elevationM,
    Batches: r.batchCount,
    "Harvested (kg)": r.totalHarvestedKg,
    "Delivered (kg)": r.totalDeliveredKg,
    "Weighted Shrinkage (%)": r.weightedShrinkagePct,
    "Avg Lead Time (h)": r.avgLeadTimeHours,
    "Grade A Share (%)": r.gradeASharePct,
    "Gross Revenue (IDR)": r.totalGrossRevenueIdr,
    "Net Margin (IDR)": r.totalNetMarginIdr,
    "12M Rainfall (mm)": r.totalRainfallMm,
    "Avg Temp (C)": r.avgTempC,
  }));

  const commoditySheetRows = payload.commoditySummary.map((r) => ({
    "Margin Rank": r.marginRank,
    "Commodity Code": r.commodityCode,
    Commodity: r.commodityName,
    Category: r.category,
    "Shelf Life (Days)": r.shelfLifeDays,
    Batches: r.batchCount,
    "Target Shrinkage (%)": r.targetShrinkagePct,
    "Actual Shrinkage (%)": r.weightedShrinkagePct,
    "Variance (%)": r.shrinkageVariancePct,
    "Risk Status": r.riskStatus,
    "Grade A Share (%)": r.gradeASharePct,
    "Avg Price (IDR/kg)": r.avgSellingPriceIdr,
    "Harvested (kg)": r.totalHarvestedKg,
    "Delivered (kg)": r.totalDeliveredKg,
    "Net Margin (IDR)": r.totalNetMarginIdr,
    "Margin per kg (IDR)": r.netMarginPerKgIdr,
  }));

  const anomalySheetRows = payload.shrinkageAnomalies.map((r) => ({
    "Severity Rank": r.severityRank,
    "Supplier Code": r.supplierCode,
    "Cooperative Name": r.supplierName,
    Certification: r.certificationStatus,
    "Region Code": r.regionCode,
    Region: r.regionName,
    "Commodity Code": r.commodityCode,
    Commodity: r.commodityName,
    "Total Batches": r.totalBatches,
    "Breach Batches": r.breachBatches,
    "Breach Rate (%)": r.breachRatePct,
    "Target Shrinkage (%)": r.targetShrinkagePct,
    "Actual Shrinkage (%)": r.actualShrinkagePct,
    "Excess Shrinkage (%)": r.excessShrinkagePct,
    "Excess Shrinkage (kg)": r.excessShrinkageKg,
    "Estimated Loss (IDR)": r.estimatedLossIdr,
  }));

  const workbook = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(
    workbook,
    createStyledSheet(monthlySheetRows),
    "Monthly_KPI"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    createStyledSheet(regionalSheetRows),
    "Regional_Performance"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    createStyledSheet(commoditySheetRows),
    "Commodity_Margin"
  );
  XLSX.utils.book_append_sheet(
    workbook,
    createStyledSheet(anomalySheetRows),
    "Shrinkage_Anomalies"
  );

  const filename = `AgroChain_Analytics_${formatFileDateStamp(new Date())}.xlsx`;
  XLSX.writeFile(workbook, filename);

  return {
    filename,
    sheetCount: 4,
    totalRows:
      monthlySheetRows.length +
      regionalSheetRows.length +
      commoditySheetRows.length +
      anomalySheetRows.length,
  };
}
