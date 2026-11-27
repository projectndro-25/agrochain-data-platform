"""Data cleaning, normalization, validation, and quarantine engine.

Handles:
  * Strict quarantine-before-deduplication ordering for blank/null `batch_id`.
  * Exact `batch_id` deduplication (`keep='first'`).
  * Case-insensitive Indonesian/metric weight unit normalization to kilograms.
  * Multi-format date parsing (`YYYY-MM-DD`, `DD/MM/YYYY`, `DD-Mon-YYYY`, `DD-MM-YYYY`).
  * Dirty text casing normalization for codes and quality grades (`A`, `B`, `C`).
  * Business integrity and dimension foreign-key validation with forensic JSON payloads.
  * Financial & shrinkage KPI calculations rounded to 2 decimal places.
  * Open-Meteo daily payload transformation and WMO weather code categorization.
"""

from __future__ import annotations

import logging
import math
import re
from dataclasses import dataclass
from datetime import date, datetime
from typing import Any

import pandas as pd

logger = logging.getLogger(__name__)

RAW_CSV_COLUMNS: tuple[str, ...] = (
    "batch_id",
    "harvest_date",
    "region_code",
    "commodity_code",
    "supplier_code",
    "quality_grade",
    "harvested_qty",
    "delivered_qty",
    "weight_unit",
    "lead_time_hours",
    "selling_price_idr",
    "logistics_cost_idr",
)

CLEAN_HARVEST_COLUMNS: tuple[str, ...] = (
    "batch_id",
    "harvest_date_key",
    "region_id",
    "commodity_id",
    "supplier_id",
    "quality_grade",
    "harvested_kg",
    "delivered_kg",
    "shrinkage_kg",
    "shrinkage_rate_pct",
    "lead_time_hours",
    "selling_price_idr",
    "gross_revenue_idr",
    "logistics_cost_idr",
    "net_margin_idr",
)

CLEAN_WEATHER_COLUMNS: tuple[str, ...] = (
    "date_key",
    "region_id",
    "rainfall_mm",
    "temp_mean_c",
    "humidity_pct",
    "weather_condition",
)

WEIGHT_UNIT_FACTORS: dict[str, float] = {
    "kg": 1.0,
    "kilo": 1.0,
    "kilogram": 1.0,
    "kuintal": 100.0,
    "kwintal": 100.0,
    "kw": 100.0,
    "q": 100.0,
    "ton": 1000.0,
    "mt": 1000.0,
}

SUPPORTED_DATE_FORMATS: tuple[str, ...] = (
    "%Y-%m-%d",
    "%d/%m/%Y",
    "%d-%b-%Y",
    "%d-%m-%Y",
    "%Y/%m/%d",
)

QUALITY_GRADE_PATTERN = re.compile(r"^(?:GRADE[\s\-_]*)?([ABC])$")


@dataclass
class HarvestTransformResult:
    """Structured output of harvest transformation and data-quality routing."""

    clean_df: pd.DataFrame
    quarantine_records: list[dict[str, Any]]
    raw_rows_extracted: int
    duplicate_rows_removed: int
    quarantined_rows: int
    clean_rows_count: int
    quarantine_breakdown: dict[str, int]


def _safe_str(value: Any) -> str:
    """Convert raw field value to stripped string while treating NaN/None as empty."""
    if value is None:
        return ""
    if isinstance(value, float) and math.isnan(value):
        return ""
    if pd.isna(value):
        return ""
    return str(value).strip()


def _parse_finite_float(value: Any) -> float | None:
    """Parse value to finite float, returning None on blank/invalid/NaN/Inf."""
    text = _safe_str(value)
    if not text:
        return None
    try:
        num = float(text)
    except ValueError:
        return None
    if not math.isfinite(num):
        return None
    return num


def normalize_weight_unit(raw_unit: Any) -> float | None:
    """Return kilogram multiplication factor for supported units, or None if unknown."""
    unit = _safe_str(raw_unit).lower()
    return WEIGHT_UNIT_FACTORS.get(unit)


