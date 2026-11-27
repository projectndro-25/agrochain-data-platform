"""End-to-end AgroChain ETL pipeline CLI orchestrator.

Coordinates multi-source extraction (raw harvest CSVs + live Open-Meteo Archive
API), transformation & quarantine routing, idempotent Neon PostgreSQL upserts,
and execution audit logging in `etl_pipeline_runs`.
"""

from __future__ import annotations

import argparse
import json
import logging
import sys
import time
import uuid
from datetime import datetime, timezone
from pathlib import Path
from typing import Any

# Support direct execution via `python etl/run_pipeline.py`
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from etl.config import (  # noqa: E402
    RAW_DATA_DIR,
    get_app_env,
    get_database_url,
    get_open_meteo_base_url,
    mask_database_url,
)
from etl.extract import (  # noqa: E402
    extract_open_meteo_weather,
    extract_raw_harvest_csvs,
)
from etl.load import (  # noqa: E402
    fetch_dimension_lookups,
    finish_pipeline_run,
    get_connection,
    insert_quarantine_logs,
    start_pipeline_run,
    upsert_harvest_facts,
    upsert_weather_facts,
)
from etl.transform import (  # noqa: E402
    transform_harvest_data,
    transform_weather_data,
)

DEFAULT_START_DATE = "2025-11-01"
DEFAULT_END_DATE = "2026-10-31"

logger = logging.getLogger("agrochain.etl")


def configure_logging() -> None:
    """Configure clean structured console logging without emojis."""
    logging.basicConfig(
        level=logging.INFO,
        format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
        datefmt="%Y-%m-%d %H:%M:%S",
    )


def generate_run_id() -> str:
    """Build deterministic-format unique pipeline run identifier (<= 40 chars)."""
    now_utc = datetime.now(timezone.utc)
    return f"RUN-{now_utc.strftime('%Y%m%d-%H%M%S')}-{uuid.uuid4().hex[:6]}"


def run_etl_pipeline(
    trigger_source: str = "manual",
    start_date: str = DEFAULT_START_DATE,
    end_date: str = DEFAULT_END_DATE,
) -> dict[str, Any]:
    """Execute the full Extract-Transform-Load pipeline against live Neon DB."""
    run_id = generate_run_id()
    perf_start = time.perf_counter()

    masked_db = mask_database_url(get_database_url(required=True))
    open_meteo_url = get_open_meteo_base_url()
    logger.info(
        "Starting AgroChain ETL run %s | env=%s | trigger=%s | weather_range=%s..%s | target=%s",
        run_id,
        get_app_env(),
        trigger_source,
        start_date,
        end_date,
        masked_db,
    )

    stats: dict[str, Any] = {
        "run_id": run_id,
        "status": "RUNNING",
        "raw_rows_extracted": 0,
        "clean_rows_loaded": 0,
        "quarantined_rows": 0,
        "duplicate_rows_removed": 0,
        "api_records_fetched": 0,
        "duration_seconds": 0.0,
        "notes": None,
    }

    with get_connection() as conn:
        start_pipeline_run(conn, run_id=run_id, trigger_source=trigger_source)

        try:
            dim_lookups = fetch_dimension_lookups(conn)

            # 1. EXTRACT
            raw_harvest_df = extract_raw_harvest_csvs(RAW_DATA_DIR)
            raw_weather_df = extract_open_meteo_weather(
                regions=dim_lookups["region_records"],
                start_date=start_date,
                end_date=end_date,
                base_url=open_meteo_url,
            )

            # 2. TRANSFORM
            harvest_result = transform_harvest_data(raw_harvest_df, dim_lookups)
            weather_df = transform_weather_data(
                raw_weather_df,
                valid_date_keys=dim_lookups["valid_date_keys"],
            )

            # 3. LOAD (Idempotent Fact Upserts + Quarantine Governance)
            clean_loaded = upsert_harvest_facts(conn, harvest_result.clean_df)
            weather_loaded = upsert_weather_facts(conn, weather_df)
            quarantined_inserted = insert_quarantine_logs(
                conn,
                run_id=run_id,
                quarantine_records=harvest_result.quarantine_records,
            )

            duration_seconds = round(time.perf_counter() - perf_start, 2)
            notes = (
                f"weather_range={start_date}..{end_date}; "
                f"quarantine_breakdown={json.dumps(harvest_result.quarantine_breakdown, sort_keys=True)}"
            )

            stats.update(
                {
                    "status": "SUCCESS",
                    "raw_rows_extracted": harvest_result.raw_rows_extracted,
                    "clean_rows_loaded": clean_loaded,
                    "quarantined_rows": quarantined_inserted,
                    "duplicate_rows_removed": harvest_result.duplicate_rows_removed,
                    "api_records_fetched": weather_loaded,
                    "duration_seconds": duration_seconds,
                    "notes": notes,
                }
            )
            finish_pipeline_run(conn, run_id=run_id, stats=stats)

            logger.info(
                "ETL run %s completed [SUCCESS] | raw=%d | clean=%d | duplicates=%d | "
                "quarantined=%d | weather=%d | duration=%.2fs",
                run_id,
                stats["raw_rows_extracted"],
                stats["clean_rows_loaded"],
                stats["duplicate_rows_removed"],
                stats["quarantined_rows"],
                stats["api_records_fetched"],
                stats["duration_seconds"],
            )
            return stats

        except Exception as exc:
            duration_seconds = round(time.perf_counter() - perf_start, 2)
            error_msg = f"{type(exc).__name__}: {exc}"
            stats.update(
                {
                    "status": "FAILED",
                    "duration_seconds": duration_seconds,
                    "notes": error_msg[:1000],
                }
            )
            logger.error("ETL run %s failed after %.2fs: %s", run_id, duration_seconds, error_msg)
            try:
                if conn.closed:
                    with get_connection() as err_conn:
                        finish_pipeline_run(err_conn, run_id=run_id, stats=stats)
                else:
                    finish_pipeline_run(conn, run_id=run_id, stats=stats)
            except Exception as audit_exc:
                logger.error(
                    "Unable to persist FAILED status for run %s: %s",
                    run_id,
                    audit_exc,
                )
            raise


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Run the AgroChain multi-source ETL pipeline into Neon PostgreSQL."
    )
    parser.add_argument(
        "--trigger-source",
        default="manual",
        help="Execution origin recorded in etl_pipeline_runs (e.g., manual, github_actions).",
    )
    parser.add_argument(
        "--start-date",
        default=DEFAULT_START_DATE,
        help="Open-Meteo weather start date in YYYY-MM-DD format.",
    )
    parser.add_argument(
        "--end-date",
        default=DEFAULT_END_DATE,
        help="Open-Meteo weather end date in YYYY-MM-DD format.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    configure_logging()
    args = parse_args(argv)
    run_etl_pipeline(
        trigger_source=args.trigger_source,
        start_date=args.start_date,
        end_date=args.end_date,
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
