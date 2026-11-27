"""Live Neon PostgreSQL Star Schema initializer and idempotent dimension seeder.

Executes `sql/01_schema.sql` using psycopg v3 with `prepare_threshold=None` for
full compatibility with Neon PostgreSQL `-pooler` (PgBouncer transaction mode),
seeds the 4 dimension tables using `ON CONFLICT DO UPDATE`, supports `--dry-run`
offline validation, and audits the live schema and row counts after execution.
"""

from __future__ import annotations

import argparse
import re
import sys
from datetime import date, timedelta
from pathlib import Path
from typing import Any

import psycopg

# Support direct execution via `python etl/init_db.py`
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from etl.config import (  # noqa: E402
    DIM_DATE_END,
    DIM_DATE_START,
    EXPECTED_DIM_DATE_COUNT,
    EXPECTED_INDEXES,
    EXPECTED_TABLES,
    MASTER_COMMODITIES,
    MASTER_REGIONS,
    MASTER_SUPPLIERS,
    SCHEMA_SQL_FILE,
    get_app_env,
    get_database_url,
    mask_database_url,
)

INDONESIAN_MONTH_NAMES: dict[int, str] = {
    1: "Januari",
    2: "Februari",
    3: "Maret",
    4: "April",
    5: "Mei",
    6: "Juni",
    7: "Juli",
    8: "Agustus",
    9: "September",
    10: "Oktober",
    11: "November",
    12: "Desember",
}

# Indonesian Java climatology: Nov-Apr = Hujan, May-Oct = Kemarau
RAINY_MONTHS: frozenset[int] = frozenset({11, 12, 1, 2, 3, 4})