def parse_harvest_date(raw_date: Any) -> tuple[date, int] | None:
    """Parse multi-format date string into `(date, YYYYMMDD int)` or None."""
    text = _safe_str(raw_date)
    if not text:
        return None
    for fmt in SUPPORTED_DATE_FORMATS:
        try:
            parsed = datetime.strptime(text, fmt).date()
            return parsed, int(parsed.strftime("%Y%m%d"))
        except ValueError:
            continue
    return None


def normalize_quality_grade(raw_grade: Any) -> str | None:
    """Standardize messy grade labels ('grade a', ' B ', 'Grade-C') into 'A'/'B'/'C'."""
    cleaned = _safe_str(raw_grade).upper()
    if not cleaned:
        return None
    match = QUALITY_GRADE_PATTERN.match(cleaned)
    if not match:
        return None
    return match.group(1)


def normalize_code(raw_code: Any) -> str:
    """Trim surrounding whitespace and uppercase business reference codes."""
    return _safe_str(raw_code).upper()


def map_wmo_weather_code(wmo_code: Any) -> str:
    """Map WMO weather interpretation code to clean Indonesian weather category."""
    if wmo_code is None or (isinstance(wmo_code, float) and math.isnan(wmo_code)):
        return "Berawan"
    try:
        code = int(float(wmo_code))
    except (TypeError, ValueError):
        return "Berawan"

    if code == 0:
        return "Cerah"
    if code in {1, 2}:
        return "Cerah Berawan"
    if code == 3:
        return "Berawan"
    if code in {45, 48}:
        return "Berkabut"
    if 51 <= code <= 57:
        return "Gerimis"
    if code in {61, 63, 80, 81}:
        return "Hujan Ringan"
    if code in {65, 82}:
        return "Hujan Lebat"
    if 95 <= code <= 99:
        return "Badai Petir"
    return "Berawan"


def _build_raw_payload(row: dict[str, Any]) -> dict[str, Any]:
    """Capture unmodified raw CSV row fields in a JSON-serializable dict."""
    payload: dict[str, Any] = {}
    for col in RAW_CSV_COLUMNS:
        if col in row:
            val = row[col]
            if val is None or (isinstance(val, float) and math.isnan(val)):
                payload[col] = None
            else:
                payload[col] = str(val)
    if "_raw_row_number" in row and row["_raw_row_number"] is not None:
        try:
            payload["_raw_row_number"] = int(row["_raw_row_number"])
        except (TypeError, ValueError):
            pass
    return payload


