import type {
  AnalyticsResponse,
  CommoditiesResponse,
  ExportDataResponse,
  HealthResponse,
  OverviewResponse,
  PipelineResponse,
} from "../types/api";

export class ApiClientError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "ApiClientError";
    this.status = status;
  }
}

async function requestJson<T>(
  endpoint: string,
  signal?: AbortSignal
): Promise<T> {
  const response = await fetch(endpoint, {
    method: "GET",
    headers: { Accept: "application/json" },
    signal,
  });

  if (!response.ok) {
    let errorMessage = `Request failed with HTTP ${response.status}`;
    try {
      const payload = (await response.json()) as { error?: string };
      if (payload?.error) {
        errorMessage = payload.error;
      }
    } catch {
      // Ignore JSON parse errors on non-JSON error responses
    }
    throw new ApiClientError(errorMessage, response.status);
  }

  return (await response.json()) as T;
}

function buildQuery(params: Record<string, string | undefined>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value && value !== "ALL") {
      search.set(key, value);
    }
  }
  const qs = search.toString();
  return qs ? `?${qs}` : "";
}

export function fetchHealth(signal?: AbortSignal): Promise<HealthResponse> {
  return requestJson<HealthResponse>("/api/health", signal);
}

export function fetchOverview(
  params?: { region?: string; season?: string },
  signal?: AbortSignal
): Promise<OverviewResponse> {
  const qs = buildQuery({
    region: params?.region,
    season: params?.season,
  });
  return requestJson<OverviewResponse>(`/api/overview${qs}`, signal);
}

export function fetchAnalytics(
  params?: { region?: string; category?: string },
  signal?: AbortSignal
): Promise<AnalyticsResponse> {
  const qs = buildQuery({
    region: params?.region,
    category: params?.category,
  });
  return requestJson<AnalyticsResponse>(`/api/analytics${qs}`, signal);
}

export function fetchCommodities(
  signal?: AbortSignal
): Promise<CommoditiesResponse> {
  return requestJson<CommoditiesResponse>("/api/commodities", signal);
}

export function fetchPipeline(signal?: AbortSignal): Promise<PipelineResponse> {
  return requestJson<PipelineResponse>("/api/pipeline", signal);
}

export function fetchExportData(
  params?: { region?: string; commodity?: string },
  signal?: AbortSignal
): Promise<ExportDataResponse> {
  const qs = buildQuery({
    region: params?.region,
    commodity: params?.commodity,
  });
  return requestJson<ExportDataResponse>(`/api/export-data${qs}`, signal);
}
