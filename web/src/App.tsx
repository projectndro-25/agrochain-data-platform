import { useCallback, useEffect, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { AlertTriangle, Check } from "lucide-react";
import {
  fetchAnalytics,
  fetchCommodities,
  fetchHealth,
  fetchOverview,
  fetchPipeline,
} from "./lib/apiClient";
import { exportAnalyticsWorkbook } from "./lib/exportExcel";
import type {
  AnalyticsResponse,
  CommoditiesResponse,
  OverviewResponse,
  PipelineResponse,
  RegionalPerformanceItem,
} from "./types/api";
import {
  SpatialShell,
  type DashboardTabId,
} from "./components/layout/SpatialShell";
import {
  GlassErrorState,
  GlassSkeletonView,
} from "./components/ui/GlassPrimitives";
import { OverviewTab } from "./components/tabs/OverviewTab";
import { AnalyticsTab } from "./components/tabs/AnalyticsTab";
import { CommoditiesTab } from "./components/tabs/CommoditiesTab";
import { PipelineTab } from "./components/tabs/PipelineTab";

interface ToastNotice {
  id: number;
  tone: "emerald" | "crimson";
  message: string;
}

export default function App() {
  const [activeTab, setActiveTab] = useState<DashboardTabId>("overview");
  const [regionFilter, setRegionFilter] = useState<string>("ALL");
  const [seasonFilter, setSeasonFilter] = useState<string>("ALL");
  const [categoryFilter, setCategoryFilter] = useState<string>("ALL");

  const [neonLive, setNeonLive] = useState<boolean>(true);
  const [retryToken, setRetryToken] = useState<number>(0);

  const [overviewData, setOverviewData] = useState<OverviewResponse | null>(null);
  const [analyticsData, setAnalyticsData] = useState<AnalyticsResponse | null>(null);
  const [regionalWatch, setRegionalWatch] = useState<RegionalPerformanceItem[]>([]);
  const [commoditiesData, setCommoditiesData] = useState<CommoditiesResponse | null>(null);
  const [pipelineData, setPipelineData] = useState<PipelineResponse | null>(null);

  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const [isExporting, setIsExporting] = useState<boolean>(false);
  const [toast, setToast] = useState<ToastNotice | null>(null);

  const overviewCacheRef = useRef<Map<string, OverviewResponse>>(new Map());
  const analyticsCacheRef = useRef<Map<string, AnalyticsResponse>>(new Map());
  const commoditiesCacheRef = useRef<CommoditiesResponse | null>(null);
  const pipelineCacheRef = useRef<PipelineResponse | null>(null);

  const pushToast = useCallback((tone: "emerald" | "crimson", message: string) => {
    const id = Date.now();
    setToast({ id, tone, message });
    window.setTimeout(() => {
      setToast((curr) => (curr && curr.id === id ? null : curr));
    }, 3400);
  }, []);

  // Silent health check + prefetch regional watch list for Overview bottom strip
  useEffect(() => {
    const controller = new AbortController();
    fetchHealth(controller.signal)
      .then((res) => setNeonLive(res.status === "ok"))
      .catch(() => {
        if (!controller.signal.aborted) {
          setNeonLive(false);
        }
      });

    fetchAnalytics({ region: "ALL", category: "ALL" }, controller.signal)
      .then((res) => {
        analyticsCacheRef.current.set("ALL::ALL", res);
        setRegionalWatch(res.regionalPerformance);
      })
      .catch(() => {
        // Non-blocking prefetch; Overview still renders cleanly
      });

    return () => controller.abort();
  }, []);

  // Load active tab live data with caching and AbortController cancellation
  useEffect(() => {
    const controller = new AbortController();
    setError(null);

    const loadTab = async () => {
      try {
        if (activeTab === "overview") {
          const cacheKey = `${regionFilter}::${seasonFilter}`;
          const cached = overviewCacheRef.current.get(cacheKey);
          if (cached && retryToken === 0) {
            setOverviewData(cached);
            setLoading(false);
            return;
          }
          setLoading(true);
          const data = await fetchOverview(
            { region: regionFilter, season: seasonFilter },
            controller.signal
          );
          overviewCacheRef.current.set(cacheKey, data);
          setOverviewData(data);
        } else if (activeTab === "analytics") {
          const cacheKey = `${regionFilter}::${categoryFilter}`;
          const cached = analyticsCacheRef.current.get(cacheKey);
          if (cached && retryToken === 0) {
            setAnalyticsData(cached);
            setLoading(false);
            return;
          }
          setLoading(true);
          const data = await fetchAnalytics(
            { region: regionFilter, category: categoryFilter },
            controller.signal
          );
          analyticsCacheRef.current.set(cacheKey, data);
          setAnalyticsData(data);
          if (regionFilter === "ALL" && categoryFilter === "ALL") {
            setRegionalWatch(data.regionalPerformance);
          }
        } else if (activeTab === "commodities") {
          if (commoditiesCacheRef.current && retryToken === 0) {
            setCommoditiesData(commoditiesCacheRef.current);
            setLoading(false);
            return;
          }
          setLoading(true);
          const data = await fetchCommodities(controller.signal);
          commoditiesCacheRef.current = data;
          setCommoditiesData(data);
        } else if (activeTab === "pipeline") {
          if (pipelineCacheRef.current && retryToken === 0) {
            setPipelineData(pipelineCacheRef.current);
            setLoading(false);
            return;
          }
          setLoading(true);
          const data = await fetchPipeline(controller.signal);
          pipelineCacheRef.current = data;
          setPipelineData(data);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setError(
          err instanceof Error
            ? err.message
            : "Unable to connect to Neon analytics API."
        );
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    };

    void loadTab();
    return () => controller.abort();
  }, [activeTab, regionFilter, seasonFilter, categoryFilter, retryToken]);

  const hasActiveFilters =
    regionFilter !== "ALL" ||
    seasonFilter !== "ALL" ||
    categoryFilter !== "ALL";

  const handleResetFilters = useCallback(() => {
    setRegionFilter("ALL");
    setSeasonFilter("ALL");
    setCategoryFilter("ALL");
  }, []);

  const handleSelectRegionForAnalytics = useCallback((regionCode: string) => {
    setRegionFilter(regionCode);
    setActiveTab("analytics");
  }, []);

  const handleToggleAnalyticsRegion = useCallback((regionCode: string) => {
    setRegionFilter((prev) => (prev === regionCode ? "ALL" : regionCode));
  }, []);

  const handleRetry = useCallback(() => {
    overviewCacheRef.current.clear();
    analyticsCacheRef.current.clear();
    commoditiesCacheRef.current = null;
    pipelineCacheRef.current = null;
    setRetryToken((prev) => prev + 1);
  }, []);

  const handleExportExcel = useCallback(async () => {
    if (isExporting) {
      return;
    }
    setIsExporting(true);
    try {
      const result = await exportAnalyticsWorkbook({ region: regionFilter });
      pushToast("emerald", `Exported ${result.filename} (${result.sheetCount} sheets)`);
    } catch (err) {
      pushToast(
        "crimson",
        err instanceof Error ? err.message : "Excel export failed."
      );
    } finally {
      setIsExporting(false);
    }
  }, [isExporting, regionFilter, pushToast]);

  const renderTabContent = () => {
    if (loading) {
      return <GlassSkeletonView variant={activeTab} />;
    }
    if (error) {
      return <GlassErrorState message={error} onRetry={handleRetry} />;
    }

    if (activeTab === "overview" && overviewData) {
      return (
        <OverviewTab
          data={overviewData}
          regionalWatch={regionalWatch}
          onNavigateTab={setActiveTab}
          onSelectRegionForAnalytics={handleSelectRegionForAnalytics}
          onResetFilters={handleResetFilters}
        />
      );
    }

    if (activeTab === "analytics" && analyticsData) {
      return (
        <AnalyticsTab
          data={analyticsData}
          onSelectRegion={handleToggleAnalyticsRegion}
          onResetFilters={handleResetFilters}
        />
      );
    }

    if (activeTab === "commodities" && commoditiesData) {
      return <CommoditiesTab data={commoditiesData} />;
    }

    if (activeTab === "pipeline" && pipelineData) {
      return <PipelineTab data={pipelineData} />;
    }

    return <GlassSkeletonView variant={activeTab} />;
  };

  return (
    <>
      <SpatialShell
        activeTab={activeTab}
        onTabChange={setActiveTab}
        regionFilter={regionFilter}
        onRegionChange={setRegionFilter}
        seasonFilter={seasonFilter}
        onSeasonChange={setSeasonFilter}
        categoryFilter={categoryFilter}
        onCategoryChange={setCategoryFilter}
        hasActiveFilters={hasActiveFilters}
        onResetFilters={handleResetFilters}
        onExportExcel={() => void handleExportExcel()}
        isExporting={isExporting}
        neonLive={neonLive}
      >
        <AnimatePresence mode="wait">
          <motion.div
            key={`${activeTab}-${regionFilter}-${seasonFilter}-${categoryFilter}`}
            initial={{ opacity: 0, y: 8 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: -6 }}
            transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
          >
            {renderTabContent()}
          </motion.div>
        </AnimatePresence>
      </SpatialShell>

      {/* Non-intrusive Glass Toast Notification */}
      <AnimatePresence>
        {toast && (
          <motion.div
            key={toast.id}
            initial={{ opacity: 0, y: 14, scale: 0.96 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: 10, scale: 0.96 }}
            transition={{ duration: 0.24, ease: [0.22, 1, 0.36, 1] }}
            role="status"
            className="fixed bottom-20 lg:bottom-6 right-4 sm:right-6 z-50 glass-dock rounded-full px-4 py-2.5 flex items-center gap-2.5 text-xs font-medium text-[var(--text-primary)]"
          >
            {toast.tone === "emerald" ? (
              <Check className="h-4 w-4 text-[#34D399]" />
            ) : (
              <AlertTriangle className="h-4 w-4 text-[#E05D5D]" />
            )}
            <span className="font-mono">{toast.message}</span>
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}
