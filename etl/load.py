"""Neon PostgreSQL loading & ETL governance persistence layer.

All connections use `psycopg.connect(db_url, prepare_threshold=None)` for full
compatibility with Neon `-pooler` (PgBouncer transaction pooling mode).
"""

from __future__ import annotations

import logging
import math
from datetime import datetime, timezone
from typing import Any

import pandas as pd
import psycopg
from psycopg.types.json import Jsonb

from etl.config import get_database_url

logger = logging.getLogger(__name__)


def get_connection() -> psycopg.Connection[Any]:
    """Open a Neon `-pooler` compatible psycopg v3 connection."""
    db_url = get_database_url(required=True)
    assert db_url is not None
    return psycopg.connect(db_url, prepare_threshold=None)


def fetch_dimension_lookups(conn: psycopg.Connection[Any]) -> dict[str, Any]:
    """Load canonical dimension reference maps and region coordinates from Neon."""
    with conn.cursor() as cur:
        cur.execute(
            """
            SELECT region_id, region_code, region_name, latitude, longitude
            FROM dim_region
            ORDER BY region_id
            """
        )
        region_rows = cur.fetchall()
        regions_map: dict[str, int] = {}
        region_records: list[dict[str, Any]] = []
        for row in region_rows:
            r_id = int(row[0])
            r_code = str(row[1])
            regions_map[r_code] = r_id
            region_records.append(
                {
                    "region_id": r_id,
                    "region_code": r_code,
                    "region_name": str(row[2]),
                    "latitude": float(row[3]),
                    "longitude": float(row[4]),
                }
            )

        cur.execute("SELECT commodity_code, commodity_id FROM dim_commodity")
        commodities_map = {str(r[0]): int(r[1]) for r in cur.fetchall()}

        cur.execute("SELECT supplier_code, supplier_id FROM dim_supplier")
        suppliers_map = {str(r[0]): int(r[1]) for r in cur.fetchall()}

        cur.execute("SELECT date_key FROM dim_date")
        valid_date_keys = {int(r[0]) for r in cur.fetchall()}

    logger.info(
        "Loaded dimension lookups: regions=%d, commodities=%d, suppliers=%d, dates=%d.",
        len(regions_map),
        len(commodities_map),
        len(suppliers_map),
        len(valid_date_keys),
    )
    return {
        "regions": regions_map,
        "region_records": region_records,
        "commodities": commodities_map,
        "suppliers": suppliers_map,
        "valid_date_keys": valid_date_keys,
    }


def start_pipeline_run(
    conn: psycopg.Connection[Any],
    run_id: str,
    trigger_source: str = "manual",
) -> datetime:
    """Register a new pipeline execution record with status RUNNING."""
    started_at = datetime.now(timezone.utc)
    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute(
                """
                INSERT INTO etl_pipeline_runs (
                    run_id, started_at, status, trigger_source
                )
                VALUES (%s, %s, 'RUNNING', %s)
                """,
                (run_id, started_at, trigger_source),
            )
    logger.info("Registered pipeline run %s (trigger_source=%s).", run_id, trigger_source)
    return started_at


def finish_pipeline_run(
    conn: psycopg.Connection[Any],
    run_id: str,
    stats: dict[str, Any],
) -> None:
    """Finalize a pipeline execution record with outcome status and metrics."""
    finished_at = stats.get("finished_at") or datetime.now(timezone.utc)
    with conn.transaction():
        with conn.cursor() as cur:
            cur.execute(
                """
                UPDATE etl_pipeline_runs
                SET
                    finished_at = %s,
                    status = %s,
                    raw_rows_extracted = %s,
                    clean_rows_loaded = %s,
                    quarantined_rows = %s,
                    duplicate_rows_removed = %s,
                    api_records_fetched = %s,
                    duration_seconds = %s,
                    notes = %s
                WHERE run_id = %s
                """,
                (
                    finished_at,
                    str(stats["status"]),
                    int(stats.get("raw_rows_extracted", 0)),
                    int(stats.get("clean_rows_loaded", 0)),
                    int(stats.get("quarantined_rows", 0)),
                    int(stats.get("duplicate_rows_removed", 0)),
                    int(stats.get("api_records_fetched", 0)),
                    round(float(stats.get("duration_seconds", 0.0)), 2),
                    stats.get("notes"),
                    run_id,
                ),
            )
    logger.info(
        "Finalized pipeline run %s with status=%s (duration=%.2fs).",
        run_id,
        stats["status"],
        float(stats.get("duration_seconds", 0.0)),
    )


def _none_if_nan(value: Any) -> Any:
    """Convert pandas/float NaN to Python None for safe PostgreSQL binding."""
    if value is None:
        return None
    if isinstance(value, float) and math.isnan(value):
        return None
    if pd.isna(value):
        return None
    return value


