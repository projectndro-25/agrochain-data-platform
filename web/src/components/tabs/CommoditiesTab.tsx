import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Area, AreaChart, ResponsiveContainer } from "recharts";
import {
  AlertTriangle,
  ChevronRight,
  Layers,
  Sprout,
  X,
} from "lucide-react";
import { clsx } from "clsx";
import type { CommoditiesResponse, CommodityMarginItem } from "../../types/api";
import {
  formatCompactIDR,
  formatIDR,
  formatPercent,
  formatWeightKg,
} from "../../lib/formatters";
import {
  GlassEmptyState,
  KpiGlassCard,
  StatusPill,
} from "../ui/GlassPrimitives";

interface CommodityVisualTheme {
  stroke: string;
  border: string;
  glow: string;
}

const CATEGORY_DISPLAY: Record<string, string> = {
  Hortikultura: "Horticulture",
  Perkebunan: "Plantation",
  "Pangan Pokok": "Staple Food",
};

function formatRiskStatus(status: string): string {
  return status === "AT_RISK" ? "At Risk" : "On Target";
}

function getCommodityTheme(commodity: CommodityMarginItem): CommodityVisualTheme {
  if (commodity.riskStatus === "AT_RISK") {
    return {
      stroke: "#E05D5D",
      border: "border-[#E05D5D]/30 hover:border-[#E05D5D]/50",
      glow: "from-[#E05D5D]/14 to-transparent",
    };
  }
  switch (commodity.commodityCode) {
    case "KOP-ARB":
      return {
        stroke: "#E5A952",
        border: "border-[#E5A952]/25 hover:border-[#E5A952]/45",
        glow: "from-[#E5A952]/12 to-transparent",
      };
    case "BRS-PDW":
      return {
        stroke: "#34D399",
        border: "border-[#34D399]/25 hover:border-[#34D399]/45",
        glow: "from-[#34D399]/12 to-transparent",
      };
    case "BWG-MRH":
      return {
        stroke: "#7FA6B8",
        border: "border-[#7FA6B8]/25 hover:border-[#7FA6B8]/45",
        glow: "from-[#7FA6B8]/12 to-transparent",
      };
    default:
      return {
        stroke: "#C7A97E",
        border: "border-[#C7A97E]/25 hover:border-[#C7A97E]/45",
        glow: "from-[#C7A97E]/12 to-transparent",
      };
  }
}

