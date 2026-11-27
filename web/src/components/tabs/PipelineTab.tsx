import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import {
  Activity,
  AlertTriangle,
  Check,
  Code2,
  Copy,
  Database,
  Filter,
  X,
} from "lucide-react";
import type { PipelineResponse, SqlCatalogItem } from "../../types/api";
import { formatDateTimeWIB, formatPercent } from "../../lib/formatters";
import {
  GlassEmptyState,
  KpiGlassCard,
  StatusPill,
} from "../ui/GlassPrimitives";

const ERROR_REASON_LABELS: Record<string, string> = {
  missing_batch_id: "Missing Batch ID",
  non_positive_harvest_qty: "Non-Positive Harvest Qty",
  delivered_exceeds_harvested: "Delivered > Harvested",
  unknown_commodity_code: "Unknown Commodity Code",
};

const SQL_CATALOG_DISPLAY: Record<
  string,
  { title: string; question: string }
> = {
  Q1: {
    title: "Monthly Harvest & Margin Trend",
    question:
      "How do harvest volume, weighted shrinkage, MoM growth, and cumulative net margin evolve across 12 operating months?",
  },
  Q2: {
    title: "Regional Efficiency vs Rainfall",
    question:
      "Which production hubs generate the highest net margin and lowest shrinkage relative to annual rainfall volume?",
  },
  Q3: {
    title: "Commodity Margin & Shrinkage Risk",
    question:
      "Which strategic crops drive net margin and which exceed operational shrinkage targets?",
  },
  Q4: {
    title: "Heavy Rainfall Impact on Grade A",
    question:
      "How sharply do horticulture shrinkage rates increase and Grade A shares drop during heavy rainfall (>30 mm)?",
  },
  Q5: {
    title: "Top Excess Shrinkage Suppliers",
    question:
      "Which cooperative and commodity pairs account for the largest estimated IDR loss from above-target shrinkage?",
  },
  Q6: {
    title: "Latest ETL Run & Quarantine Audit",
    question:
      "How did the latest pipeline run perform across extraction, deduplication, and fatal defect quarantine?",
  },
};

function formatRunStatus(status: string): string {
  if (status === "SUCCESS") {
    return "Success";
  }
  if (status === "FAILED") {
    return "Failed";
  }
  if (status === "PARTIAL_SUCCESS") {
    return "Partial";
  }
  if (status === "RUNNING") {
    return "Running";
  }
  return status;
}