def upsert_harvest_facts(
    conn: psycopg.Connection[Any],
    clean_df: pd.DataFrame,
) -> int:
    """Idempotently batch upsert clean harvest records into `fact_harvest_supply`."""
    if clean_df.empty:
        logger.warning("No clean harvest rows to upsert into fact_harvest_supply.")
        return 0

    rows = [
        (
            str(r["batch_id"]),
            int(r["harvest_date_key"]),
            int(r["region_id"]),
            int(r["commodity_id"]),
            int(r["supplier_id"]),
            str(r["quality_grade"]),
            float(r["harvested_kg"]),
            float(r["delivered_kg"]),
            float(r["shrinkage_kg"]),
            float(r["shrinkage_rate_pct"]),
            float(r["lead_time_hours"]),
            float(r["selling_price_idr"]),
            float(r["gross_revenue_idr"]),
            float(r["logistics_cost_idr"]),
            float(r["net_margin_idr"]),
        )
        for r in clean_df.to_dict(orient="records")
    ]

    sql = """
        INSERT INTO fact_harvest_supply (
            batch_id,
            harvest_date_key,
            region_id,
            commodity_id,
            supplier_id,
            quality_grade,
            harvested_kg,
            delivered_kg,
            shrinkage_kg,
            shrinkage_rate_pct,
            lead_time_hours,
            selling_price_idr,
            gross_revenue_idr,
            logistics_cost_idr,
            net_margin_idr,
            loaded_at
        )
        VALUES (
            %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s,
            %s, %s, %s, %s, %s,
            NOW()
        )
        ON CONFLICT (batch_id) DO UPDATE SET
            harvest_date_key = EXCLUDED.harvest_date_key,
            region_id = EXCLUDED.region_id,
            commodity_id = EXCLUDED.commodity_id,
            supplier_id = EXCLUDED.supplier_id,
            quality_grade = EXCLUDED.quality_grade,
            harvested_kg = EXCLUDED.harvested_kg,
            delivered_kg = EXCLUDED.delivered_kg,
            shrinkage_kg = EXCLUDED.shrinkage_kg,
            shrinkage_rate_pct = EXCLUDED.shrinkage_rate_pct,
            lead_time_hours = EXCLUDED.lead_time_hours,
            selling_price_idr = EXCLUDED.selling_price_idr,
            gross_revenue_idr = EXCLUDED.gross_revenue_idr,
            logistics_cost_idr = EXCLUDED.logistics_cost_idr,
            net_margin_idr = EXCLUDED.net_margin_idr,
            loaded_at = NOW()
    """

    with conn.transaction():
        with conn.cursor() as cur:
            cur.executemany(sql, rows)

    logger.info("Upserted %d rows into fact_harvest_supply.", len(rows))
    return len(rows)


def upsert_weather_facts(
    conn: psycopg.Connection[Any],
    weather_df: pd.DataFrame,
) -> int:
    """Idempotently batch upsert daily weather records into `fact_daily_weather`."""
    if weather_df.empty:
        logger.warning("No weather rows to upsert into fact_daily_weather.")
        return 0

    rows = [
        (
            int(r["date_key"]),
            int(r["region_id"]),
            float(r["rainfall_mm"]),
            float(r["temp_mean_c"]),
            (
                float(r["humidity_pct"])
                if _none_if_nan(r["humidity_pct"]) is not None
                else None
            ),
            str(r["weather_condition"]),
        )
        for r in weather_df.to_dict(orient="records")
    ]

    sql = """
        INSERT INTO fact_daily_weather (
            date_key,
            region_id,
            rainfall_mm,
            temp_mean_c,
            humidity_pct,
            weather_condition,
            fetched_at
        )
        VALUES (%s, %s, %s, %s, %s, %s, NOW())
        ON CONFLICT (date_key, region_id) DO UPDATE SET
            rainfall_mm = EXCLUDED.rainfall_mm,
            temp_mean_c = EXCLUDED.temp_mean_c,
            humidity_pct = EXCLUDED.humidity_pct,
            weather_condition = EXCLUDED.weather_condition,
            fetched_at = NOW()
    """

    with conn.transaction():
        with conn.cursor() as cur:
            cur.executemany(sql, rows)

    logger.info("Upserted %d rows into fact_daily_weather.", len(rows))
    return len(rows)


def insert_quarantine_logs(
    conn: psycopg.Connection[Any],
    run_id: str,
    quarantine_records: list[dict[str, Any]],
) -> int:
    """Persist rejected raw rows into `etl_quarantine_logs` with JSONB payloads."""
    if not quarantine_records:
        logger.info("No quarantine records to insert for run %s.", run_id)
        return 0

    rows = [
        (
            run_id,
            str(rec["source_file"]),
            rec.get("raw_batch_id"),
            str(rec["error_reason"]),
            Jsonb(rec["raw_payload_json"]),
        )
        for rec in quarantine_records
    ]

    sql = """
        INSERT INTO etl_quarantine_logs (
            run_id,
            source_file,
            raw_batch_id,
            error_reason,
            raw_payload_json,
            quarantined_at
        )
        VALUES (%s, %s, %s, %s, %s, NOW())
    """

    with conn.transaction():
        with conn.cursor() as cur:
            cur.executemany(sql, rows)

    logger.info(
        "Inserted %d rejected rows into etl_quarantine_logs for run %s.",
        len(rows),
        run_id,
    )
    return len(rows)
