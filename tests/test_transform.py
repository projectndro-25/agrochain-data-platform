"""Comprehensive offline unit tests for AgroChain ETL transformation logic.

Covers weight unit normalization, multi-format date parsing, dirty text casing,
quarantine-before-deduplication ordering for blank `batch_id`, exact duplicate
removal, all fatal quarantine defect classes, financial & shrinkage formulas,
and Open-Meteo weather code transformation without requiring DB connectivity.
"""

from __future__ import annotations

import pandas as pd
import pytest

from etl.transform import (
    map_wmo_weather_code,
    normalize_quality_grade,
    normalize_weight_unit,
    parse_harvest_date,
    transform_harvest_data,
    transform_weather_data,
)


@pytest.fixture()
def dim_lookups() -> dict:
    """Provide lightweight in-memory dimension lookup maps matching Phase 1 schema."""
    return {
        "regions": {
            "REG-LMB": 1,
            "REG-GRT": 2,
            "REG-DNG": 3,
            "REG-BRB": 4,
            "REG-BTU": 5,
            "REG-KRW": 6,
        },
        "commodities": {
            "KOP-ARB": 1,
            "KNT-GRN": 2,
            "CBM-KRT": 3,
            "BWG-MRH": 4,
            "BRS-PDW": 5,
        },
        "suppliers": {
            "SUP-LMB-01": 1,
            "SUP-GRT-02": 5,
            "SUP-KRW-02": 17,
        },
        "valid_date_keys": {
            20251114,
            20251115,
            20251120,
            20260710,
            20261031,
        },
    }


def _make_row(**overrides: str) -> dict[str, str]:
    """Construct a valid baseline raw harvest row with optional field overrides."""
    base = {
        "batch_id": "BCH-202511-0001",
        "harvest_date": "2025-11-14",
        "region_code": "REG-LMB",
        "commodity_code": "CBM-KRT",
        "supplier_code": "SUP-LMB-01",
        "quality_grade": "A",
        "harvested_qty": "1000.00",
        "delivered_qty": "920.00",
        "weight_unit": "kg",
        "lead_time_hours": "10.50",
        "selling_price_idr": "50000.00",
        "logistics_cost_idr": "2500000.00",
        "_source_file": "harvest_logs_2025_11.csv",
        "_raw_row_number": "1",
    }
    base.update(overrides)
    return base