export function CommoditiesTab({ data }: { data: CommoditiesResponse }) {
  const [selectedCode, setSelectedCode] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedCode) {
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedCode(null);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedCode]);

  if (data.commodities.length === 0) {
    return <GlassEmptyState title="No Commodities Found" />;
  }

  const atRiskCount = data.commodities.filter(
    (c) => c.riskStatus === "AT_RISK"
  ).length;
  const totalEstimatedLossIdr = data.shrinkageAnomalies.reduce(
    (acc, a) => acc + a.estimatedLossIdr,
    0
  );

  const selectedCommodity =
    data.commodities.find((c) => c.commodityCode === selectedCode) ?? null;
  const selectedSuppliers = selectedCode
    ? (data.supplierBreakdownByCommodity[selectedCode] ?? [])
    : [];

  const anomalyLossLookup = new Map<string, number>();
  for (const item of data.shrinkageAnomalies) {
    anomalyLossLookup.set(
      `${item.commodityCode}::${item.supplierCode}`,
      item.estimatedLossIdr
    );
  }

  return (
    <div className="space-y-5">
      {/* Row 1: 4 Commodity Risk & Margin KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiGlassCard
          label="Commodities"
          value={`${data.commodities.length} Active`}
          subValue="3 Categories"
          tone="emerald"
          icon={<Sprout className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="At-Risk"
          value={`${atRiskCount} ${atRiskCount === 1 ? "Crop" : "Crops"}`}
          subValue="Over Target"
          tone={atRiskCount > 0 ? "crimson" : "emerald"}
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Excess Shrinkage Loss"
          value={formatCompactIDR(totalEstimatedLossIdr)}
          subValue="12M Period"
          tone="amber"
          icon={<Layers className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Anomaly Pairs"
          value={`${data.shrinkageAnomalies.length} Pairs`}
          subValue="Supplier × Crop"
          tone="steel"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
        />
      </div>

      {/* Row 2: 5-Card Commodity Grid with 12-Month Mini-Sparklines */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            Commodities
          </h2>
          <span className="text-[11px] font-mono text-[var(--text-secondary)]">
            12M Trend
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          {data.commodities.map((comm) => {
            const theme = getCommodityTheme(comm);
            const sparkData = data.sparklinesByCommodity[comm.commodityCode] ?? [];
            const gradientId = `spark-${comm.commodityCode}`;

            return (
              <button
                key={comm.commodityCode}
                type="button"
                onClick={() => setSelectedCode(comm.commodityCode)}
                className={clsx(
                  "glass-card-interactive relative overflow-hidden rounded-2xl p-5 text-left flex flex-col justify-between gap-4 cursor-pointer",
                  theme.border
                )}
              >
                <div
                  aria-hidden="true"
                  className={clsx(
                    "pointer-events-none absolute inset-0 bg-gradient-to-br opacity-80",
                    theme.glow
                  )}
                />

                {/* Top Header */}
                <div className="relative z-10 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                      {comm.commodityCode}
                    </span>
                    <StatusPill
                      tone={comm.riskStatus === "AT_RISK" ? "crimson" : "emerald"}
                    >
                      {formatRiskStatus(comm.riskStatus)}
                    </StatusPill>
                  </div>
                  <div>
                    <h3 className="text-base font-semibold tracking-tight text-[var(--text-primary)] leading-snug">
                      {comm.commodityName}
                    </h3>
                    <p className="text-[11px] text-[var(--text-secondary)]">
                      {CATEGORY_DISPLAY[comm.category] ?? comm.category} · {comm.shelfLifeDays}d life
                    </p>
                  </div>
                </div>

                {/* 12-Month Mini-Sparkline */}
                <div className="relative z-10 h-[66px] w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <AreaChart
                      data={sparkData}
                      margin={{ top: 4, right: 2, left: 2, bottom: 2 }}
                    >
                      <defs>
                        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
                          <stop offset="0%" stopColor={theme.stroke} stopOpacity={0.38} />
                          <stop offset="100%" stopColor={theme.stroke} stopOpacity={0.02} />
                        </linearGradient>
                      </defs>
                      <Area
                        type="monotone"
                        dataKey="totalNetMarginIdr"
                        stroke={theme.stroke}
                        strokeWidth={1.8}
                        fill={`url(#${gradientId})`}
                        isAnimationActive={false}
                      />
                    </AreaChart>
                  </ResponsiveContainer>
                </div>

                {/* Bottom Metrics */}
                <div className="relative z-10 space-y-2 pt-2 border-t border-white/[0.07]">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="text-lg font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                      {formatCompactIDR(comm.totalNetMarginIdr)}
                    </span>
                    <span className="text-[11px] font-mono tabular-nums text-[var(--text-secondary)]">
                      #{comm.marginRank}
                    </span>
                  </div>

                  <div className="flex items-center justify-between text-[11px] font-mono tabular-nums">
                    <span
                      className={
                        comm.riskStatus === "AT_RISK"
                          ? "text-[#E05D5D] font-medium"
                          : "text-[var(--text-secondary)]"
                      }
                    >
                      {formatPercent(comm.weightedShrinkagePct)} /{" "}
                      {formatPercent(comm.targetShrinkagePct)}
                    </span>
                    <span className="inline-flex items-center gap-0.5 text-[var(--text-secondary)]">
                      Suppliers
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Top Excess Shrinkage Compact Table */}
      <section className="glass-card rounded-2xl overflow-hidden">
        <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-specular)] flex items-center justify-between gap-2">
          <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
            Top Excess Shrinkage
          </h2>
          <span className="text-[11px] font-mono text-[var(--text-secondary)]">
            Top 6 by IDR Loss
          </span>
        </div>
        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[var(--border-specular)] text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                <th className="py-3 px-5">Cooperative</th>
                <th className="py-3 px-4">Commodity</th>
                <th className="py-3 px-4">Region</th>
                <th className="py-3 px-4 text-right">Actual / Target</th>
                <th className="py-3 px-4 text-right">Breach Rate</th>
                <th className="py-3 px-5 text-right">Est. Loss</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06] text-xs">
              {data.shrinkageAnomalies.slice(0, 6).map((item) => (
                <tr
                  key={`${item.supplierCode}-${item.commodityCode}`}
                  onClick={() => setSelectedCode(item.commodityCode)}
                  className="hover:bg-white/[0.04] transition-colors cursor-pointer"
                >
                  <td className="py-3 px-5">
                    <p className="font-medium text-[var(--text-primary)]">
                      {item.supplierName}
                    </p>
                    <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                      {item.supplierCode} · {item.certificationStatus}
                    </p>
                  </td>
                  <td className="py-3 px-4 text-[var(--text-primary)]">
                    {item.commodityName}
                  </td>
                  <td className="py-3 px-4 text-[var(--text-secondary)]">
                    {item.regionName}
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums">
                    <span className="text-[#E05D5D] font-medium">
                      {formatPercent(item.actualShrinkagePct)}
                    </span>
                    <span className="text-[var(--text-muted)]">
                      {" "}
                      / {formatPercent(item.targetShrinkagePct)}
                    </span>
                  </td>
                  <td className="py-3 px-4 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                    {formatPercent(item.breachRatePct)}
                  </td>
                  <td className="py-3 px-5 text-right font-mono tabular-nums font-semibold text-[#E5A952]">
                    {formatCompactIDR(item.estimatedLossIdr)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {/* Slide-Over Glass Drawer for Selected Commodity */}
      <AnimatePresence>
        {selectedCommodity && (
          <div
            className="fixed inset-0 z-50 flex justify-end"
            role="dialog"
            aria-modal="true"
            aria-label={`${selectedCommodity.commodityName} supplier details`}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.22 }}
              onClick={() => setSelectedCode(null)}
              className="fixed inset-0 bg-black/60 backdrop-blur-sm"
            />

            <motion.aside
              initial={{ x: "100%" }}
              animate={{ x: 0 }}
              exit={{ x: "100%" }}
              transition={{ duration: 0.34, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 glass-window w-full max-w-xl h-full overflow-y-auto p-6 flex flex-col gap-6 rounded-l-[28px]"
            >
              {/* Drawer Header */}
              <div className="flex items-start justify-between gap-4 border-b border-[var(--border-specular)] pb-4">
                <div className="space-y-1.5">
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-mono text-[var(--text-secondary)]">
                      {selectedCommodity.commodityCode}
                    </span>
                    <StatusPill
                      tone={
                        selectedCommodity.riskStatus === "AT_RISK"
                          ? "crimson"
                          : "emerald"
                      }
                    >
                      {formatRiskStatus(selectedCommodity.riskStatus)}
                    </StatusPill>
                  </div>
                  <h3 className="text-xl font-semibold tracking-tight text-[var(--text-primary)]">
                    {selectedCommodity.commodityName}
                  </h3>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {CATEGORY_DISPLAY[selectedCommodity.category] ?? selectedCommodity.category} · Shelf Life{" "}
                    {selectedCommodity.shelfLifeDays} days ·{" "}
                    {selectedCommodity.batchCount.toLocaleString("en-US")} batches
                  </p>
                </div>

                <button
                  type="button"
                  onClick={() => setSelectedCode(null)}
                  aria-label="Close drawer"
                  className="glass-card-interactive spatial-focus h-9 w-9 rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>

              {/* Grade A / B / C Segmented Distribution Bar */}
              <div className="glass-card rounded-2xl p-4 space-y-3">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[var(--text-primary)]">
                    Quality Grade Mix
                  </span>
                  <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                    Avg {formatIDR(selectedCommodity.avgSellingPriceIdr)}/kg
                  </span>
                </div>

                <div className="h-3 w-full rounded-full overflow-hidden flex bg-white/[0.06]">
                  <div
                    style={{ width: `${selectedCommodity.gradeASharePct}%` }}
                    className="h-full bg-[#34D399]"
                    title={`Grade A: ${selectedCommodity.gradeASharePct}%`}
                  />
                  <div
                    style={{ width: `${selectedCommodity.gradeBSharePct}%` }}
                    className="h-full bg-[#E5A952]"
                    title={`Grade B: ${selectedCommodity.gradeBSharePct}%`}
                  />
                  <div
                    style={{ width: `${selectedCommodity.gradeCSharePct}%` }}
                    className="h-full bg-[#E05D5D]"
                    title={`Grade C: ${selectedCommodity.gradeCSharePct}%`}
                  />
                </div>

                <div className="grid grid-cols-3 gap-2 text-xs font-mono tabular-nums">
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#34D399]" />
                    <span className="text-[var(--text-secondary)]">A:</span>
                    <span className="text-[var(--text-primary)] font-medium">
                      {formatPercent(selectedCommodity.gradeASharePct)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#E5A952]" />
                    <span className="text-[var(--text-secondary)]">B:</span>
                    <span className="text-[var(--text-primary)] font-medium">
                      {formatPercent(selectedCommodity.gradeBSharePct)}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full bg-[#E05D5D]" />
                    <span className="text-[var(--text-secondary)]">C:</span>
                    <span className="text-[var(--text-primary)] font-medium">
                      {formatPercent(selectedCommodity.gradeCSharePct)}
                    </span>
                  </div>
                </div>
              </div>

              {/* Margin & Shrinkage Strip */}
              <div className="grid grid-cols-3 gap-3">
                <div className="glass-card rounded-xl p-3.5 space-y-1">
                  <p className="text-[11px] text-[var(--text-secondary)]">Net Margin</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-[#34D399]">
                    {formatCompactIDR(selectedCommodity.totalNetMarginIdr)}
                  </p>
                </div>
                <div className="glass-card rounded-xl p-3.5 space-y-1">
                  <p className="text-[11px] text-[var(--text-secondary)]">Margin / kg</p>
                  <p className="text-sm font-mono font-semibold tabular-nums text-[var(--text-primary)]">
                    {formatIDR(selectedCommodity.netMarginPerKgIdr)}
                  </p>
                </div>
                <div className="glass-card rounded-xl p-3.5 space-y-1">
                  <p className="text-[11px] text-[var(--text-secondary)]">
                    Actual / Target
                  </p>
                  <p
                    className={clsx(
                      "text-sm font-mono font-semibold tabular-nums",
                      selectedCommodity.riskStatus === "AT_RISK"
                        ? "text-[#E05D5D]"
                        : "text-[#34D399]"
                    )}
                  >
                    {selectedCommodity.weightedShrinkagePct.toFixed(2)}% /{" "}
                    {selectedCommodity.targetShrinkagePct.toFixed(1)}%
                  </p>
                </div>
              </div>

              {/* Cooperative Performance Table */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
                    Partner Cooperatives ({selectedSuppliers.length})
                  </h4>
                  <span className="text-[11px] font-mono text-[var(--text-secondary)]">
                    Sorted by Margin
                  </span>
                </div>

                <div className="glass-card rounded-2xl overflow-hidden">
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-[var(--border-specular)] text-[10px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                          <th className="py-2.5 px-3.5">KUD / Gapoktan</th>
                          <th className="py-2.5 px-3 text-right">Volume</th>
                          <th className="py-2.5 px-3 text-right">Shrink</th>
                          <th className="py-2.5 px-3 text-right">Margin</th>
                          <th className="py-2.5 px-3.5 text-right">Est. Loss</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.06] text-xs">
                        {selectedSuppliers.map((sup) => {
                          const lossIdr =
                            anomalyLossLookup.get(
                              `${selectedCommodity.commodityCode}::${sup.supplierCode}`
                            ) ?? 0;
                          return (
                            <tr
                              key={sup.supplierCode}
                              className="hover:bg-white/[0.03]"
                            >
                              <td className="py-2.5 px-3.5">
                                <p className="font-medium text-[var(--text-primary)] leading-snug">
                                  {sup.supplierName}
                                </p>
                                <p className="text-[10px] font-mono text-[var(--text-secondary)]">
                                  {sup.regionName} · {sup.certificationStatus}
                                </p>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                                {formatWeightKg(sup.totalHarvestedKg)}
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums">
                                <span
                                  className={
                                    sup.weightedShrinkagePct >
                                    selectedCommodity.targetShrinkagePct
                                      ? "text-[#E05D5D]"
                                      : "text-[#34D399]"
                                  }
                                >
                                  {sup.weightedShrinkagePct.toFixed(2)}%
                                </span>
                              </td>
                              <td className="py-2.5 px-3 text-right font-mono tabular-nums text-[var(--text-primary)]">
                                {formatCompactIDR(sup.totalNetMarginIdr)}
                              </td>
                              <td className="py-2.5 px-3.5 text-right font-mono tabular-nums text-[#E5A952]">
                                {lossIdr > 0 ? formatCompactIDR(lossIdr) : "-"}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </motion.aside>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
