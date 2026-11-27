import type { ReactNode } from "react";
import { motion } from "framer-motion";
import { clsx } from "clsx";
import {
  BarChart3,
  Database,
  Download,
  LayoutGrid,
  RotateCcw,
  Sprout,
} from "lucide-react";

export type DashboardTabId = "overview" | "analytics" | "commodities" | "pipeline";

export interface TabDefinition {
  id: DashboardTabId;
  label: string;
  shortLabel: string;
  icon: typeof LayoutGrid;
}

export const DASHBOARD_TABS: TabDefinition[] = [
  { id: "overview", label: "Overview", shortLabel: "Overview", icon: LayoutGrid },
  { id: "analytics", label: "Analytics", shortLabel: "Analytics", icon: BarChart3 },
  { id: "commodities", label: "Commodities", shortLabel: "Crops", icon: Sprout },
  { id: "pipeline", label: "Pipeline & SQL", shortLabel: "Pipeline", icon: Database },
];

const REGION_OPTIONS = [
  { code: "ALL", name: "All Regions" },
  { code: "REG-LMB", name: "Lembang" },
  { code: "REG-GRT", name: "Garut" },
  { code: "REG-DNG", name: "Dieng" },
  { code: "REG-BRB", name: "Brebes" },
  { code: "REG-BTU", name: "Batu" },
  { code: "REG-KRW", name: "Karawang" },
];

const SEASON_OPTIONS = [
  { value: "ALL", label: "All Seasons" },
  { value: "Hujan", label: "Rainy Season" },
  { value: "Kemarau", label: "Dry Season" },
];

const CATEGORY_OPTIONS = [
  { value: "ALL", label: "All Categories" },
  { value: "Hortikultura", label: "Horticulture" },
  { value: "Perkebunan", label: "Plantation" },
  { value: "Pangan Pokok", label: "Staple Food" },
];

export interface SpatialShellProps {
  activeTab: DashboardTabId;
  onTabChange: (tab: DashboardTabId) => void;
  regionFilter: string;
  onRegionChange: (region: string) => void;
  seasonFilter: string;
  onSeasonChange: (season: string) => void;
  categoryFilter: string;
  onCategoryChange: (category: string) => void;
  hasActiveFilters: boolean;
  onResetFilters: () => void;
  onExportExcel: () => void;
  isExporting: boolean;
  neonLive?: boolean;
  children: ReactNode;
}

