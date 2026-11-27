import {
  Bar,
  BarChart,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { Activity, CloudRain, Layers, MapPin } from "lucide-react";
import type { AnalyticsResponse } from "../../types/api";
import {
  formatCompactIDR,
  formatPercent,
  formatWeightKg,
} from "../../lib/formatters";
import {
  GlassChartTooltip,
  GlassEmptyState,
  KpiGlassCard,
  StatusPill,
} from "../ui/GlassPrimitives";

const RAINFALL_BUCKET_ORDER = ["1_Kering", "2_Ringan", "3_Sedang", "4_Lebat"];

const RAINFALL_AXIS_LABEL: Record<string, string> = {
  "1_Kering": "Dry",
  "2_Ringan": "Light",
  "3_Sedang": "Moderate",
  "4_Lebat": "Heavy",
};

const RAINFALL_TOOLTIP_LABEL: Record<string, string> = {
  Dry: "Dry (0 mm)",
  Light: "Light (0.1–10 mm)",
  Moderate: "Moderate (10.1–30 mm)",
  Heavy: "Heavy (>30 mm)",
};

const CATEGORY_DISPLAY: Record<string, string> = {
  Hortikultura: "Horticulture",
  Perkebunan: "Plantation",
  "Pangan Pokok": "Staple Food",
};

export function AnalyticsTab({
  data,
  onSelectRegion,
  onResetFilters,
}: {
  data: AnalyticsResponse;
  onSelectRegion: (regionCode: string) => void;
  onResetFilters: () => void;
}) {
  const activeRegions = data.regionalPerformance.filter((r) => r.batchCount > 0);
  if (activeRegions.length === 0) {
    return <GlassEmptyState title="No Regional Data" onReset={onResetFilters} />;
  }

  const rainySeason = data.seasonalSummary.find((s) => s.seasonType === "Hujan");
  const drySeason = data.seasonalSummary.find((s) => s.seasonType === "Kemarau");
  const totalRainfallMm = activeRegions.reduce((acc, r) => acc + r.totalRainfallMm, 0);
  const avgTempC =
    activeRegions.reduce((acc, r) => acc + r.avgTempC, 0) / activeRegions.length;

  const regionalChartData = activeRegions.map((r) => ({
    region: r.regionName,
    regionCode: r.regionCode,
    marginB: Number((r.totalNetMarginIdr / 1_000_000_000).toFixed(2)),
    harvestTon: Number((r.totalHarvestedKg / 1_000).toFixed(1)),
  }));

  // Aggregate weather impact across selected categories/seasons per rainfall bucket (batch-weighted)
  const bucketMap = new Map<
    string,
    {
      bucket: string;
      label: string;
      batches: number;
      weightedShrinkSum: number;
      weightedGradeASum: number;
    }
  >();

  for (const row of data.weatherImpact) {
    const existing = bucketMap.get(row.rainfallBucket) ?? {
      bucket: row.rainfallBucket,
      label: RAINFALL_AXIS_LABEL[row.rainfallBucket] ?? row.rainfallLabel,
      batches: 0,
      weightedShrinkSum: 0,
      weightedGradeASum: 0,
    };
    existing.batches += row.batchCount;
    existing.weightedShrinkSum += row.weightedShrinkagePct * row.batchCount;
    existing.weightedGradeASum += row.gradeASharePct * row.batchCount;
    bucketMap.set(row.rainfallBucket, existing);
  }

  const rainfallChartData = RAINFALL_BUCKET_ORDER.filter((b) =>
    bucketMap.has(b)
  ).map((b) => {
    const item = bucketMap.get(b)!;
    return {
      bucket: item.label,
      shrinkagePct: Number((item.weightedShrinkSum / item.batches).toFixed(2)),
      gradeAPct: Number((item.weightedGradeASum / item.batches).toFixed(2)),
      batches: item.batches,
    };
  });

  const monitoredScopeLabel =
    data.filters.category !== "ALL"
      ? (CATEGORY_DISPLAY[data.filters.category] ?? data.filters.category)
      : activeRegions.length === 1
        ? "Selected Scope"
        : "Active Hubs";

  return (
    <div className="space-y-5">
      {/* Row 1: 4 Seasonal & Climate KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiGlassCard
          label="Rainy Shrinkage"
          value={formatPercent(rainySeason?.weightedShrinkagePct ?? null)}
          subValue={
            rainySeason
              ? `${rainySeason.batchCount.toLocaleString("en-US")} batches`
              : "-"
          }
          tone="crimson"
          icon={<CloudRain className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Dry Shrinkage"
          value={formatPercent(drySeason?.weightedShrinkagePct ?? null)}
          subValue={
            drySeason
              ? `${drySeason.batchCount.toLocaleString("en-US")} batches`
              : "-"
          }
          tone="emerald"
          icon={<Activity className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="12M Rainfall"
          value={`${totalRainfallMm.toLocaleString("id-ID", { maximumFractionDigits: 0 })} mm`}
          subValue={`Mean ${avgTempC.toFixed(1)}°C`}
          tone="steel"
          icon={<CloudRain className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Monitored Regions"
          value={`${activeRegions.length} ${activeRegions.length === 1 ? "Center" : "Centers"}`}
          subValue={monitoredScopeLabel}
          tone="amber"
          icon={<MapPin className="h-3.5 w-3.5" />}
        />
      </div>

      {/* Row 2: Regional BarChart (7 col) + Rainfall ComposedChart (5 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 glass-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Regional Margin &amp; Volume
            </h2>
            <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                Margin (Rp M)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#E5A952]" />
                Harvest (ton)
              </span>
            </div>
          </div>

          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart
                data={regionalChartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
                barGap={6}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="region"
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  dy={6}
                />
                <YAxis
                  yAxisId="left"
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  tickFormatter={(v: number) => `${v}M`}
                />
                <YAxis
                  yAxisId="right"
                  orientation="right"
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={48}
                  tickFormatter={(v: number) => `${v}t`}
                />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.035)" }}
                  content={
                    <GlassChartTooltip
                      valueFormatter={(val, key) =>
                        key === "marginB"
                          ? `Rp ${val.toFixed(2)} M`
                          : `${val.toLocaleString("id-ID")} ton`
                      }
                    />
                  }
                />
                <Bar
                  yAxisId="left"
                  dataKey="marginB"
                  name="Net Margin"
                  fill="#34D399"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                />
                <Bar
                  yAxisId="right"
                  dataKey="harvestTon"
                  name="Harvest Volume"
                  fill="#E5A952"
                  radius={[6, 6, 0, 0]}
                  maxBarSize={26}
                />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </section>

        <section className="lg:col-span-5 glass-card rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Rainfall Impact on Quality
            </h2>
            <div className="flex items-center gap-3 text-[11px] font-mono text-[var(--text-secondary)]">
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#E05D5D]" />
                Shrinkage %
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="h-2 w-2 rounded-full bg-[#7FA6B8]" />
                Grade A %
              </span>
            </div>
          </div>

          <div className="h-[280px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart
                data={rainfallChartData}
                margin={{ top: 8, right: 8, left: 0, bottom: 0 }}
              >
                <CartesianGrid
                  vertical={false}
                  stroke="rgba(255,255,255,0.06)"
                  strokeDasharray="3 3"
                />
                <XAxis
                  dataKey="bucket"
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  dy={6}
                />
                <YAxis
                  yAxisId="shrink"
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={42}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <YAxis
                  yAxisId="grade"
                  orientation="right"
                  domain={[0, 100]}
                  tick={{ fill: "#A39D93", fontSize: 11 }}
                  axisLine={false}
                  tickLine={false}
                  width={44}
                  tickFormatter={(v: number) => `${v}%`}
                />
                <Tooltip
                  cursor={{ fill: "rgba(255,255,255,0.035)" }}
                  content={
                    <GlassChartTooltip
                      labelFormatter={(lbl) =>
                        RAINFALL_TOOLTIP_LABEL[String(lbl)] ?? String(lbl)
                      }
                      valueFormatter={(val) => `${val.toFixed(2)}%`}
                    />
                  }
                />
                <Bar
                  yAxisId="shrink"
                  dataKey="shrinkagePct"
                  name="Weighted Shrinkage"
                  fill="#E05D5D"
                  fillOpacity={0.85}
                  radius={[6, 6, 0, 0]}
                  maxBarSize={32}
                />
                <Line
                  yAxisId="grade"
                  type="monotone"
                  dataKey="gradeAPct"
                  name="Grade A Share"
                  stroke="#7FA6B8"
                  strokeWidth={2.4}
                  dot={{ r: 4, fill: "#7FA6B8", stroke: "#161412", strokeWidth: 2 }}
                  activeDot={{ r: 5.5, fill: "#7FA6B8", stroke: "#F5F2EB", strokeWidth: 1.5 }}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
      </div>

      {/* Row 3: Regional Efficiency Matrix Table */}
      <section className="glass-card rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-specular)] flex items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <Layers className="h-4 w-4 text-[#34D399]" />
            <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              Regional Efficiency Matrix
            </h2>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-specular)] text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-3 px-5">Region</th>
                <th className="py-3 px-4 text-right">Harvest</th>
                <th className="py-3 px-4 text-right">Net Margin</th>
                <th className="py-3 px-4 text-right">Shrinkage</th>
                <th className="py-3 px-4 text-right">Lead Time</th>
                <th className="py-3 px-4 text-right">Rainfall</th>
                <th className="py-3 px-5 text-right">Rank</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {activeRegions.map((row) => (
                <tr
                  key={row.regionCode}
                  onClick={() => onSelectRegion(row.regionCode)}
                  className="hover:bg-white/[0.04] transition-colors duration-150 cursor-pointer"
                >
                  <td className="py-3.5 px-5">
                    <div className="flex items-center gap-2.5">
                      <span className="font-mono text-[11px] text-[var(--text-secondary)]">
                        {row.regionCode}
                      </span>
                      <span className="font-medium text-[var(--text-primary)]">
                        {row.regionName}
                      </span>
                      <span className="hidden sm:inline text-[11px] text-[var(--text-muted)]">
                        {row.elevationM}m
                      </span>
                    </div>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[var(--text-primary)]">
                    {formatWeightKg(row.totalHarvestedKg)}
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums font-medium text-[#34D399]">
                    {formatCompactIDR(row.totalNetMarginIdr)}
                  </td>
                  <td className="py-3.5 px-4 text-right">
                    <StatusPill
                      tone={
                        row.weightedShrinkagePct <= 3.5
                          ? "emerald"
                          : row.weightedShrinkagePct <= 5.5
                            ? "amber"
                            : "crimson"
                      }
                    >
                      {formatPercent(row.weightedShrinkagePct)}
                    </StatusPill>
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                    {row.avgLeadTimeHours.toFixed(1)}h
                  </td>
                  <td className="py-3.5 px-4 text-right font-mono tabular-nums text-[#7FA6B8]">
                    {row.totalRainfallMm.toLocaleString("id-ID", {
                      maximumFractionDigits: 0,
                    })}{" "}
                    mm
                  </td>
                  <td className="py-3.5 px-5 text-right font-mono tabular-nums text-[var(--text-primary)]">
                    #{row.marginRank}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
