"""Live Neon PostgreSQL Analytical Views deployer and reconciliation auditor.

Applies `sql/02_analytical_views.sql` via psycopg v3 (`prepare_threshold=None`)
for full Neon `-pooler` compatibility, enforces 0.00 mathematical reconciliation
deltas across all aggregate views against `fact_harvest_supply` and
`fact_daily_weather`, and validates live execution of all 6 curated queries in
`sql/03_business_insights.sql`.
"""

from __future__ import annotations

import sys
from decimal import Decimal
from pathlib import Path
from typing import Any

import psycopg

# Support direct execution via `python etl/apply_views.py`
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from etl.config import (  # noqa: E402
    SQL_DIR,
    get_app_env,
    get_database_url,
    mask_database_url,
)

VIEWS_SQL_FILE: Path = SQL_DIR / "02_analytical_views.sql"
INSIGHTS_SQL_FILE: Path = SQL_DIR / "03_business_insights.sql"

EXPECTED_VIEWS: tuple[str, ...] = (
    "vw_kpi_monthly",
    "vw_regional_performance",
    "vw_commodity_margin",
    "vw_weather_impact",
    "vw_shrinkage_anomalies",
)


def parse_sql_statements(sql_text: str) -> list[str]:
    """Strip full-line SQL comments and split script into executable statements."""
    cleaned_lines: list[str] = []
    for line in sql_text.splitlines():
        stripped = line.strip()
        if not stripped or stripped.startswith("--"):
            continue
        cleaned_lines.append(line)

    cleaned_sql = "\n".join(cleaned_lines)
    return [stmt.strip() for stmt in cleaned_sql.split(";") if stmt.strip()]


def _to_dec(val: Any) -> Decimal:
    """Normalize numeric DB scalar to quantized 2-decimal Decimal."""
    return Decimal(str(val or "0.00")).quantize(Decimal("0.01"))