export function PipelineTab({ data }: { data: PipelineResponse }) {
  const [showSamples, setShowSamples] = useState<boolean>(false);
  const [selectedSql, setSelectedSql] = useState<SqlCatalogItem | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);

  useEffect(() => {
    if (!selectedSql) {
      return;
    }
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        setSelectedSql(null);
      }
    };
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, [selectedSql]);

  const handleCopySql = async (item: SqlCatalogItem) => {
    try {
      await navigator.clipboard.writeText(item.query);
      setCopiedId(item.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === item.id ? null : prev));
      }, 1800);
    } catch {
      // Ignore clipboard permission errors in restricted contexts
    }
  };

  if (!data.latestRun) {
    return <GlassEmptyState title="No Pipeline Runs Logged" />;
  }

  const lineage = data.dataLineageSummary;
  const totalQuarantinedLatest = data.latestQuarantineBreakdown.reduce(
    (acc, q) => acc + q.rejectedCount,
    0
  );

  const selectedSqlMeta = selectedSql
    ? (SQL_CATALOG_DISPLAY[selectedSql.id] ?? {
        title: selectedSql.title,
        question: selectedSql.businessQuestion,
      })
    : null;

  return (
    <div className="space-y-5">
      {/* Row 1: 4 Data Lineage Flow KPI Cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <KpiGlassCard
          label="Raw Extracted"
          value={lineage.rawRowsExtracted.toLocaleString("en-US")}
          subValue="12 Monthly CSVs"
          tone="steel"
          icon={<Database className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Duplicates Removed"
          value={lineage.duplicateRowsRemoved.toLocaleString("en-US")}
          subValue="Exact Batch Dedup"
          tone="amber"
          icon={<Filter className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Quarantined"
          value={lineage.quarantinedRows.toLocaleString("en-US")}
          subValue={`${data.latestQuarantineBreakdown.length} Defect Rules`}
          tone="crimson"
          icon={<AlertTriangle className="h-3.5 w-3.5" />}
        />

        <KpiGlassCard
          label="Clean Records"
          value={lineage.cleanRowsLoaded.toLocaleString("en-US")}
          subValue={`Includes ${lineage.weatherRecordsLoaded.toLocaleString("en-US")} weather rows`}
          tone="emerald"
          icon={<Activity className="h-3.5 w-3.5" />}
          pill={
            <StatusPill tone="emerald">
              {formatPercent(lineage.dataQualityPassRatePct)} Clean
            </StatusPill>
          }
        />
      </div>

      {/* Row 2: Execution History (7 col) + Quarantine Breakdown (5 col) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <section className="lg:col-span-7 glass-card rounded-2xl overflow-hidden flex flex-col">
          <div className="px-5 sm:px-6 py-4 border-b border-[var(--border-specular)] flex items-center justify-between gap-2">
            <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
              ETL Execution History
            </h2>
          </div>

          <div className="overflow-x-auto flex-1">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-[var(--border-specular)] text-[11px] font-mono uppercase tracking-wider text-[var(--text-secondary)]">
                  <th className="py-3 px-5">Run ID</th>
                  <th className="py-3 px-3">Status</th>
                  <th className="py-3 px-3">Trigger</th>
                  <th className="py-3 px-3 text-right">Loaded</th>
                  <th className="py-3 px-3 text-right">Quar.</th>
                  <th className="py-3 px-3 text-right">Dur.</th>
                  <th className="py-3 px-5 text-right">Finished</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.06] text-xs">
                {data.runHistory.map((run) => (
                  <tr key={run.runId} className="hover:bg-white/[0.03]">
                    <td className="py-3 px-5 font-mono text-[11px] text-[var(--text-primary)]">
                      {run.runId}
                    </td>
                    <td className="py-3 px-3">
                      <StatusPill
                        tone={run.status === "SUCCESS" ? "emerald" : "crimson"}
                      >
                        {formatRunStatus(run.status)}
                      </StatusPill>
                    </td>
                    <td className="py-3 px-3 font-mono text-[11px] text-[var(--text-secondary)]">
                      {run.triggerSource}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-primary)]">
                      {run.cleanRowsLoaded.toLocaleString("en-US")}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[#E05D5D]">
                      {run.quarantinedRows}
                    </td>
                    <td className="py-3 px-3 text-right font-mono tabular-nums text-[var(--text-secondary)]">
                      {run.durationSeconds !== null
                        ? `${run.durationSeconds.toFixed(2)}s`
                        : "-"}
                    </td>
                    <td className="py-3 px-5 text-right font-mono text-[11px] text-[var(--text-secondary)] whitespace-nowrap">
                      {formatDateTimeWIB(run.finishedAt ?? run.startedAt)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>

        {/* Quarantine Breakdown + Sample Toggle */}
        <section className="lg:col-span-5 glass-card rounded-2xl p-5 sm:p-6 flex flex-col justify-between gap-4">
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-2">
              <h2 className="text-sm font-semibold tracking-tight text-[var(--text-primary)]">
                Quarantine Defect Breakdown
              </h2>
              <StatusPill tone="crimson">{totalQuarantinedLatest} Rows</StatusPill>
            </div>

            <div className="space-y-3.5">
              {data.latestQuarantineBreakdown.map((item) => (
                <div key={item.errorReason} className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-[var(--text-primary)] font-medium">
                      {ERROR_REASON_LABELS[item.errorReason] ?? item.errorReason}
                    </span>
                    <span className="font-mono tabular-nums text-[var(--text-secondary)]">
                      {item.rejectedCount} ({item.shareOfQuarantinePct.toFixed(0)}%)
                    </span>
                  </div>
                  <div className="h-2 w-full rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className="h-full rounded-full bg-[#E05D5D]/85"
                      style={{ width: `${Math.min(item.shareOfQuarantinePct, 100)}%` }}
                    />
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="pt-3 border-t border-[var(--border-specular)] space-y-3">
            <button
              type="button"
              onClick={() => setShowSamples((prev) => !prev)}
              className="glass-card-interactive spatial-focus w-full rounded-xl py-2 px-3.5 text-xs font-medium text-[var(--text-primary)] flex items-center justify-center gap-2 cursor-pointer"
            >
              <Database className="h-3.5 w-3.5 text-[#E5A952]" />
              {showSamples
                ? "Hide Sample Rows"
                : `View Sample Rows (${data.latestQuarantineSamples.length})`}
            </button>

            <AnimatePresence initial={false}>
              {showSamples && (
                <motion.div
                  initial={{ height: 0, opacity: 0 }}
                  animate={{ height: "auto", opacity: 1 }}
                  exit={{ height: 0, opacity: 0 }}
                  transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
                  className="overflow-hidden"
                >
                  <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-specular)] bg-black/25">
                    <table className="w-full text-left border-collapse text-[11px] font-mono">
                      <thead>
                        <tr className="border-b border-[var(--border-specular)] text-[var(--text-secondary)]">
                          <th className="py-2 px-3">Source</th>
                          <th className="py-2 px-2">Batch</th>
                          <th className="py-2 px-3 text-right">Reason</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-white/[0.05]">
                        {data.latestQuarantineSamples.map((s) => (
                          <tr key={s.quarantineId}>
                            <td className="py-1.5 px-3 text-[var(--text-secondary)] truncate max-w-[130px]">
                              {s.sourceFile}
                            </td>
                            <td className="py-1.5 px-2 text-[var(--text-primary)]">
                              {s.rawBatchId || "<empty>"}
                            </td>
                            <td className="py-1.5 px-3 text-right text-[#E05D5D]">
                              {s.errorReason}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        </section>
      </div>

      {/* Row 3: Analytical SQL (3x2 Grid) */}
      <section className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
            Analytical SQL
          </h2>
          <span className="text-[11px] font-mono text-[var(--text-secondary)]">
            5 Views · 6 Queries
          </span>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
          {data.sqlCatalog.map((item) => {
            const displayTitle = SQL_CATALOG_DISPLAY[item.id]?.title ?? item.title;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setSelectedSql(item)}
                className="glass-card-interactive text-left rounded-2xl p-5 flex flex-col justify-between gap-3.5 cursor-pointer"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <StatusPill tone="emerald">{item.id}</StatusPill>
                    <Code2 className="h-4 w-4 text-[var(--text-secondary)]" />
                  </div>
                  <h3 className="text-sm font-semibold text-[var(--text-primary)] leading-snug">
                    {displayTitle}
                  </h3>
                  <p className="text-[11px] font-mono text-[var(--text-secondary)]">
                    {item.viewSource}
                  </p>
                </div>

                <div className="flex flex-wrap gap-1.5 pt-2 border-t border-white/[0.06]">
                  {item.sqlTechniques.map((tech) => (
                    <span
                      key={tech}
                      className="rounded-md border border-[var(--border-specular)] bg-white/[0.04] px-2 py-0.5 text-[10px] font-mono text-[var(--text-secondary)]"
                    >
                      {tech}
                    </span>
                  ))}
                </div>
              </button>
            );
          })}
        </div>
      </section>

      {/* Frosted Glass SQL Inspection Modal */}
      <AnimatePresence>
        {selectedSql && selectedSqlMeta && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4"
            role="dialog"
            aria-modal="true"
            aria-label={`SQL Query ${selectedSql.id}`}
          >
            <motion.div
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.2 }}
              onClick={() => setSelectedSql(null)}
              className="fixed inset-0 bg-black/65 backdrop-blur-sm"
            />

            <motion.div
              initial={{ opacity: 0, scale: 0.96, y: 12 }}
              animate={{ opacity: 1, scale: 1, y: 0 }}
              exit={{ opacity: 0, scale: 0.96, y: 12 }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
              className="relative z-10 glass-window w-full max-w-3xl rounded-2xl overflow-hidden flex flex-col max-h-[85vh]"
            >
              <div className="px-6 py-4 border-b border-[var(--border-specular)] flex items-start justify-between gap-4">
                <div className="space-y-1">
                  <div className="flex items-center gap-2">
                    <StatusPill tone="emerald">{selectedSql.id}</StatusPill>
                    <span className="text-xs font-mono text-[var(--text-secondary)]">
                      {selectedSql.viewSource}
                    </span>
                  </div>
                  <h3 className="text-base font-semibold text-[var(--text-primary)]">
                    {selectedSqlMeta.title}
                  </h3>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void handleCopySql(selectedSql)}
                    className="glass-card-interactive spatial-focus inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
                  >
                    {copiedId === selectedSql.id ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-[#34D399]" />
                        Copied
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5 text-[var(--text-secondary)]" />
                        Copy SQL
                      </>
                    )}
                  </button>
                  <button
                    type="button"
                    onClick={() => setSelectedSql(null)}
                    aria-label="Close SQL modal"
                    className="glass-card-interactive spatial-focus h-8 w-8 rounded-lg flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] cursor-pointer"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              <div className="p-6 space-y-4 overflow-y-auto">
                <div className="flex flex-wrap items-center gap-2">
                  {selectedSql.sqlTechniques.map((tech) => (
                    <StatusPill key={tech} tone="steel">
                      {tech}
                    </StatusPill>
                  ))}
                </div>

                <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                  {selectedSqlMeta.question}
                </p>

                <pre className="rounded-xl border border-[var(--border-specular)] bg-[#12100E] p-4 overflow-x-auto text-xs font-mono leading-relaxed text-[#F5F2EB]">
                  <code>{selectedSql.query}</code>
                </pre>
              </div>
            </motion.div>
          </div>
        )}
      </AnimatePresence>
    </div>
  );
}