def transform_harvest_data(
    raw_df: pd.DataFrame,
    dim_lookups: dict[str, Any],
) -> HarvestTransformResult:
    """Clean, deduplicate, validate, and compute supply-chain KPIs for harvest logs.

    Quarantine-before-deduplication invariant:
      Blank/null `batch_id` rows are routed to `quarantine_records` BEFORE
      deduplicating on `batch_id`, ensuring empty IDs are never miscounted as
      duplicate batches.
    """
    regions_map: dict[str, int] = dim_lookups["regions"]
    commodities_map: dict[str, int] = dim_lookups["commodities"]
    suppliers_map: dict[str, int] = dim_lookups["suppliers"]
    valid_date_keys: set[int] = dim_lookups["valid_date_keys"]

    raw_rows_extracted = len(raw_df)
    duplicate_rows_removed = 0
    quarantine_records: list[dict[str, Any]] = []
    quarantine_breakdown: dict[str, int] = {}
    clean_rows: list[dict[str, Any]] = []
    seen_batch_ids: set[str] = set()

    def _quarantine(
        source_file: str,
        raw_batch_id: str | None,
        error_reason: str,
        payload: dict[str, Any],
    ) -> None:
        quarantine_records.append(
            {
                "source_file": source_file,
                "raw_batch_id": raw_batch_id,
                "error_reason": error_reason,
                "raw_payload_json": payload,
            }
        )
        quarantine_breakdown[error_reason] = quarantine_breakdown.get(error_reason, 0) + 1

    for row in raw_df.to_dict(orient="records"):
        source_file = _safe_str(row.get("_source_file")) or "unknown_source.csv"
        raw_payload = _build_raw_payload(row)

        # Step B: Validate non-empty batch_id FIRST (before deduplication)
        batch_id = _safe_str(row.get("batch_id"))
        if not batch_id:
            _quarantine(source_file, None, "missing_batch_id", raw_payload)
            continue

        # Step C: Deduplicate on valid trimmed batch_id (keep='first')
        if batch_id in seen_batch_ids:
            duplicate_rows_removed += 1
            continue
        seen_batch_ids.add(batch_id)

        # Step D & E: Parse, normalize, and validate dimension references & domain rules
        parsed_date = parse_harvest_date(row.get("harvest_date"))
        if parsed_date is None or parsed_date[1] not in valid_date_keys:
            _quarantine(source_file, batch_id, "invalid_date", raw_payload)
            continue
        harvest_date_key = parsed_date[1]

        region_code = normalize_code(row.get("region_code"))
        if region_code not in regions_map:
            _quarantine(source_file, batch_id, "unknown_region_code", raw_payload)
            continue
        region_id = int(regions_map[region_code])

        commodity_code = normalize_code(row.get("commodity_code"))
        if commodity_code not in commodities_map:
            _quarantine(source_file, batch_id, "unknown_commodity_code", raw_payload)
            continue
        commodity_id = int(commodities_map[commodity_code])

        supplier_code = normalize_code(row.get("supplier_code"))
        if supplier_code not in suppliers_map:
            _quarantine(source_file, batch_id, "unknown_supplier_code", raw_payload)
            continue
        supplier_id = int(suppliers_map[supplier_code])

        quality_grade = normalize_quality_grade(row.get("quality_grade"))
        if quality_grade is None:
            _quarantine(source_file, batch_id, "invalid_quality_grade", raw_payload)
            continue

        unit_factor = normalize_weight_unit(row.get("weight_unit"))
        if unit_factor is None:
            _quarantine(source_file, batch_id, "unknown_weight_unit", raw_payload)
            continue

        raw_harvested = _parse_finite_float(row.get("harvested_qty"))
        raw_delivered = _parse_finite_float(row.get("delivered_qty"))
        if raw_harvested is None or raw_harvested <= 0.0:
            _quarantine(source_file, batch_id, "non_positive_harvest_qty", raw_payload)
            continue

        harvested_kg = round(raw_harvested * unit_factor, 2)
        if harvested_kg <= 0.0:
            _quarantine(source_file, batch_id, "non_positive_harvest_qty", raw_payload)
            continue

        if raw_delivered is None or raw_delivered < 0.0:
            _quarantine(source_file, batch_id, "negative_delivered_qty", raw_payload)
            continue

        delivered_kg = round(raw_delivered * unit_factor, 2)
        if delivered_kg > harvested_kg:
            _quarantine(source_file, batch_id, "delivered_exceeds_harvested", raw_payload)
            continue

        lead_time_hours = _parse_finite_float(row.get("lead_time_hours"))
        selling_price_idr = _parse_finite_float(row.get("selling_price_idr"))
        logistics_cost_idr = _parse_finite_float(row.get("logistics_cost_idr"))
        if (
            lead_time_hours is None
            or lead_time_hours <= 0.0
            or selling_price_idr is None
            or selling_price_idr <= 0.0
            or logistics_cost_idr is None
            or logistics_cost_idr < 0.0
        ):
            _quarantine(source_file, batch_id, "invalid_financial_values", raw_payload)
            continue

        lead_time_hours = round(lead_time_hours, 2)
        selling_price_idr = round(selling_price_idr, 2)
        logistics_cost_idr = round(logistics_cost_idr, 2)

        # Step F: Compute shrinkage and financial KPI metrics (2 decimal precision)
        shrinkage_kg = round(harvested_kg - delivered_kg, 2)
        shrinkage_rate_pct = round((shrinkage_kg / harvested_kg) * 100.0, 2)
        gross_revenue_idr = round(delivered_kg * selling_price_idr, 2)
        net_margin_idr = round(gross_revenue_idr - logistics_cost_idr, 2)

        clean_rows.append(
            {
                "batch_id": batch_id,
                "harvest_date_key": harvest_date_key,
                "region_id": region_id,
                "commodity_id": commodity_id,
                "supplier_id": supplier_id,
                "quality_grade": quality_grade,
                "harvested_kg": harvested_kg,
                "delivered_kg": delivered_kg,
                "shrinkage_kg": shrinkage_kg,
                "shrinkage_rate_pct": shrinkage_rate_pct,
                "lead_time_hours": lead_time_hours,
                "selling_price_idr": selling_price_idr,
                "gross_revenue_idr": gross_revenue_idr,
                "logistics_cost_idr": logistics_cost_idr,
                "net_margin_idr": net_margin_idr,
            }
        )

    clean_df = pd.DataFrame(clean_rows, columns=list(CLEAN_HARVEST_COLUMNS))
    result = HarvestTransformResult(
        clean_df=clean_df,
        quarantine_records=quarantine_records,
        raw_rows_extracted=raw_rows_extracted,
        duplicate_rows_removed=duplicate_rows_removed,
        quarantined_rows=len(quarantine_records),
        clean_rows_count=len(clean_rows),
        quarantine_breakdown=dict(sorted(quarantine_breakdown.items())),
    )

    logger.info(
        "Harvest transform summary: raw=%d, clean=%d, duplicates_removed=%d, quarantined=%d (%s)",
        result.raw_rows_extracted,
        result.clean_rows_count,
        result.duplicate_rows_removed,
        result.quarantined_rows,
        result.quarantine_breakdown,
    )
    return result


