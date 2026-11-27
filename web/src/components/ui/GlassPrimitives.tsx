import type { ReactNode } from "react";
import { clsx } from "clsx";
import { AlertTriangle, Filter, RotateCcw } from "lucide-react";

export type AccentTone =
  | "emerald"
  | "amber"
  | "crimson"
  | "steel"
  | "sand"
  | "neutral";

const PILL_TONE_CLASSES: Record<AccentTone, string> = {
  emerald:
    "border-[#34D399]/30 bg-[#34D399]/12 text-[#34D399]",
  amber:
    "border-[#E5A952]/30 bg-[#E5A952]/12 text-[#E5A952]",
  crimson:
    "border-[#E05D5D]/35 bg-[#E05D5D]/14 text-[#E05D5D]",
  steel:
    "border-[#7FA6B8]/30 bg-[#7FA6B8]/12 text-[#7FA6B8]",
  sand:
    "border-[#C7A97E]/30 bg-[#C7A97E]/12 text-[#C7A97E]",
  neutral:
    "border-[var(--border-specular)] bg-white/[0.04] text-[var(--text-secondary)]",
};

const ICON_BADGE_CLASSES: Record<AccentTone, string> = {
  emerald: "border-[#34D399]/25 bg-[#34D399]/10 text-[#34D399]",
  amber: "border-[#E5A952]/25 bg-[#E5A952]/10 text-[#E5A952]",
  crimson: "border-[#E05D5D]/25 bg-[#E05D5D]/10 text-[#E05D5D]",
  steel: "border-[#7FA6B8]/25 bg-[#7FA6B8]/10 text-[#7FA6B8]",
  sand: "border-[#C7A97E]/25 bg-[#C7A97E]/10 text-[#C7A97E]",
  neutral: "border-[var(--border-specular)] bg-white/[0.04] text-[var(--text-secondary)]",
};

export function StatusPill({
  children,
  tone = "neutral",
  className,
}: {
  children: ReactNode;
  tone?: AccentTone;
  className?: string;
}) {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-medium font-mono tabular-nums tracking-tight whitespace-nowrap",
        PILL_TONE_CLASSES[tone],
        className
      )}
    >
      {children}
    </span>
  );
}

export function KpiGlassCard({
  label,
  value,
  subValue,
  pill,
  icon,
  tone = "neutral",
  className,
}: {
  label: string;
  value: string;
  subValue?: string;
  pill?: ReactNode;
  icon?: ReactNode;
  tone?: AccentTone;
  className?: string;
}) {
  return (
    <div
      className={clsx(
        "glass-card rounded-2xl p-5 flex flex-col justify-between gap-3.5 hover:border-[var(--border-specular-strong)] hover:bg-[var(--surface-glass-hover)]",
        className
      )}
    >
      <div className="flex items-center justify-between gap-3">
        <span className="text-[11px] font-medium uppercase tracking-[0.08em] text-[var(--text-secondary)]">
          {label}
        </span>
        {icon && (
          <span
            className={clsx(
              "inline-flex h-7 w-7 items-center justify-center rounded-lg border",
              ICON_BADGE_CLASSES[tone]
            )}
          >
            {icon}
          </span>
        )}
      </div>

      <div className="space-y-2.5">
        <p className="text-2xl sm:text-[26px] font-semibold tracking-tight font-mono tabular-nums text-[var(--text-primary)] leading-none">
          {value}
        </p>
        {(pill || subValue) && (
          <div
            className={clsx(
              "flex items-center gap-2 min-h-[22px]",
              pill && subValue ? "justify-between" : "justify-start"
            )}
          >
            {pill ?? null}
            {subValue && (
              <span className="text-xs font-mono tabular-nums text-[var(--text-secondary)] truncate">
                {subValue}
              </span>
            )}
          </div>
        )}
      </div>
    </div>
  );
}

export function GlassSkeletonView({
  variant,
}: {
  variant: "overview" | "analytics" | "commodities" | "pipeline";
}) {
  return (
    <div className="space-y-5" aria-busy="true" aria-label="Loading analytics data">
      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        {[0, 1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="glass-card rounded-2xl p-5 space-y-4 h-[126px]"
          >
            <div className="flex items-center justify-between">
              <div className="h-3 w-24 rounded-md glass-shimmer" />
              <div className="h-7 w-7 rounded-lg glass-shimmer" />
            </div>
            <div className="h-7 w-36 rounded-md glass-shimmer" />
            <div className="h-4 w-20 rounded-full glass-shimmer" />
          </div>
        ))}
      </div>

      {variant === "overview" && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-8 glass-card rounded-2xl p-6 h-[340px] flex flex-col justify-between">
              <div className="flex items-center justify-between">
                <div className="h-4 w-40 rounded-md glass-shimmer" />
                <div className="h-8 w-44 rounded-full glass-shimmer" />
              </div>
              <div className="h-[240px] w-full rounded-xl glass-shimmer" />
            </div>
            <div className="lg:col-span-4 space-y-4">
              {[0, 1, 2].map((i) => (
                <div
                  key={i}
                  className="glass-card rounded-2xl p-5 h-[102px] flex flex-col justify-between"
                >
                  <div className="h-3 w-28 rounded-md glass-shimmer" />
                  <div className="h-5 w-44 rounded-md glass-shimmer" />
                </div>
              ))}
            </div>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="glass-card rounded-2xl p-4 h-[92px] glass-shimmer" />
            ))}
          </div>
        </>
      )}

      {variant === "analytics" && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card rounded-2xl p-6 h-[340px] glass-shimmer" />
            <div className="lg:col-span-5 glass-card rounded-2xl p-6 h-[340px] glass-shimmer" />
          </div>
          <div className="glass-card rounded-2xl p-6 h-[240px] glass-shimmer" />
        </>
      )}

      {variant === "commodities" && (
        <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-5 gap-4">
          {[0, 1, 2, 3, 4].map((i) => (
            <div
              key={i}
              className="glass-card rounded-2xl p-5 h-[280px] flex flex-col justify-between"
            >
              <div className="space-y-2">
                <div className="h-3 w-16 rounded-md glass-shimmer" />
                <div className="h-5 w-32 rounded-md glass-shimmer" />
              </div>
              <div className="h-16 w-full rounded-xl glass-shimmer" />
              <div className="h-6 w-24 rounded-md glass-shimmer" />
            </div>
          ))}
        </div>
      )}

      {variant === "pipeline" && (
        <>
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
            <div className="lg:col-span-7 glass-card rounded-2xl p-6 h-[270px] glass-shimmer" />
            <div className="lg:col-span-5 glass-card rounded-2xl p-6 h-[270px] glass-shimmer" />
          </div>
          <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 gap-4">
            {[0, 1, 2, 3, 4, 5].map((i) => (
              <div key={i} className="glass-card rounded-2xl p-5 h-[132px] glass-shimmer" />
            ))}
          </div>
        </>
      )}
    </div>
  );
}