export function SpatialShell({
  activeTab,
  onTabChange,
  regionFilter,
  onRegionChange,
  seasonFilter,
  onSeasonChange,
  categoryFilter,
  onCategoryChange,
  hasActiveFilters,
  onResetFilters,
  onExportExcel,
  isExporting,
  children,
}: SpatialShellProps) {
  const showOverviewFilters = activeTab === "overview";
  const showAnalyticsFilters = activeTab === "analytics";

  return (
    <div className="min-h-screen w-full px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-24 lg:pb-8 flex justify-center">
      <div className="w-full max-w-[1440px] flex items-start gap-4 xl:gap-5">
        {/* Desktop Floating Left Vertical Icon Rail */}
        <aside
          aria-label="Primary section rail"
          className="hidden lg:flex flex-col items-center gap-1.5 p-2 rounded-[26px] glass-dock sticky top-6 shrink-0 z-30"
        >
          {DASHBOARD_TABS.map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onTabChange(tab.id)}
                aria-label={tab.label}
                aria-current={isActive ? "page" : undefined}
                className={clsx(
                  "group relative h-11 w-11 rounded-2xl flex items-center justify-center transition-colors duration-200 cursor-pointer spatial-focus",
                  isActive
                    ? "text-[var(--text-primary)]"
                    : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                )}
              >
                {isActive && (
                  <motion.span
                    layoutId="activeRailIndicator"
                    transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                    className="absolute inset-0 rounded-2xl bg-white/[0.11] border border-[var(--border-specular-strong)]"
                  />
                )}
                <Icon className="relative z-10 h-[18px] w-[18px]" />
                <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg border border-[var(--border-specular-strong)] bg-[#141210]/95 px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0">
                  {tab.label}
                </span>
              </button>
            );
          })}

          <div className="h-px w-6 bg-white/10 my-1.5" />

          <button
            type="button"
            onClick={onExportExcel}
            disabled={isExporting}
            aria-label="Export Excel report"
            className="group relative h-11 w-11 rounded-2xl flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--accent-emerald)] hover:bg-white/[0.06] transition-colors duration-200 disabled:opacity-50 cursor-pointer spatial-focus"
          >
            <Download className={clsx("h-[18px] w-[18px]", isExporting && "animate-pulse")} />
            <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg border border-[var(--border-specular-strong)] bg-[#141210]/95 px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0">
              Export .xlsx
            </span>
          </button>

          <button
            type="button"
            onClick={onResetFilters}
            disabled={!hasActiveFilters}
            aria-label="Reset active filters"
            className={clsx(
              "group relative h-11 w-11 rounded-2xl flex items-center justify-center transition-colors duration-200 cursor-pointer spatial-focus",
              hasActiveFilters
                ? "text-[var(--accent-amber)] hover:bg-white/[0.06]"
                : "text-[var(--text-muted)] opacity-45 cursor-not-allowed"
            )}
          >
            <RotateCcw className="h-[17px] w-[17px]" />
            <span className="pointer-events-none absolute left-14 z-50 whitespace-nowrap rounded-lg border border-[var(--border-specular-strong)] bg-[#141210]/95 px-2.5 py-1 text-xs font-medium text-[var(--text-primary)] opacity-0 translate-x-[-4px] transition-all duration-150 group-hover:opacity-100 group-hover:translate-x-0">
              Reset Filters
            </span>
          </button>
        </aside>

        {/* Main Frosted Glass Window */}
        <div className="glass-window flex-1 min-w-0 rounded-[28px] overflow-hidden flex flex-col">
          {/* Top Navigation & Filter Header */}
          <header className="border-b border-[var(--border-specular)] px-4 sm:px-6 lg:px-7 py-4 flex flex-wrap items-center justify-between gap-3.5">
            {/* Brand Identity */}
            <div className="flex items-center gap-3">
              <div className="h-9 w-9 rounded-xl border border-[#34D399]/30 bg-[#34D399]/10 flex items-center justify-center">
                <svg
                  viewBox="0 0 24 24"
                  fill="none"
                  className="h-5 w-5 text-[#34D399]"
                  aria-hidden="true"
                >
                  <path
                    d="M12 3L4.5 7.33V16.67L12 21L19.5 16.67V7.33L12 3Z"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinejoin="round"
                  />
                  <path
                    d="M12 8V16M8.5 10.5L12 12.5L15.5 10.5"
                    stroke="currentColor"
                    strokeWidth="1.7"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </svg>
              </div>
              <span className="text-[15px] font-semibold tracking-tight text-[var(--text-primary)]">
                AgroChain
              </span>
            </div>

            {/* Translucent Pill Tab Bar */}
            <nav
              aria-label="Dashboard sections"
              className="hidden md:flex items-center gap-1 rounded-full border border-[var(--border-specular)] bg-black/25 p-1"
            >
              {DASHBOARD_TABS.map((tab) => {
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => onTabChange(tab.id)}
                    aria-current={isActive ? "page" : undefined}
                    className={clsx(
                      "relative rounded-full px-4 py-1.5 text-xs font-medium transition-colors duration-200 cursor-pointer spatial-focus",
                      isActive
                        ? "text-[var(--text-primary)]"
                        : "text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
                    )}
                  >
                    {isActive && (
                      <motion.span
                        layoutId="activeTabPill"
                        transition={{ duration: 0.32, ease: [0.22, 1, 0.36, 1] }}
                        className="absolute inset-0 rounded-full bg-white/[0.12] border border-[var(--border-specular-strong)]"
                      />
                    )}
                    <span className="relative z-10">{tab.label}</span>
                  </button>
                );
              })}
            </nav>

            {/* Contextual Filters & Excel Export */}
            <div className="flex items-center gap-2 flex-wrap">
              {(showOverviewFilters || showAnalyticsFilters) && (
                <select
                  aria-label="Filter by region"
                  value={regionFilter}
                  onChange={(e) => onRegionChange(e.target.value)}
                  className="glass-select spatial-focus rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  {REGION_OPTIONS.map((r) => (
                    <option key={r.code} value={r.code}>
                      {r.name}
                    </option>
                  ))}
                </select>
              )}

              {showOverviewFilters && (
                <select
                  aria-label="Filter by season"
                  value={seasonFilter}
                  onChange={(e) => onSeasonChange(e.target.value)}
                  className="glass-select spatial-focus rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  {SEASON_OPTIONS.map((s) => (
                    <option key={s.value} value={s.value}>
                      {s.label}
                    </option>
                  ))}
                </select>
              )}

              {showAnalyticsFilters && (
                <select
                  aria-label="Filter by commodity category"
                  value={categoryFilter}
                  onChange={(e) => onCategoryChange(e.target.value)}
                  className="glass-select spatial-focus rounded-full px-3.5 py-1.5 text-xs font-medium cursor-pointer"
                >
                  {CATEGORY_OPTIONS.map((c) => (
                    <option key={c.value} value={c.value}>
                      {c.label}
                    </option>
                  ))}
                </select>
              )}

              {hasActiveFilters && (showOverviewFilters || showAnalyticsFilters) && (
                <button
                  type="button"
                  onClick={onResetFilters}
                  aria-label="Reset filters"
                  className="glass-card-interactive spatial-focus rounded-full p-1.5 text-[var(--accent-amber)] cursor-pointer"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={onExportExcel}
                disabled={isExporting}
                className="glass-card-interactive spatial-focus inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-medium text-[var(--text-primary)] border-[#34D399]/25 hover:border-[#34D399]/45 disabled:opacity-55 cursor-pointer"
              >
                <Download
                  className={clsx(
                    "h-3.5 w-3.5 text-[#34D399]",
                    isExporting && "animate-pulse"
                  )}
                />
                <span>{isExporting ? "Exporting..." : "Export .xlsx"}</span>
              </button>
            </div>
          </header>

          {/* Active Workspace Canvas */}
          <main className="p-4 sm:p-6 lg:p-7 flex-1">{children}</main>
        </div>
      </div>

      {/* Mobile Floating Bottom Pill Dock */}
      <nav
        aria-label="Mobile navigation dock"
        className="flex lg:hidden fixed bottom-4 left-1/2 -translate-x-1/2 z-40 glass-dock rounded-full px-2 py-1.5 items-center gap-1"
      >
        {DASHBOARD_TABS.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onTabChange(tab.id)}
              aria-current={isActive ? "page" : undefined}
              className={clsx(
                "relative flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-medium transition-colors duration-200 cursor-pointer spatial-focus",
                isActive
                  ? "text-[var(--text-primary)] bg-white/[0.12] border border-[var(--border-specular-strong)]"
                  : "text-[var(--text-secondary)]"
              )}
            >
              <Icon className="h-4 w-4" />
              <span className={clsx(!isActive && "hidden sm:inline")}>
                {tab.shortLabel}
              </span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
