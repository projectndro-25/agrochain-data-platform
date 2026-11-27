import { neon, type NeonQueryFunction } from "@neondatabase/serverless";

export interface Env {
  DATABASE_URL: string;
}

export const ALLOWED_REGIONS = new Set<string>([
  "ALL",
  "REG-LMB",
  "REG-GRT",
  "REG-DNG",
  "REG-BRB",
  "REG-BTU",
  "REG-KRW",
]);

export const ALLOWED_SEASONS = new Set<string>(["ALL", "Hujan", "Kemarau"]);

export const ALLOWED_CATEGORIES = new Set<string>([
  "ALL",
  "Hortikultura",
  "Perkebunan",
  "Pangan Pokok",
]);

export const ALLOWED_COMMODITIES = new Set<string>([
  "ALL",
  "KOP-ARB",
  "KNT-GRN",
  "CBM-KRT",
  "BWG-MRH",
  "BRS-PDW",
]);

export function getSqlClient(env: Env): NeonQueryFunction<false, false> {
  const dbUrl = env?.DATABASE_URL?.trim();
  if (!dbUrl) {
    throw new Error("Database connection environment is not configured.");
  }
  return neon(dbUrl);
}

export function parseAllowlistParam(
  rawValue: string | null,
  allowedValues: Set<string>,
  fallback = "ALL"
): string | null {
  if (!rawValue || rawValue.trim() === "") {
    return fallback;
  }
  const normalized = rawValue.trim();
  return allowedValues.has(normalized) ? normalized : null;
}

export function toNum(value: unknown): number {
  if (value === null || value === undefined || value === "") {
    return 0;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function toNullableNum(value: unknown): number | null {
  if (value === null || value === undefined || value === "") {
    return null;
  }
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

export function jsonResponse(
  data: unknown,
  status = 200,
  cacheSeconds = 60
): Response {
  const cacheHeader =
    cacheSeconds > 0
      ? `public, max-age=${cacheSeconds}, s-maxage=${cacheSeconds}`
      : "no-store";

  return new Response(JSON.stringify(data), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheHeader,
    },
  });
}

export function errorResponse(message: string, status = 500): Response {
  return new Response(
    JSON.stringify({
      error: message,
      status,
    }),
    {
      status,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    }
  );
}