export function GlassEmptyState({
  title = "No Matching Records",
  onReset,
}: {
  title?: string;
  onReset?: () => void;
}) {
  return (
    <div className="glass-card rounded-2xl py-16 px-6 flex flex-col items-center justify-center text-center gap-4">
      <div className="h-12 w-12 rounded-2xl border border-[var(--border-specular-strong)] bg-white/[0.04] flex items-center justify-center text-[var(--text-secondary)]">
        <Filter className="h-5 w-5" />
      </div>
      <div className="space-y-1">
        <p className="text-base font-medium text-[var(--text-primary)]">{title}</p>
        <p className="text-xs text-[var(--text-secondary)]">
          Adjust active filters to inspect data.
        </p>
      </div>
      {onReset && (
        <button
          type="button"
          onClick={onReset}
          className="glass-card-interactive spatial-focus inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
        >
          <RotateCcw className="h-3.5 w-3.5 text-[var(--accent-emerald)]" />
          Reset Filters
        </button>
      )}
    </div>
  );
}

export function GlassErrorState({
  message,
  onRetry,
}: {
  message: string;
  onRetry: () => void;
}) {
  return (
    <div
      role="alert"
      className="rounded-2xl border border-[#E05D5D]/35 bg-[#E05D5D]/[0.08] py-14 px-6 flex flex-col items-center justify-center text-center gap-4"
    >
      <div className="h-12 w-12 rounded-2xl border border-[#E05D5D]/40 bg-[#E05D5D]/15 flex items-center justify-center text-[#E05D5D]">
        <AlertTriangle className="h-5 w-5" />
      </div>
      <div className="space-y-1 max-w-md">
        <p className="text-base font-medium text-[var(--text-primary)]">
          Data Feed Unavailable
        </p>
        <p className="text-xs font-mono text-[var(--text-secondary)]">{message}</p>
      </div>
      <button
        type="button"
        onClick={onRetry}
        className="glass-card-interactive spatial-focus inline-flex items-center gap-2 rounded-full px-4 py-2 text-xs font-medium text-[var(--text-primary)] cursor-pointer"
      >
        <RotateCcw className="h-3.5 w-3.5 text-[#E05D5D]" />
        Retry
      </button>
    </div>
  );
}

export interface ChartTooltipPayloadEntry {
  name?: string;
  value?: number | string;
  color?: string;
  dataKey?: string | number;
}

export function GlassChartTooltip({
  active,
  payload,
  label,
  valueFormatter,
  labelFormatter,
}: {
  active?: boolean;
  payload?: ChartTooltipPayloadEntry[];
  label?: string | number;
  valueFormatter?: (value: number, dataKey: string, name: string) => string;
  labelFormatter?: (label: string | number) => string;
}) {
  if (!active || !payload || payload.length === 0) {
    return null;
  }

  const formattedLabel =
    label !== undefined
      ? labelFormatter
        ? labelFormatter(label)
        : String(label)
      : "";

  return (
    <div className="rounded-xl border border-[var(--border-specular-strong)] bg-[#141210]/[0.94] px-3.5 py-2.5 backdrop-blur-md min-w-[168px]">
      {formattedLabel && (
        <p className="text-[11px] font-mono font-medium text-[var(--text-secondary)] mb-2 pb-1.5 border-b border-[var(--border-specular)]">
          {formattedLabel}
        </p>
      )}
      <div className="space-y-1.5">
        {payload.map((entry, idx) => {
          const numVal = Number(entry.value ?? 0);
          const keyStr = String(entry.dataKey ?? idx);
          const nameStr = String(entry.name ?? keyStr);
          const display = valueFormatter
            ? valueFormatter(numVal, keyStr, nameStr)
            : numVal.toLocaleString("id-ID");

          return (
            <div
              key={`${keyStr}-${idx}`}
              className="flex items-center justify-between gap-4 text-xs"
            >
              <span className="flex items-center gap-2 text-[var(--text-secondary)]">
                <span
                  className="h-2 w-2 rounded-full shrink-0"
                  style={{ backgroundColor: entry.color || "#34D399" }}
                />
                <span>{nameStr}</span>
              </span>
              <span className="font-mono font-medium tabular-nums text-[var(--text-primary)]">
                {display}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}