def apply_and_verify_views() -> int:
    """Execute 02_analytical_views.sql, reconcile totals, and verify 6 insights."""
    if not VIEWS_SQL_FILE.exists():
        raise FileNotFoundError(f"Views SQL file not found: {VIEWS_SQL_FILE}")
    if not INSIGHTS_SQL_FILE.exists():
        raise FileNotFoundError(f"Business insights SQL file not found: {INSIGHTS_SQL_FILE}")

    view_statements = parse_sql_statements(VIEWS_SQL_FILE.read_text(encoding="utf-8"))
    insight_statements = parse_sql_statements(INSIGHTS_SQL_FILE.read_text(encoding="utf-8"))

    if len(view_statements) != len(EXPECTED_VIEWS):
        raise ValueError(
            f"Expected {len(EXPECTED_VIEWS)} CREATE VIEW statements, found {len(view_statements)}."
        )
    if len(insight_statements) != 6:
        raise ValueError(
            f"Expected 6 curated insight queries, found {len(insight_statements)}."
        )

    db_url = get_database_url(required=True)
    assert db_url is not None

    print("[AGROCHAIN][VIEWS] Connecting to Neon PostgreSQL...")
    print(f"  APP_ENV          : {get_app_env()}")
    print(f"  Target DB (mask) : {mask_database_url(db_url)}")

    with psycopg.connect(db_url, prepare_threshold=None) as conn:
        with conn.transaction():
            with conn.cursor() as cur:
                for stmt in view_statements:
                    cur.execute(stmt)

        with conn.cursor() as cur:
            # 1. Verify all 5 views exist in public schema
            cur.execute(
                """
                SELECT table_name
                FROM information_schema.views
                WHERE table_schema = 'public'
                ORDER BY table_name
                """
            )
            existing_views = [r[0] for r in cur.fetchall()]
            missing_views = [v for v in EXPECTED_VIEWS if v not in existing_views]
            if missing_views:
                raise RuntimeError(f"Missing expected SQL views: {missing_views}")

            # 2. Verify row counts per view
            view_counts: dict[str, int] = {}
            for v in EXPECTED_VIEWS:
                cur.execute(f"SELECT COUNT(*) FROM {v}")
                view_counts[v] = int(cur.fetchone()[0])

            if view_counts["vw_kpi_monthly"] != 12:
                raise RuntimeError(f"Expected 12 rows in vw_kpi_monthly, got {view_counts['vw_kpi_monthly']}")
            if view_counts["vw_regional_performance"] != 6:
                raise RuntimeError(f"Expected 6 rows in vw_regional_performance, got {view_counts['vw_regional_performance']}")
            if view_counts["vw_commodity_margin"] != 5:
                raise RuntimeError(f"Expected 5 rows in vw_commodity_margin, got {view_counts['vw_commodity_margin']}")
            if view_counts["vw_weather_impact"] <= 0:
                raise RuntimeError("vw_weather_impact returned 0 rows.")
            if view_counts["vw_shrinkage_anomalies"] <= 0:
                raise RuntimeError("vw_shrinkage_anomalies returned 0 rows.")

            # 3. Strict Mathematical Reconciliation (0.00 tolerance — anti-fan-out proof)
            cur.execute(
                "SELECT ROUND(SUM(harvested_kg), 2), ROUND(SUM(net_margin_idr), 2) FROM fact_harvest_supply"
            )
            base_h_raw, base_m_raw = cur.fetchone()
            base_harvest = _to_dec(base_h_raw)
            base_margin = _to_dec(base_m_raw)

            cur.execute("SELECT ROUND(SUM(rainfall_mm), 2) FROM fact_daily_weather")
            base_rain = _to_dec(cur.fetchone()[0])

            reconciliation: dict[str, dict[str, Decimal]] = {}
            for view_name in ("vw_kpi_monthly", "vw_regional_performance", "vw_commodity_margin"):
                cur.execute(
                    f"SELECT ROUND(SUM(total_harvested_kg), 2), ROUND(SUM(total_net_margin_idr), 2) FROM {view_name}"
                )
                vh_raw, vm_raw = cur.fetchone()
                vh = _to_dec(vh_raw)
                vm = _to_dec(vm_raw)
                dh = vh - base_harvest
                dm = vm - base_margin
                reconciliation[view_name] = {
                    "harvest_kg": vh,
                    "harvest_delta": dh,
                    "margin_idr": vm,
                    "margin_delta": dm,
                }
                if dh != Decimal("0.00") or dm != Decimal("0.00"):
                    raise RuntimeError(
                        f"Reconciliation failure in {view_name}: "
                        f"harvest_delta={dh}, margin_delta={dm}"
                    )

            cur.execute("SELECT ROUND(SUM(total_rainfall_mm), 2) FROM vw_regional_performance")
            view_rain = _to_dec(cur.fetchone()[0])
            rain_delta = view_rain - base_rain
            if rain_delta != Decimal("0.00"):
                raise RuntimeError(
                    f"Weather fan-out detected in vw_regional_performance: rain_delta={rain_delta}"
                )

            # 4. Execute all 6 curated queries from 03_business_insights.sql
            insight_row_counts: list[tuple[int, int]] = []
            for idx, q_sql in enumerate(insight_statements, start=1):
                cur.execute(q_sql)
                q_rows = cur.fetchall()
                if not q_rows:
                    raise RuntimeError(f"Curated business insight Q{idx} returned 0 rows.")
                insight_row_counts.append((idx, len(q_rows)))

            # 5. Extract headline business insights for live audit log
            cur.execute(
                """
                SELECT region_code, region_name, total_net_margin_idr, weighted_shrinkage_pct
                FROM vw_regional_performance
                ORDER BY margin_rank
                LIMIT 1
                """
            )
            top_region = cur.fetchone()

            cur.execute(
                """
                SELECT commodity_code, commodity_name, weighted_shrinkage_pct, target_shrinkage_pct, risk_status
                FROM vw_commodity_margin
                ORDER BY shrinkage_variance_pct DESC
                LIMIT 1
                """
            )
            highest_risk_comm = cur.fetchone()

            cur.execute(
                """
                SELECT season_type,
                       ROUND((SUM(total_shrinkage_kg) / NULLIF(SUM(total_harvested_kg), 0)) * 100.0, 2) AS weighted_shrinkage_pct,
                       ROUND(SUM(total_net_margin_idr), 2) AS total_margin
                FROM vw_kpi_monthly
                GROUP BY season_type
                ORDER BY season_type
                """
            )
            seasonal_stats = cur.fetchall()

            cur.execute(
                """
                SELECT COUNT(*), ROUND(SUM(estimated_loss_idr), 2)
                FROM vw_shrinkage_anomalies
                """
            )
            anomaly_cnt, total_est_loss = cur.fetchone()

    print("[AGROCHAIN][VIEWS] All 5 Analytical SQL Views deployed & reconciled.")
    print("  View Row Counts:")
    for v, cnt in view_counts.items():
        print(f"    - {v:<26}: {cnt}")
    print("  Mathematical Reconciliation (Zero Fan-Out Audit):")
    print(f"    - Base fact_harvest_supply : harvested_kg={base_harvest}, net_margin_idr={base_margin}")
    for view_name, rec in reconciliation.items():
        print(
            f"    - {view_name:<24} : harvested_kg={rec['harvest_kg']} (delta={rec['harvest_delta']}), "
            f"net_margin_idr={rec['margin_idr']} (delta={rec['margin_delta']})"
        )
    print(
        f"    - Weather Rainfall Audit   : fact_daily_weather={base_rain} mm vs "
        f"vw_regional_performance={view_rain} mm (delta={rain_delta})"
    )
    print("  Curated Business Insights (03_business_insights.sql) Live Execution:")
    for idx, cnt in insight_row_counts:
        print(f"    - Q{idx}: PASS ({cnt} rows)")
    print("  Headline Live Business Insights:")
    print(
        f"    - Top Region (Margin)     : {top_region[0]} ({top_region[1]}) | "
        f"margin={top_region[2]} IDR | shrinkage={top_region[3]}%"
    )
    print(
        f"    - Highest Risk Commodity  : {highest_risk_comm[0]} ({highest_risk_comm[1]}) | "
        f"actual={highest_risk_comm[2]}% vs target={highest_risk_comm[3]}% ({highest_risk_comm[4]})"
    )
    for season_row in seasonal_stats:
        print(
            f"    - Season {season_row[0]:<16} : weighted_shrinkage={season_row[1]}% | "
            f"net_margin={season_row[2]} IDR"
        )
    print(
        f"    - Shrinkage Anomalies     : {anomaly_cnt} supplier-commodity pairs | "
        f"estimated_loss={total_est_loss} IDR"
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(apply_and_verify_views())
