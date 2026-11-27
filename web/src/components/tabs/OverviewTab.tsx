import { useState } from "react";
import {
  Area,
  AreaChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  ChevronRight,
  Database,
  Layers,
  Sprout,
} from "lucide-react";
import { clsx } from "clsx";
import type { OverviewResponse, RegionalPerformanceItem } from "../../types/api";
import {
  formatCompactIDR,
  formatDateTimeWIB,
  formatPercent,
  formatWeightKg,
} from "../../lib/formatters";
import {
  GlassChartTooltip,
  GlassEmptyState,
  KpiGlassCard,
  StatusPill,
} from "../ui/GlassPrimitives";
import type { DashboardTabId } from "../layout/SpatialShell";

type TrajectoryMetric = "margin" | "harvest";

const EN_MONTH_SHORT = [
  "",
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];

const SEASON_DISPLAY: Record<string, string> = {
  Hujan: "Rainy",
  Kemarau: "Dry",
};

const WATCH_TINTS = [
  {
    border: "border-[#34D399]/22 hover:border-[#34D399]/40",
    glow: "from-[#34D399]/10 to-transparent",
    tone: "emerald" as const,
  },
  {
    border: "border-[#E5A952]/22 hover:border-[#E5A952]/40",
    glow: "from-[#E5A952]/10 to-transparent",
    tone: "amber" as const,
  },
  {
    border: "border-[#7FA6B8]/22 hover:border-[#7FA6B8]/40",
    glow: "from-[#7FA6B8]/10 to-transparent",
    tone: "steel" as const,
  },
];

function formatMonthTag(month: number, year: number): string {
  const abbr = EN_MONTH_SHORT[month] ?? String(month);
  return `${abbr} ${String(year).slice(-2)}`;
}

function formatRiskLabel(status: string): string {
  return status === "AT_RISK" ? "At Risk" : "On Target";
}

function formatSyncLabel(status: string): string {
  if (status === "SUCCESS") {
    return "Synced";
  }
  if (status === "FAILED") {
    return "Failed";
  }
  if (status === "PARTIAL_SUCCESS") {
    return "Partial";
  }
  return status;
}