def generate_dim_date_rows(
    start_iso: str = DIM_DATE_START,
    end_iso: str = DIM_DATE_END,
) -> list[tuple[Any, ...]]:
    """Build deterministic daily calendar records for dim_date."""
    start_dt = date.fromisoformat(start_iso)
    end_dt = date.fromisoformat(end_iso)
    if end_dt < start_dt:
        raise ValueError("dim_date end date must be on or after start date.")

    rows: list[tuple[Any, ...]] = []
    current = start_dt
    while current <= end_dt:
        date_key = int(current.strftime("%Y%m%d"))
        quarter = ((current.month - 1) // 3) + 1
        week_of_year = int(current.isocalendar().week)
        day_of_week = int(current.isoweekday())
        season_type = "Hujan" if current.month in RAINY_MONTHS else "Kemarau"

        rows.append(
            (
                date_key,
                current,
                current.year,
                quarter,
                current.month,
                INDONESIAN_MONTH_NAMES[current.month],
                week_of_year,
                day_of_week,
                season_type,
            )
        )
        current += timedelta(days=1)

    return rows


def parse_ddl_statements(sql_text: str) -> list[str]:
    """Strip full-line SQL comments and split DDL text into executable statements."""
    cleaned_lines: list[str] = []
    for line in sql_text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        cleaned_lines.append(line)

    cleaned_sql = "\n".join(cleaned_lines)
    statements = [stmt.strip() for stmt in cleaned_sql.split(";") if stmt.strip()]
    return statements


def validate_schema_sql(schema_path: Path = SCHEMA_SQL_FILE) -> list[str]:
    """Validate DDL file structure, syntax invariants, tables, and indexes."""
    if not schema_path.exists():
        raise FileNotFoundError(f"Schema SQL file not found: {schema_path}")

    sql_text = schema_path.read_text(encoding="utf-8")
    statements = parse_ddl_statements(sql_text)
    if not statements:
        raise ValueError(f"Schema SQL file contains no executable statements: {schema_path}")

    # Validate balanced parentheses across every statement
    for idx, stmt in enumerate(statements, start=1):
        if stmt.count("(") != stmt.count(")"):
            raise ValueError(f"Unbalanced parentheses in DDL statement #{idx}.")

    found_tables = set(
        re.findall(
            r"CREATE\s+TABLE\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z_][a-zA-Z0-9_]*)",
            sql_text,
            flags=re.IGNORECASE,
        )
    )
    missing_tables = [t for t in EXPECTED_TABLES if t not in found_tables]
    if missing_tables:
        raise ValueError(f"Missing expected CREATE TABLE definitions: {missing_tables}")

    found_indexes = set(
        re.findall(
            r"CREATE\s+INDEX\s+IF\s+NOT\s+EXISTS\s+([a-zA-Z_][a-zA-Z0-9_]*)",
            sql_text,
            flags=re.IGNORECASE,
        )
    )
    missing_indexes = [i for i in EXPECTED_INDEXES if i not in found_indexes]
    if missing_indexes:
        raise ValueError(f"Missing expected CREATE INDEX definitions: {missing_indexes}")

    return statements


def validate_dimension_payloads(dim_date_rows: list[tuple[Any, ...]]) -> None:
    """Run strict in-memory integrity checks on all 4 dimension datasets."""
    if len(dim_date_rows) != EXPECTED_DIM_DATE_COUNT:
        raise ValueError(
            f"Expected {EXPECTED_DIM_DATE_COUNT} dim_date rows, got {len(dim_date_rows)}."
        )
    date_keys = {r[0] for r in dim_date_rows}
    if len(date_keys) != len(dim_date_rows):
        raise ValueError("Duplicate date_key detected in dim_date payload.")

    region_codes = {r.region_code for r in MASTER_REGIONS}
    if len(region_codes) != len(MASTER_REGIONS) or len(MASTER_REGIONS) != 6:
        raise ValueError("MASTER_REGIONS must contain exactly 6 unique region codes.")
    for r in MASTER_REGIONS:
        if not (-90 <= r.latitude <= 90 and -180 <= r.longitude <= 180):
            raise ValueError(f"Invalid coordinates for region {r.region_code}.")
        if r.elevation_m < 0:
            raise ValueError(f"Invalid elevation for region {r.region_code}.")

    commodity_codes = {c.commodity_code for c in MASTER_COMMODITIES}
    if len(commodity_codes) != len(MASTER_COMMODITIES) or len(MASTER_COMMODITIES) != 5:
        raise ValueError("MASTER_COMMODITIES must contain exactly 5 unique commodity codes.")
    for c in MASTER_COMMODITIES:
        if c.shelf_life_days <= 0 or c.base_price_idr <= 0 or c.target_shrinkage_pct < 0:
            raise ValueError(f"Invalid numeric attribute for commodity {c.commodity_code}.")

    supplier_codes = {s.supplier_code for s in MASTER_SUPPLIERS}
    if len(supplier_codes) != len(MASTER_SUPPLIERS) or len(MASTER_SUPPLIERS) != 18:
        raise ValueError("MASTER_SUPPLIERS must contain exactly 18 unique supplier codes.")
    for s in MASTER_SUPPLIERS:
        if s.region_code not in region_codes:
            raise ValueError(
                f"Supplier {s.supplier_code} references unknown region {s.region_code}."
            )
        if s.farm_area_ha <= 0:
            raise ValueError(f"Invalid farm_area_ha for supplier {s.supplier_code}.")


def run_dry_run() -> int:
    """Validate SQL schema and in-memory dimension payloads without DB connection."""
    statements = validate_schema_sql(SCHEMA_SQL_FILE)
    dim_date_rows = generate_dim_date_rows()
    validate_dimension_payloads(dim_date_rows)

    db_url = get_database_url(required=False)
    print("[AGROCHAIN][DRY-RUN] Validation PASS.")
    print(f"  APP_ENV          : {get_app_env()}")
    print(f"  Target DB (mask) : {mask_database_url(db_url)}")
    print(f"  Schema File      : {SCHEMA_SQL_FILE}")
    print(f"  DDL Statements   : {len(statements)} (8 tables, {len(EXPECTED_INDEXES)} indexes verified)")
    print("  Dimension Payloads Verified In Memory:")
    print(f"    - dim_date      : {len(dim_date_rows)} rows ({DIM_DATE_START} to {DIM_DATE_END})")
    print(f"    - dim_region    : {len(MASTER_REGIONS)} rows")
    print(f"    - dim_commodity : {len(MASTER_COMMODITIES)} rows")
    print(f"    - dim_supplier  : {len(MASTER_SUPPLIERS)} rows")
    return 0


def seed_dimensions(cur: psycopg.Cursor[Any], dim_date_rows: list[tuple[Any, ...]]) -> None:
    """Idempotently upsert all 4 dimension tables using ON CONFLICT DO UPDATE."""
    cur.executemany(
        """
        INSERT INTO dim_date (
            date_key, full_date, year, quarter, month,
            month_name, week_of_year, day_of_week, season_type
        )
        VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s)
        ON CONFLICT (date_key) DO UPDATE SET
            full_date = EXCLUDED.full_date,
            year = EXCLUDED.year,
            quarter = EXCLUDED.quarter,
            month = EXCLUDED.month,
            month_name = EXCLUDED.month_name,
            week_of_year = EXCLUDED.week_of_year,
            day_of_week = EXCLUDED.day_of_week,
            season_type = EXCLUDED.season_type
        """,
        dim_date_rows,
    )

    cur.executemany(
        """
        INSERT INTO dim_region (
            region_code, region_name, province, latitude, longitude, elevation_m
        )
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (region_code) DO UPDATE SET
            region_name = EXCLUDED.region_name,
            province = EXCLUDED.province,
            latitude = EXCLUDED.latitude,
            longitude = EXCLUDED.longitude,
            elevation_m = EXCLUDED.elevation_m
        """,
        [
            (
                r.region_code,
                r.region_name,
                r.province,
                r.latitude,
                r.longitude,
                r.elevation_m,
            )
            for r in MASTER_REGIONS
        ],
    )

    cur.executemany(
        """
        INSERT INTO dim_commodity (
            commodity_code, commodity_name, category,
            shelf_life_days, target_shrinkage_pct, base_price_idr
        )
        VALUES (%s, %s, %s, %s, %s, %s)
        ON CONFLICT (commodity_code) DO UPDATE SET
            commodity_name = EXCLUDED.commodity_name,
            category = EXCLUDED.category,
            shelf_life_days = EXCLUDED.shelf_life_days,
            target_shrinkage_pct = EXCLUDED.target_shrinkage_pct,
            base_price_idr = EXCLUDED.base_price_idr
        """,
        [
            (
                c.commodity_code,
                c.commodity_name,
                c.category,
                c.shelf_life_days,
                c.target_shrinkage_pct,
                c.base_price_idr,
            )
            for c in MASTER_COMMODITIES
        ],
    )

    cur.execute("SELECT region_code, region_id FROM dim_region")
    region_id_map: dict[str, int] = {row[0]: int(row[1]) for row in cur.fetchall()}

    cur.executemany(
        """
        INSERT INTO dim_supplier (
            supplier_code, supplier_name, region_id, farm_area_ha, certification_status
        )
        VALUES (%s, %s, %s, %s, %s)
        ON CONFLICT (supplier_code) DO UPDATE SET
            supplier_name = EXCLUDED.supplier_name,
            region_id = EXCLUDED.region_id,
            farm_area_ha = EXCLUDED.farm_area_ha,
            certification_status = EXCLUDED.certification_status
        """,
        [
            (
                s.supplier_code,
                s.supplier_name,
                region_id_map[s.region_code],
                s.farm_area_ha,
                s.certification_status,
            )
            for s in MASTER_SUPPLIERS
        ],
    )


def verify_live_database(cur: psycopg.Cursor[Any]) -> dict[str, Any]:
    """Audit live public schema tables, B-Tree indexes, and dimension row counts."""
    cur.execute(
        """
        SELECT table_name
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
        ORDER BY table_name
        """
    )
    existing_tables = [row[0] for row in cur.fetchall()]

    cur.execute(
        """
        SELECT indexname
        FROM pg_indexes
        WHERE schemaname = 'public'
        ORDER BY indexname
        """
    )
    existing_indexes = [row[0] for row in cur.fetchall()]

    dimension_counts: dict[str, int] = {}
    for tbl in ("dim_date", "dim_region", "dim_commodity", "dim_supplier"):
        cur.execute(f"SELECT COUNT(*) FROM {tbl}")
        dimension_counts[tbl] = int(cur.fetchone()[0])

    missing_tables = [t for t in EXPECTED_TABLES if t not in existing_tables]
    missing_indexes = [i for i in EXPECTED_INDEXES if i not in existing_indexes]

    if missing_tables:
        raise RuntimeError(f"Live verification failed. Missing tables: {missing_tables}")
    if missing_indexes:
        raise RuntimeError(f"Live verification failed. Missing indexes: {missing_indexes}")

    expected_counts = {
        "dim_date": EXPECTED_DIM_DATE_COUNT,
        "dim_region": len(MASTER_REGIONS),
        "dim_commodity": len(MASTER_COMMODITIES),
        "dim_supplier": len(MASTER_SUPPLIERS),
    }
    for tbl, expected_cnt in expected_counts.items():
        if dimension_counts[tbl] != expected_cnt:
            raise RuntimeError(
                f"Live verification failed for {tbl}: expected {expected_cnt} rows, "
                f"found {dimension_counts[tbl]}."
            )

    return {
        "tables": existing_tables,
        "indexes_verified": len(EXPECTED_INDEXES),
        "dimension_counts": dimension_counts,
    }


def run_live_init() -> int:
    """Execute DDL and idempotent dimension seeding against live Neon PostgreSQL."""
    statements = validate_schema_sql(SCHEMA_SQL_FILE)
    dim_date_rows = generate_dim_date_rows()
    validate_dimension_payloads(dim_date_rows)

    db_url = get_database_url(required=True)
    assert db_url is not None

    print("[AGROCHAIN][LIVE] Connecting to Neon PostgreSQL...")
    print(f"  APP_ENV          : {get_app_env()}")
    print(f"  Target DB (mask) : {mask_database_url(db_url)}")

    # `prepare_threshold=None` disables server-side prepared statements for
    # full compatibility with Neon `-pooler` (PgBouncer transaction pooling).
    with psycopg.connect(db_url, prepare_threshold=None) as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                for stmt in statements:
                    cur.execute(stmt)
                seed_dimensions(cur, dim_date_rows)

        with conn.cursor() as cur:
            audit = verify_live_database(cur)

    print("[AGROCHAIN][LIVE] Schema DDL & idempotent dimension seeding completed.")
    print(f"  Verified Public Tables ({len(audit['tables'])}):")
    for tbl in audit["tables"]:
        print(f"    - {tbl}")
    print(f"  Verified Custom B-Tree Indexes : {audit['indexes_verified']}")
    print("  Verified Dimension Row Counts:")
    for tbl, cnt in audit["dimension_counts"].items():
        print(f"    - {tbl:<16}: {cnt}")
    return 0


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description="Initialize AgroChain Star Schema DDL and seed dimensions in Neon PostgreSQL."
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Validate SQL schema and dimension payloads locally without connecting to Neon.",
    )
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if args.dry_run:
        return run_dry_run()
    return run_live_init()


if __name__ == "__main__":
    raise SystemExit(main())
