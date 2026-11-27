export interface HealthResponse {
  status: "ok" | "degraded";
  database: "connected";
  serverTimeUtc: string;
  tables: {
    factHarvestSupply: number;
    factDailyWeather: number;
    etlPipelineRuns: number;
    etlQuarantineLogs: number;
  };
  views: {
    expectedCount: number;
    verifiedCount: number;
    names: string[];
  };
}

export interface MonthlyKpiPoint {
  year: number;
  month: number;
  monthName: string;
  seasonType: string;
  yearMonth: string;
  batchCount: number;
  totalHarvestedKg: number;
  totalDeliveredKg: number;
  totalShrinkageKg: number;
  weightedShrinkagePct: number;
  totalGrossRevenueIdr: number;
  totalLogisticsCostIdr: number;
  totalNetMarginIdr: number;
  gradeASharePct: number;
  momHarvestGrowthPct: number | null;
  momMarginGrowthPct: number | null;
  cumulativeNetMarginIdr: number;
}

export interface OverviewResponse {
  filters: {
    region: string;
    season: string;
    availableRegions: Array<{
      regionCode: string;
      regionName: string;
    }>;
    availableSeasons: string[];
  };
  kpis: {
    totalHarvestedKg: number;
    totalDeliveredKg: number;
    weightedShrinkagePct: number;
    totalNetMarginIdr: number;
    gradeASharePct: number;
    batchCount: number;
    latestMomHarvestPct: number | null;
    latestMomMarginPct: number | null;
  };
  monthlyTrend: MonthlyKpiPoint[];
  spotlights: {
    topRegion: {
      regionCode: string;
      regionName: string;
      province: string;
      totalNetMarginIdr: number;
      weightedShrinkagePct: number;
    } | null;
    highestRiskCommodity: {
      commodityCode: string;
      commodityName: string;
      weightedShrinkagePct: number;
      targetShrinkagePct: number;
      shrinkageVariancePct: number;
      riskStatus: string;
    } | null;
    latestRun: {
      runId: string;
      status: string;
      startedAt: string;
      cleanRowsLoaded: number;
      quarantinedRows: number;
      apiRecordsFetched: number;
    } | null;
  };
}

export interface RegionalPerformanceItem {
  regionId: number;
  regionCode: string;
  regionName: string;
  province: string;
  elevationM: number;
  batchCount: number;
  totalHarvestedKg: number;
  totalDeliveredKg: number;
  weightedShrinkagePct: number;
  avgLeadTimeHours: number;
  gradeASharePct: number;
  totalGrossRevenueIdr: number;
  totalNetMarginIdr: number;
  totalRainfallMm: number;
  avgTempC: number;
  marginRank: number;
  efficiencyRank: number;
}

export interface WeatherImpactItem {
  rainfallBucket: string;
  rainfallLabel: string;
  seasonType: string;
  category: string;
  batchCount: number;
  avgRainfallMm: number;
  avgTempC: number;
  weightedShrinkagePct: number;
  gradeASharePct: number;
  avgLeadTimeHours: number;
}

export interface SeasonalSummaryItem {
  seasonType: string;
  batchCount: number;
  totalHarvestedKg: number;
  totalDeliveredKg: number;
  weightedShrinkagePct: number;
  gradeASharePct: number;
  avgLeadTimeHours: number;
  totalNetMarginIdr: number;
  avgRainfallMm: number;
}

export interface AnalyticsResponse {
  filters: {
    region: string;
    category: string;
  };
  regionalPerformance: RegionalPerformanceItem[];
  weatherImpact: WeatherImpactItem[];
  seasonalSummary: SeasonalSummaryItem[];
}

export interface CommodityMarginItem {
  commodityId: number;
  commodityCode: string;
  commodityName: string;
  category: string;
  shelfLifeDays: number;
  targetShrinkagePct: number;
  batchCount: number;
  totalHarvestedKg: number;
  totalDeliveredKg: number;
  totalShrinkageKg: number;
  weightedShrinkagePct: number;
  shrinkageVariancePct: number;
  riskStatus: "AT_RISK" | "ON_TARGET";
  gradeASharePct: number;
  gradeBSharePct: number;
  gradeCSharePct: number;
  avgSellingPriceIdr: number;
  totalGrossRevenueIdr: number;
  totalLogisticsCostIdr: number;
  totalNetMarginIdr: number;
  netMarginPerKgIdr: number;
  marginRank: number;
}

export interface CommoditySparklinePoint {
  yearMonth: string;
  totalHarvestedKg: number;
  weightedShrinkagePct: number;
  totalNetMarginIdr: number;
}