export function OverviewTab({
  data,
  regionalWatch,
  onNavigateTab,
  onSelectRegionForAnalytics,
  onResetFilters,
}: {
  data: OverviewResponse;
  regionalWatch: RegionalPerformanceItem[];
  onNavigateTab: (tab: DashboardTabId) => void;
  onSelectRegionForAnalytics: (regionCode: string) => void;
  onResetFilters: () => void;
}) {
  const [metricMode, setMetricMode] = useState<TrajectoryMetric>("margin");

  if (data.monthlyTrend.length === 0 || data.kpis.batchCount === 0) {
    return <GlassEmptyState title="No Harvest Records Found" onReset={onResetFilters} />;
  }

  const { kpis, spotlights } = data;

  const chartData = data.monthlyTrend.map((pt) => ({
    label: formatMonthTag(pt.month, pt.year),
    yearMonth: pt.yearMonth,
    seasonType: pt.seasonType,
    marginB: Number((pt.totalNetMarginIdr / 1_000_000_000).toFixed(2)),
    harvestTon: Number((pt.totalHarvestedKg / 1_000).toFixed(1)),
    rawMarginIdr: pt.totalNetMarginIdr,
    rawHarvestKg: pt.totalHarvestedKg,
    shrinkagePct: pt.weightedShrinkagePct,
  }));

  const firstMonth = data.monthlyTrend[0];
  const lastMonth = data.monthlyTrend[data.monthlyTrend.length - 1];
  const periodRangeLabel =
    firstMonth && lastMonth
      ? `${formatMonthTag(firstMonth.month, firstMonth.year)} – ${formatMonthTag(lastMonth.month, lastMonth.year)}`
      : "Nov 25 – Oct 26";

  const isMarginMode = metricMode === "margin";
  const strokeColor = isMarginMode ? "#34D399" : "#E5A952";

  const momHarvestPositive = (kpis.latestMomHarvestPct ?? 0) >= 0;
  const momMarginPositive = (kpis.latestMomMarginPct ?? 0) >= 0;
  const topWatchRegions = regionalWatch.slice(0, 3);

  return (
    <div className="space-y-5">
      {/* Row 1: 4 Executive KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiGlassCard
          label="Total Harvest"
          value={formatWeightKg(kpis.totalHarvestedKg)}
          subValue={`${kpis.batchCount.toLocaleString("en-US")} batches`}
          tone="emerald"
          icon={<Sprout className="h-3.5 w-3.5" />}
          pill={
            kpis.latestMomHarvestPct !== null ? (
              <StatusPill tone={momHarvestPositive ? "emerald" : "amber"}>
                {momHarvestPositive ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : (
                  <ArrowDownRight className="h-3 w-3" />
                )}
                MoM {formatPercent(kpis.latestMomHarvestPct, true)}
              </StatusPill>
            ) : undefined
          }
        />

        <KpiGlassCard
          label="Weighted Shrinkage"
          value={formatPercent(kpis.weightedShrinkagePct)}
          subValue={`Delivered ${formatWeightKg(kpis.totalDeliveredKg)}`}
          tone={kpis.weightedShrinkagePct <= 4.5 ? "emerald" : "crimson"}
          icon={<Activity className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Net Margin"
          value={formatCompactIDR(kpis.totalNetMarginIdr)}
          subValue={periodRangeLabel}
          tone="amber"
          icon={<Layers className="h-3.5 w-3.5" />}
          pill={
            kpis.latestMomMarginPct !== null ? (
              <StatusPill tone={momMarginPositive ? "emerald" : "amber"}>
                {momMarginPositive ? (
                  <ArrowUpRight className="h-3 w-3" />
                ) : (
                  <ArrowDownRight className="h-3 w-3" />
                )}
                MoM {formatPercent(kpis.latestMomMarginPct, true)}
              </StatusPill>
            ) : undefined
          }
        />

        <KpiGlassCard
          label="Grade A Share"
          value={formatPercent(kpis.gradeASharePct)}
          subValue="Target >= 50%"
          tone="steel"
          icon={<Database className="h-3.5 w-3.5" />}
        />
      </div>

      {/* Row 2: Featured Spotlight Chart (8 col) + Operational Pulse Stack (4 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-8 glass-card relative overflow-hidden rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -top-20 -right-20 h-56 w-56 rounded-full opacity-25 blur-3xl"
            style={{
              background: isMarginMode
                ? "radial-gradient(circle, rgba(52,211,153,0.45) 0%, transparent 70%)"
                : "radial-gradient(circle, rgba(229,169,82,0.45) 0%, transparent 70%)",
            }}
          />

          <div className="relative z-10 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                12-Month Trajectory
              </h2>
              <StatusPill tone={isMarginMode ? "emerald" : "amber"}>
                {data.filters.region === "ALL" ? "6 Regions" : data.filters.region}
                {data.filters.season !== "ALL"
                  ? ` · ${SEASON_DISPLAY[data.filters.season] ?? data.filters.season}`
                  : ""}
              </StatusPill>
            </div>

            <div className="inline-flex items-center rounded-full border border-[var(--border-specular)] bg-black/30 p-0.5">
              <button
                type="button"
                onClick={() => setMetricMode("margin")}
                className={clsx(
                  "rounded-full px-3 py-1 text-xs font-medium transition-colors duration-200 cursor-pointer spatial-focus",
                  isMarginMode
                    ? "bg-[#34D399]/18 text-[#34D399] border border-[#34D399]/35"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                Net Margin
              </button>
              <button
                type="button"
                onClick={() => setMetricMode("harvest")}
                className={clsx(
                  "rounded-full px-3 py-1 text-xs font-medium transition-colors duration-200 cursor-pointer spatial-focus",
                  !isMarginMode
                    ? "bg-[#E5A952]/18 text-[#E5A952] border border-[#E5A952]/35"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                Harvest Volume
              </button>
            </div>
          </div>

          <div className="relative z-10 h-[268px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <AreaChart
                data={chartData}
                margin={{ top: 10, right: 12, left: 0, bottom: 0 }}
              >
                <defs>
                  <linearGradient id="overviewTrajectoryFill" x1="0" y1="0" x2="0" y2="1">
                    <stop offset="0%" stopColor={strokeColor} stopOpacity={0.34} />
                    <stop offset="95%" stopColor={strokeColor} stopOpacity={0.01} />
                  </linearGradient>
                </defs>
                <CartesianGrid
                  vertical={false}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="label"
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  dy={8}
                />
                <YAxis
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={56}
                  tickFormatter={(v: number) =>
                    isMarginMode ? `${v}M` : `${v}t`
                  }
                />
                <Tooltip
                  content={
                    <GlassChartTooltip
                      valueFormatter={(val, key) => {
                        if (key === "marginB") {
                          return `Rp ${val.toFixed(2)} M`;
                        }
                        if (key === "harvestTon") {
                          return `${val.toLocaleString("id-ID")} ton`;
                        }
                        return `${val.toFixed(2)}%`;
                      }}
                    />
                  }
                />
                <Area
                  type="monotone"
                  dataKey={isMarginMode ? "marginB" : "harvestTon"}
                  name={isMarginMode ? "Net Margin" : "Harvest Volume"}
                  stroke={strokeColor}
                  strokeWidth={2.2}
                  fill="url(#overviewTrajectoryFill)"
                  activeDot={{ r: 4.5, strokeWidth: 2, stroke: "#161412", fill: strokeColor }}
                />
              </AreaChart>
            </ResponsiveContainer>
          </div>
        </section>

        {/* Operational Pulse 3-Row Stack */}
        <section className="lg:col-span-4 flex flex-col justify-between gap-4">
          {spotlights.topRegion && (
            <button
              type="button"
              onClick={() => onSelectRegionForAnalytics(spotlights.topRegion!.regionCode)}
              className="glass-card-interactive text-left rounded-2xl p-5 flex-1 flex flex-col justify-between gap-2.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                  Top Region
                </span>
                <StatusPill tone="emerald">
                  {formatPercent(spotlights.topRegion.weightedShrinkagePct)} loss
                </StatusPill>
              </div>
              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="text-base font-semibold text-[var(--text-primary)]">
                    {spotlights.topRegion.regionName}
                  </p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {spotlights.topRegion.province}
                  </p>
                </div>
                <div className="flex items-center gap-1 text-right">
                  <span className="text-sm font-mono font-semibold tabular-nums text-[#34D399]">
                    {formatCompactIDR(spotlights.topRegion.totalNetMarginIdr)}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                </div>
              </div>
            </button>
          )}

          {spotlights.highestRiskCommodity && (
            <button
              type="button"
              onClick={() => onNavigateTab("commodities")}
              className="glass-card-interactive text-left rounded-2xl p-5 flex-1 flex flex-col justify-between gap-2.5 border-[#E05D5D]/22 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                  Highest Risk
                </span>
                <StatusPill tone="crimson">
                  <AlertTriangle className="h-3 w-3" />
                  {formatRiskLabel(spotlights.highestRiskCommodity.riskStatus)}
                </StatusPill>
              </div>
              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="text-base font-semibold text-[var(--text-primary)]">
                    {spotlights.highestRiskCommodity.commodityName}
                  </p>
                  <p className="text-xs font-mono text-[var(--text-secondary)]">
                    Target {formatPercent(spotlights.highestRiskCommodity.targetShrinkagePct)}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-sm font-mono font-semibold tabular-nums text-[#E05D5D]">
                    {formatPercent(spotlights.highestRiskCommodity.weightedShrinkagePct)}
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                </div>
              </div>
            </button>
          )}

          {spotlights.latestRun && (
            <button
              type="button"
              onClick={() => onNavigateTab("pipeline")}
              className="glass-card-interactive text-left rounded-2xl p-5 flex-1 flex flex-col justify-between gap-2.5 cursor-pointer"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                  Last ETL Sync
                </span>
                <StatusPill tone="emerald">
                  {formatSyncLabel(spotlights.latestRun.status)}
                </StatusPill>
              </div>
              <div className="flex items-end justify-between gap-2">
                <div>
                  <p className="text-sm font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                    {spotlights.latestRun.cleanRowsLoaded.toLocaleString("en-US")} clean
                  </p>
                  <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                    {formatDateTimeWIB(spotlights.latestRun.startedAt)}
                  </p>
                </div>
                <div className="flex items-center gap-1">
                  <span className="text-xs font-mono tabular-nums text-[var(--text-secondary)]">
                    {spotlights.latestRun.quarantinedRows} quar.
                  </span>
                  <ChevronRight className="h-4 w-4 text-[var(--text-muted)]" />
                </div>
              </div>
            </button>
          )}
        </section>
      </div>

      {/* Row 3: Regional Watch Strip (4 Horizontal Translucent Tinted Cards) */}
      {topWatchRegions.length > 0 && (
        <section className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
              Regional Watch
            </h3>
            <button
              type="button"
              onClick={() => onNavigateTab("analytics")}
              className="inline-flex items-center gap-1 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--text-primary)] transition-colors cursor-pointer"
            >
              All 6 Centers
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {topWatchRegions.map((reg, idx) => {
              const style = WATCH_TINTS[idx % WATCH_TINTS.length];
              return (
                <button
                  key={reg.regionCode}
                  type="button"
                  onClick={() => onSelectRegionForAnalytics(reg.regionCode)}
                  className={clsx(
                    "glass-card-interactive relative overflow-hidden text-left rounded-2xl p-4 flex flex-col justify-between gap-3 cursor-pointer",
                    style.border
                  )}
                >
                  <div
                    aria-hidden="true"
                    className={clsx(
                      "pointer-events-none absolute inset-0 bg-gradient-to-br opacity-75",
                      style.glow
                    )}
                  />
                  <div className="relative z-10 flex items-center justify-between gap-2">
                    <div>
                      <p className="text-sm font-semibold text-[var(--text-primary)]">
                        {reg.regionName}
                      </p>
                      <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                        {reg.regionCode} · #{reg.marginRank}
                      </p>
                    </div>
                    <StatusPill tone={style.tone}>
                      {formatPercent(reg.weightedShrinkagePct)}
                    </StatusPill>
                  </div>

                  <div className="relative z-10 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-[var(--text-primary)] font-semibold">
                      {formatCompactIDR(reg.totalNetMarginIdr)}
                    </span>
                    <span className="text-[var(--text-secondary)]">
                      {formatWeightKg(reg.totalHarvestedKg)}
                    </span>
                  </div>
                </button>
              );
            })}

            {/* 4th Card: Shrinkage Risk Drill-In */}
            <button
              type="button"
              onClick={() => onNavigateTab("commodities")}
              className="glass-card-interactive relative overflow-hidden text-left rounded-2xl p-4 flex flex-col justify-between gap-3 border-[#E05D5D]/22 hover:border-[#E05D5D]/40 cursor-pointer"
            >
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-0 bg-gradient-to-br from-[#E05D5D]/10 to-transparent opacity-75"
              />
              <div className="relative z-10 flex items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-semibold text-[var(--text-primary)]">
                    Shrinkage Audit
                  </p>
                  <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                    5 Crops · 18 KUD
                  </p>
                </div>
                <StatusPill tone="crimson">At Risk</StatusPill>
              </div>
              <div className="relative z-10 flex items-center justify-between text-xs font-mono tabular-nums">
                <span className="text-[#E05D5D] font-semibold">
                  {spotlights.highestRiskCommodity
                    ? `+${spotlights.highestRiskCommodity.shrinkageVariancePct.toFixed(2)}% var`
                    : "Active"}
                </span>
                <span className="inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
                  View Risks
                  <ChevronRight className="h-3.5 w-3.5" />
                </span>
              </div>
            </button>
          </div>
        </section>
      )}
    </div>
  );
}