def transform_weather_data(
    raw_weather_df: pd.DataFrame,
    valid_date_keys: set[int],
) -> pd.DataFrame:
    """Clean and normalize raw Open-Meteo daily records for `fact_daily_weather`."""
    if raw_weather_df.empty:
        return pd.DataFrame(columns=list(CLEAN_WEATHER_COLUMNS))

    normalized_rows: list[dict[str, Any]] = []
    for row in raw_weather_df.to_dict(orient="records"):
        parsed_date = parse_harvest_date(row.get("weather_date"))
        if parsed_date is None or parsed_date[1] not in valid_date_keys:
            continue
        date_key = parsed_date[1]

        region_id_raw = row.get("region_id")
        if region_id_raw is None or pd.isna(region_id_raw):
            continue
        region_id = int(region_id_raw)

        temp_val = _parse_finite_float(row.get("temp_mean_c"))
        if temp_val is None:
            continue
        temp_mean_c = round(temp_val, 2)

        rain_val = _parse_finite_float(row.get("rainfall_mm"))
        rainfall_mm = round(max(0.0, rain_val if rain_val is not None else 0.0), 2)

        hum_val = _parse_finite_float(row.get("humidity_pct"))
        if hum_val is not None and 0.0 <= hum_val <= 100.0:
            humidity_pct: float | None = round(hum_val, 2)
        else:
            humidity_pct = None

        weather_condition = map_wmo_weather_code(row.get("weather_code"))

        normalized_rows.append(
            {
                "date_key": date_key,
                "region_id": region_id,
                "rainfall_mm": rainfall_mm,
                "temp_mean_c": temp_mean_c,
                "humidity_pct": humidity_pct,
                "weather_condition": weather_condition,
            }
        )

    weather_df = pd.DataFrame(normalized_rows, columns=list(CLEAN_WEATHER_COLUMNS))
    if not weather_df.empty:
        weather_df = weather_df.drop_duplicates(
            subset=["date_key", "region_id"], keep="last"
        ).reset_index(drop=True)

    logger.info(
        "Weather transform summary: %d clean daily observations ready for load.",
        len(weather_df),
    )
    return weather_df