export interface SupplierCommodityItem {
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
}

export interface ShrinkageAnomalyItem {
  supplierCode: string;
  supplierName: string;
  certificationStatus: string;
  regionCode: string;
  regionName: string;
  commodityCode: string;
  commodityName: string;
  targetShrinkagePct: number;
  totalBatches: number;
  breachBatches: number;
  breachRatePct: number;
  totalHarvestedKg: number;
  actualShrinkagePct: number;
  excessShrinkagePct: number;
  excessShrinkageKg: number;
  estimatedLossIdr: number;
  severityRank: number;
}

export interface CommoditiesResponse {
  commodities: CommodityMarginItem[];
  sparklinesByCommodity: Record<string, CommoditySparklinePoint[]>;
  supplierBreakdownByCommodity: Record<string, SupplierCommodityItem[]>;
  shrinkageAnomalies: ShrinkageAnomalyItem[];
}

export interface PipelineRunItem {
  runId: string;
  startedAt: string;
  finishedAt: string | null;
  status: string;
  rawRowsExtracted: number;
  cleanRowsLoaded: number;
  quarantinedRows: number;
  duplicateRowsRemoved: number;
  apiRecordsFetched: number;
  durationSeconds: number | null;
  triggerSource: string;
  notes: string | null;
}

export interface QuarantineBreakdownItem {
  errorReason: string;
  rejectedCount: number;
  shareOfQuarantinePct: number;
}

export interface QuarantineSampleItem {
  quarantineId: number;
  sourceFile: string;
  rawBatchId: string | null;
  errorReason: string;
  rawPayloadJson: Record<string, unknown>;
  quarantinedAt: string;
}

export interface SqlCatalogItem {
  id: string;
  title: string;
  businessQuestion: string;
  sqlTechniques: string[];
  viewSource: string;
  query: string;
}

export interface PipelineResponse {
  latestRun: PipelineRunItem | null;
  runHistory: PipelineRunItem[];
  latestQuarantineBreakdown: QuarantineBreakdownItem[];
  latestQuarantineSamples: QuarantineSampleItem[];
  dataLineageSummary: {
    rawRowsExtracted: number;
    duplicateRowsRemoved: number;
    quarantinedRows: number;
    cleanRowsLoaded: number;
    weatherRecordsLoaded: number;
    dataQualityPassRatePct: number;
    dimensionCounts: {
      dates: number;
      regions: number;
      commodities: number;
      suppliers: number;
    };
  };
  sqlCatalog: SqlCatalogItem[];
}

export interface ExportDataResponse {
  generatedAt: string;
  appliedFilters: {
    region: string;
    commodity: string;
  };
  monthlySummary: Array<{
    yearMonth: string;
    monthName: string;
    seasonType: string;
    batchCount: number;
    totalHarvestedKg: number;
    totalDeliveredKg: number;
    totalShrinkageKg: number;
    weightedShrinkagePct: number;
    gradeASharePct: number;
    totalGrossRevenueIdr: number;
    totalLogisticsCostIdr: number;
    totalNetMarginIdr: number;
    momHarvestGrowthPct: number | null;
    momMarginGrowthPct: number | null;
    cumulativeNetMarginIdr: number;
  }>;
  regionalSummary: Array<{
    regionCode: string;
    regionName: string;
    province: string;
    elevationM: number;
    batchCount: number;
    totalHarvestedKg: number;
    totalDeliveredKg: number;
    weightedShrinkagePct: number;
    avgLeadTimeHours: number;
    gradeASharePct: number;
    totalGrossRevenueIdr: number;
    totalNetMarginIdr: number;
    totalRainfallMm: number;
    avgTempC: number;
    marginRank: number;
    efficiencyRank: number;
  }>;
  commoditySummary: Array<{
    commodityCode: string;
    commodityName: string;
    category: string;
    shelfLifeDays: number;
    targetShrinkagePct: number;
    batchCount: number;
    totalHarvestedKg: number;
    totalDeliveredKg: number;
    totalShrinkageKg: number;
    weightedShrinkagePct: number;
    shrinkageVariancePct: number;
    riskStatus: string;
    gradeASharePct: number;
    avgSellingPriceIdr: number;
    totalGrossRevenueIdr: number;
    totalLogisticsCostIdr: number;
    totalNetMarginIdr: number;
    netMarginPerKgIdr: number;
    marginRank: number;
  }>;
  shrinkageAnomalies: ShrinkageAnomalyItem[];
}