def test_weight_unit_conversion_kg_kuintal_ton_and_aliases(dim_lookups: dict) -> None:
    """Verify kg/kilo/kuintal/ton aliases normalize harvested & delivered mass to kg."""
    assert normalize_weight_unit("kg") == 1.0
    assert normalize_weight_unit(" KG ") == 1.0
    assert normalize_weight_unit("kilo") == 1.0
    assert normalize_weight_unit("kilogram") == 1.0
    assert normalize_weight_unit("kuintal") == 100.0
    assert normalize_weight_unit("Kwintal") == 100.0
    assert normalize_weight_unit("kw") == 100.0
    assert normalize_weight_unit("q") == 100.0
    assert normalize_weight_unit("TON") == 1000.0
    assert normalize_weight_unit("mt") == 1000.0
    assert normalize_weight_unit("karung") is None

    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-U1", weight_unit="KG", harvested_qty="500.00", delivered_qty="475.00"),
            _make_row(batch_id="BCH-U2", weight_unit="kuintal", harvested_qty="12.5000", delivered_qty="11.7500"),
            _make_row(batch_id="BCH-U3", weight_unit="ton", harvested_qty="2.4000", delivered_qty="2.2800"),
            _make_row(batch_id="BCH-U4", weight_unit="kilo", harvested_qty="320.50", delivered_qty="300.50"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 4
    assert res.quarantined_rows == 0

    by_id = res.clean_df.set_index("batch_id")
    assert by_id.loc["BCH-U1", "harvested_kg"] == 500.00
    assert by_id.loc["BCH-U2", "harvested_kg"] == 1250.00
    assert by_id.loc["BCH-U2", "delivered_kg"] == 1175.00
    assert by_id.loc["BCH-U3", "harvested_kg"] == 2400.00
    assert by_id.loc["BCH-U3", "delivered_kg"] == 2280.00
    assert by_id.loc["BCH-U4", "harvested_kg"] == 320.50


def test_unknown_weight_unit_routed_to_quarantine(dim_lookups: dict) -> None:
    """Verify unsupported weight units are rejected to quarantine with reason."""
    df = pd.DataFrame([_make_row(batch_id="BCH-BADU", weight_unit="karung")])
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 0
    assert res.quarantined_rows == 1
    assert res.quarantine_records[0]["error_reason"] == "unknown_weight_unit"


def test_multi_format_date_parsing_and_whitespace(dim_lookups: dict) -> None:
    """Verify ISO, DD/MM/YYYY, DD-Mon-YYYY, DD-MM-YYYY, and padded spaces parse cleanly."""
    assert parse_harvest_date("2025-11-14")[1] == 20251114
    assert parse_harvest_date("14/11/2025")[1] == 20251114
    assert parse_harvest_date("14-Nov-2025")[1] == 20251114
    assert parse_harvest_date("  14-11-2025  ")[1] == 20251114
    assert parse_harvest_date("invalid-date") is None

    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-D1", harvest_date="  2025-11-14 "),
            _make_row(batch_id="BCH-D2", harvest_date=" 15/11/2025  "),
            _make_row(batch_id="BCH-D3", harvest_date="20-Nov-2025"),
            _make_row(batch_id="BCH-D4", harvest_date="31/02/2026"),
            _make_row(batch_id="BCH-D5", harvest_date="2024-01-01"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 3
    assert res.quarantined_rows == 2
    assert res.quarantine_breakdown == {"invalid_date": 2}
    assert list(res.clean_df["harvest_date_key"]) == [20251114, 20251115, 20251120]


def test_dirty_text_casing_and_grade_normalization(dim_lookups: dict) -> None:
    """Verify messy grade strings and region codes normalize cleanly; bad grades quarantine."""
    assert normalize_quality_grade("grade a") == "A"
    assert normalize_quality_grade(" B ") == "B"
    assert normalize_quality_grade("Grade-C") == "C"
    assert normalize_quality_grade(" GRADE_A ") == "A"
    assert normalize_quality_grade("Super") is None

    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-C1", quality_grade="grade a", region_code="reg-lmb "),
            _make_row(batch_id="BCH-C2", quality_grade=" B ", region_code=" Reg-Grt", supplier_code=" sup-grt-02 "),
            _make_row(batch_id="BCH-C3", quality_grade="Grade-C", region_code=" Reg-Krw ", supplier_code="sup-krw-02"),
            _make_row(batch_id="BCH-C4", quality_grade="Grade-Z"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 3
    assert res.quarantined_rows == 1
    assert res.quarantine_records[0]["error_reason"] == "invalid_quality_grade"
    assert list(res.clean_df["quality_grade"]) == ["A", "B", "C"]
    assert list(res.clean_df["region_id"]) == [1, 2, 6]


def test_missing_batch_id_quarantined_before_deduplication(dim_lookups: dict) -> None:
    """CRITICAL: Multiple blank/null batch_id rows must ALL quarantine, never dedup."""
    df = pd.DataFrame(
        [
            _make_row(batch_id=""),
            _make_row(batch_id="   "),
            _make_row(batch_id=""),
            _make_row(batch_id="BCH-202511-0099"),
            _make_row(batch_id="BCH-202511-0099"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.raw_rows_extracted == 5
    assert res.quarantined_rows == 3
    assert res.quarantine_breakdown == {"missing_batch_id": 3}
    assert res.duplicate_rows_removed == 1
    assert res.clean_rows_count == 1
    assert all(rec["raw_batch_id"] is None for rec in res.quarantine_records)


def test_exact_duplicate_batch_keeps_first_record(dim_lookups: dict) -> None:
    """Verify exact duplicate batch_id rows retain first row and count removed duplicates."""
    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-DUP-01", harvested_qty="1000.00", delivered_qty="950.00"),
            _make_row(batch_id="BCH-DUP-01", harvested_qty="1000.00", delivered_qty="950.00"),
            _make_row(batch_id="BCH-DUP-01", harvested_qty="1000.00", delivered_qty="950.00"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 1
    assert res.duplicate_rows_removed == 2
    assert res.quarantined_rows == 0
    assert res.clean_df.iloc[0]["harvested_kg"] == 1000.00


def test_quarantine_non_positive_harvest_qty(dim_lookups: dict) -> None:
    """Verify zero and negative harvested quantities are routed to quarantine."""
    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-Z1", harvested_qty="0.00", delivered_qty="0.00"),
            _make_row(batch_id="BCH-N1", harvested_qty="-145.50", delivered_qty="100.00"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 0
    assert res.quarantined_rows == 2
    assert res.quarantine_breakdown == {"non_positive_harvest_qty": 2}


def test_quarantine_delivered_exceeds_harvested(dim_lookups: dict) -> None:
    """Verify delivered_kg > harvested_kg is quarantined even across unit conversions."""
    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-OV1", harvested_qty="500.00", delivered_qty="580.00", weight_unit="kg"),
            _make_row(batch_id="BCH-OV2", harvested_qty="10.00", delivered_qty="11.20", weight_unit="kuintal"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 0
    assert res.quarantined_rows == 2
    assert res.quarantine_breakdown == {"delivered_exceeds_harvested": 2}


def test_quarantine_unknown_commodity_code_preserves_raw_payload(dim_lookups: dict) -> None:
    """Verify UNK-999 quarantines with unmodified JSON payload and source filename."""
    df = pd.DataFrame(
        [
            _make_row(
                batch_id="BCH-UNK-01",
                commodity_code="UNK-999",
                _source_file="harvest_logs_2026_02.csv",
            )
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 0
    assert res.quarantined_rows == 1
    rec = res.quarantine_records[0]
    assert rec["error_reason"] == "unknown_commodity_code"
    assert rec["raw_batch_id"] == "BCH-UNK-01"
    assert rec["source_file"] == "harvest_logs_2026_02.csv"
    assert rec["raw_payload_json"]["commodity_code"] == "UNK-999"


def test_quarantine_unknown_region_and_supplier_codes(dim_lookups: dict) -> None:
    """Verify invalid region and supplier foreign keys quarantine with exact error reasons."""
    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-R1", region_code="REG-XXX"),
            _make_row(batch_id="BCH-S1", supplier_code="SUP-XXX-99"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 0
    assert res.quarantined_rows == 2
    assert res.quarantine_breakdown == {
        "unknown_region_code": 1,
        "unknown_supplier_code": 1,
    }


def test_quarantine_invalid_financial_values(dim_lookups: dict) -> None:
    """Verify non-positive lead_time/price or negative logistics cost quarantine."""
    df = pd.DataFrame(
        [
            _make_row(batch_id="BCH-F1", lead_time_hours="0"),
            _make_row(batch_id="BCH-F2", selling_price_idr="-15000"),
            _make_row(batch_id="BCH-F3", logistics_cost_idr="-500"),
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 0
    assert res.quarantined_rows == 3
    assert res.quarantine_breakdown == {"invalid_financial_values": 3}


def test_shrinkage_and_financial_margin_formulas_precision(dim_lookups: dict) -> None:
    """Verify shrinkage_kg, shrinkage_rate_pct, gross_revenue_idr, and net_margin_idr."""
    df = pd.DataFrame(
        [
            _make_row(
                batch_id="BCH-KPI-01",
                harvested_qty="1250.45",
                delivered_qty="1137.91",
                selling_price_idr="48500.00",
                logistics_cost_idr="3420500.00",
            )
        ]
    )
    res = transform_harvest_data(df, dim_lookups)
    assert res.clean_rows_count == 1
    row = res.clean_df.iloc[0]

    expected_shrink_kg = round(1250.45 - 1137.91, 2)  # 112.54
    expected_shrink_pct = round((expected_shrink_kg / 1250.45) * 100.0, 2)  # 9.00
    expected_gross = round(1137.91 * 48500.00, 2)  # 55188635.00
    expected_margin = round(expected_gross - 3420500.00, 2)  # 51768135.00

    assert row["shrinkage_kg"] == expected_shrink_kg
    assert row["shrinkage_rate_pct"] == expected_shrink_pct
    assert row["gross_revenue_idr"] == expected_gross
    assert row["net_margin_idr"] == expected_margin


@pytest.mark.parametrize(
    ("code", "expected"),
    [
        (0, "Cerah"),
        (1, "Cerah Berawan"),
        (2, "Cerah Berawan"),
        (3, "Berawan"),
        (45, "Berkabut"),
        (48, "Berkabut"),
        (51, "Gerimis"),
        (55, "Gerimis"),
        (57, "Gerimis"),
        (61, "Hujan Ringan"),
        (63, "Hujan Ringan"),
        (80, "Hujan Ringan"),
        (81, "Hujan Ringan"),
        (65, "Hujan Lebat"),
        (82, "Hujan Lebat"),
        (95, "Badai Petir"),
        (99, "Badai Petir"),
        (71, "Berawan"),
        (None, "Berawan"),
    ],
)
def test_wmo_weather_code_mapping_complete(code: int | None, expected: str) -> None:
    """Verify full WMO weather interpretation code mapping to Indonesian labels."""
    assert map_wmo_weather_code(code) == expected


def test_transform_weather_data_null_handling_and_deduplication(dim_lookups: dict) -> None:
    """Verify weather null handling, rainfall clamping, date filtering, and dedup."""
    raw_weather = pd.DataFrame(
        [
            {
                "region_id": 1,
                "region_code": "REG-LMB",
                "weather_date": "2025-11-14",
                "rainfall_mm": None,
                "temp_mean_c": 20.456,
                "humidity_pct": None,
                "weather_code": 63,
            },
            {
                "region_id": 1,
                "region_code": "REG-LMB",
                "weather_date": "2025-11-14",
                "rainfall_mm": 12.345,
                "temp_mean_c": 19.8,
                "humidity_pct": 88.4,
                "weather_code": 65,
            },
            {
                "region_id": 2,
                "region_code": "REG-GRT",
                "weather_date": "2025-11-15",
                "rainfall_mm": -1.5,
                "temp_mean_c": 23.1,
                "humidity_pct": None,
                "weather_code": 0,
            },
            {
                "region_id": 2,
                "region_code": "REG-GRT",
                "weather_date": "2024-01-01",
                "rainfall_mm": 5.0,
                "temp_mean_c": 24.0,
                "humidity_pct": 80.0,
                "weather_code": 3,
            },
        ]
    )

    clean = transform_weather_data(raw_weather, valid_date_keys=dim_lookups["valid_date_keys"])
    assert len(clean) == 2

    row_lmb = clean[clean["region_id"] == 1].iloc[0]
    assert row_lmb["date_key"] == 20251114
    assert row_lmb["rainfall_mm"] == 12.35
    assert row_lmb["temp_mean_c"] == 19.8
    assert row_lmb["humidity_pct"] == 88.4
    assert row_lmb["weather_condition"] == "Hujan Lebat"

    row_grt = clean[clean["region_id"] == 2].iloc[0]
    assert row_grt["date_key"] == 20251115
    assert row_grt["rainfall_mm"] == 0.0
    assert pd.isna(row_grt["humidity_pct"])
    assert row_grt["weather_condition"] == "Cerah"
