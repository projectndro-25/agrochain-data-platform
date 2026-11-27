"""Deterministic realistic dirty raw CSV generator for AgroChain.

Generates 12 monthly operational harvest CSV files (2025-11 through 2026-10)
reflecting Indonesian agribusiness supply chain patterns across 6 agricultural
centers, 5 strategic commodities, and 18 realistic cooperatives (KUD/Gapoktan),
with controlled ~8% dirty data anomaly injection across 5 distinct categories.
"""

from __future__ import annotations

import calendar
import csv
import json
import sys
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any

import numpy as np

# Support direct execution via `python etl/generate_raw_data.py`
_PROJECT_ROOT = Path(__file__).resolve().parent.parent
if str(_PROJECT_ROOT) not in sys.path:
    sys.path.insert(0, str(_PROJECT_ROOT))

from etl.config import (  # noqa: E402
    MANIFEST_FILE,
    MASTER_COMMODITIES,
    MASTER_REGIONS,
    MASTER_SUPPLIERS,
    RAW_DATA_DIR,
)

SEED = 42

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

# 12 target months: 2025-11 through 2026-10
TARGET_MONTHS: tuple[tuple[int, int], ...] = (
    (2025, 11),
    (2025, 12),
    (2026, 1),
    (2026, 2),
    (2026, 3),
    (2026, 4),
    (2026, 5),
    (2026, 6),
    (2026, 7),
    (2026, 8),
    (2026, 9),
    (2026, 10),
)

# Regional sampling weights (balanced across the 6 production hubs)
REGION_WEIGHTS: dict[str, float] = {
    "REG-LMB": 0.16,
    "REG-GRT": 0.17,
    "REG-DNG": 0.16,
    "REG-BRB": 0.18,
    "REG-BTU": 0.16,
    "REG-KRW": 0.17,
}

# Agronomic region-to-commodity suitability mapping
REGION_COMMODITY_WEIGHTS: dict[str, list[tuple[str, float]]] = {
    "REG-LMB": [("KOP-ARB", 0.30), ("KNT-GRN", 0.35), ("CBM-KRT", 0.35)],
    "REG-GRT": [("KOP-ARB", 0.30), ("KNT-GRN", 0.35), ("CBM-KRT", 0.35)],
    "REG-DNG": [("KNT-GRN", 0.60), ("CBM-KRT", 0.20), ("KOP-ARB", 0.20)],
    "REG-BRB": [("BWG-MRH", 0.65), ("CBM-KRT", 0.20), ("BRS-PDW", 0.15)],
    "REG-BTU": [("KNT-GRN", 0.35), ("CBM-KRT", 0.30), ("KOP-ARB", 0.20), ("BWG-MRH", 0.15)],
    "REG-KRW": [("BRS-PDW", 0.75), ("BWG-MRH", 0.15), ("CBM-KRT", 0.10)],
}

# Realistic batch weight range in kg by commodity
COMMODITY_BATCH_KG_RANGE: dict[str, tuple[float, float]] = {
    "KOP-ARB": (180.0, 950.0),
    "KNT-GRN": (800.0, 4200.0),
    "CBM-KRT": (220.0, 1400.0),
    "BWG-MRH": (500.0, 2800.0),
    "BRS-PDW": (1500.0, 6500.0),
}

# Typical regional base transit hours to Jabodetabek/Surabaya wholesale hubs
REGION_BASE_LEAD_HOURS: dict[str, tuple[float, float]] = {
    "REG-KRW": (4.5, 11.5),
    "REG-LMB": (5.5, 13.5),
    "REG-GRT": (7.5, 17.5),
    "REG-BRB": (8.5, 19.5),
    "REG-BTU": (10.5, 23.5),
    "REG-DNG": (11.5, 25.5),
}

# Logistics IDR cost per kg baseline by region (reflecting haul distance)
REGION_LOGISTICS_IDR_PER_KG: dict[str, float] = {
    "REG-KRW": 480.0,
    "REG-LMB": 620.0,
    "REG-GRT": 760.0,
    "REG-BRB": 810.0,
    "REG-BTU": 940.0,
    "REG-DNG": 1020.0,
}

# Controlled target anomaly rates summing to ~8.0% of total raw rows
ANOMALY_RATES: dict[str, float] = {
    "exact_duplicate_batch": 0.015,
    "mixed_weight_units": 0.020,
    "inconsistent_date_format": 0.015,
    "dirty_text_casing": 0.015,
    "quarantine_fatal_rows": 0.015,
}

MONTH_ABBR_EN = (
    "",
    "Jan",
    "Feb",
    "Mar",
    "Apr",
    "May",
    "Jun",
    "Jul",
    "Aug",
    "Sep",
    "Oct",
    "Nov",
    "Dec",
)


def _season_intensity(month: int) -> str:
    """Classify month into peak rainy, transition, or dry season."""
    if month in {11, 12, 1, 2, 3}:
        return "peak_rain"
    if month in {5, 6, 7, 8, 9}:
        return "dry"
    return "transition"


def _build_clean_row(
    rng: np.random.Generator,
    year: int,
    month: int,
    seq_num: int,
    region_codes: list[str],
    region_probs: list[float],
    commodity_map: dict[str, Any],
    suppliers_by_region: dict[str, list[Any]],
) -> dict[str, Any]:
    """Generate a single agronomically realistic clean operational harvest row."""
    days_in_month = calendar.monthrange(year, month)[1]
    harvest_day = int(rng.integers(1, days_in_month + 1))
    harvest_dt = date(year, month, harvest_day)

    region_code = str(rng.choice(region_codes, p=region_probs))
    comm_options = REGION_COMMODITY_WEIGHTS[region_code]
    comm_codes = [c[0] for c in comm_options]
    comm_probs = [c[1] for c in comm_options]
    commodity_code = str(rng.choice(comm_codes, p=comm_probs))
    commodity = commodity_map[commodity_code]

    region_suppliers = suppliers_by_region[region_code]
    supplier = region_suppliers[int(rng.integers(0, len(region_suppliers)))]

    season_mode = _season_intensity(month)
    is_horticulture = commodity.category == "Hortikultura"
    is_perishable_veg = commodity_code in {"CBM-KRT", "KNT-GRN"}

    # Quality grade probabilities shaped by season & supplier certification
    if season_mode == "peak_rain":
        if is_perishable_veg:
            grade_probs = np.array([0.34, 0.44, 0.22])
        elif is_horticulture:
            grade_probs = np.array([0.42, 0.41, 0.17])
        else:
            grade_probs = np.array([0.50, 0.37, 0.13])
    elif season_mode == "dry":
        if is_perishable_veg:
            grade_probs = np.array([0.56, 0.33, 0.11])
        else:
            grade_probs = np.array([0.62, 0.29, 0.09])
    else:
        grade_probs = np.array([0.48, 0.38, 0.14])

    if supplier.certification_status in {"Organik SNI", "Prima 3"}:
        grade_probs = grade_probs + np.array([0.06, -0.02, -0.04])
    elif supplier.certification_status == "Konvensional":
        grade_probs = grade_probs + np.array([-0.05, 0.01, 0.04])

    grade_probs = np.clip(grade_probs, 0.03, 0.90)
    grade_probs = grade_probs / grade_probs.sum()
    quality_grade = str(rng.choice(["A", "B", "C"], p=grade_probs))

    # Harvested volume scaled lightly by supplier farm area
    min_kg, max_kg = COMMODITY_BATCH_KG_RANGE[commodity_code]
    area_scale = float(np.clip(float(supplier.farm_area_ha) / 50.0, 0.72, 1.35))
    harvested_kg = round(float(rng.uniform(min_kg, max_kg)) * area_scale, 2)

    # Shrinkage rate anchored on target_shrinkage_pct + seasonal weather pressure
    target_pct = float(commodity.target_shrinkage_pct)
    if season_mode == "peak_rain":
        if commodity_code == "CBM-KRT":
            shrink_mult = float(rng.uniform(1.30, 1.75))
        elif commodity_code == "KNT-GRN":
            shrink_mult = float(rng.uniform(1.25, 1.65))
        elif is_horticulture:
            shrink_mult = float(rng.uniform(1.12, 1.42))
        else:
            shrink_mult = float(rng.uniform(0.95, 1.25))
    elif season_mode == "dry":
        shrink_mult = float(rng.uniform(0.68, 1.08))
    else:
        shrink_mult = float(rng.uniform(0.85, 1.22))

    grade_shrink_adj = {"A": 0.88, "B": 1.02, "C": 1.22}[quality_grade]
    cert_shrink_adj = 0.92 if supplier.certification_status == "Organik SNI" else 1.0
    shrinkage_pct = float(
        np.clip(
            target_pct * shrink_mult * grade_shrink_adj * cert_shrink_adj
            + float(rng.normal(0.0, 0.45)),
            0.40,
            24.50,
        )
    )
    delivered_kg = round(harvested_kg * (1.0 - shrinkage_pct / 100.0), 2)
    delivered_kg = min(delivered_kg, harvested_kg)

    # Lead time hours (rainy season induces highland transport delays)
    lt_min, lt_max = REGION_BASE_LEAD_HOURS[region_code]
    rain_delay_mult = 1.20 if season_mode == "peak_rain" else (1.06 if season_mode == "transition" else 0.96)
    lead_time_hours = round(float(rng.uniform(lt_min, lt_max)) * rain_delay_mult, 2)

    # Selling price IDR/kg anchored to base price with grade & supply-demand seasonality
    base_price = float(commodity.base_price_idr)
    grade_price_mult = {
        "A": float(rng.uniform(1.06, 1.17)),
        "B": float(rng.uniform(0.95, 1.04)),
        "C": float(rng.uniform(0.77, 0.89)),
    }[quality_grade]

    seasonal_price_mult = 1.0
    if season_mode == "peak_rain" and commodity_code == "CBM-KRT":
        seasonal_price_mult = float(rng.uniform(1.14, 1.32))
    elif season_mode == "peak_rain" and commodity_code in {"KNT-GRN", "BWG-MRH"}:
        seasonal_price_mult = float(rng.uniform(1.04, 1.15))
    elif season_mode == "dry" and commodity_code == "BRS-PDW":
        seasonal_price_mult = float(rng.uniform(0.96, 1.05))

    cert_price_mult = 1.06 if supplier.certification_status == "Organik SNI" else 1.0
    selling_price_idr = round(
        base_price * grade_price_mult * seasonal_price_mult * cert_price_mult,
        -2,
    )
    selling_price_idr = max(selling_price_idr, 1000.0)

    # Logistics cost IDR (fixed dispatch base + per-kg haulage + cold-chain surcharge)
    per_kg_rate = REGION_LOGISTICS_IDR_PER_KG[region_code]
    cold_chain_mult = 1.32 if commodity_code in {"CBM-KRT", "KNT-GRN"} else (1.12 if is_horticulture else 1.0)
    fixed_dispatch = float(rng.uniform(220_000.0, 480_000.0))
    variable_haul = delivered_kg * per_kg_rate * cold_chain_mult * float(rng.uniform(0.90, 1.12))
    rain_logistics_mult = 1.10 if season_mode == "peak_rain" else 1.0
    logistics_cost_idr = round((fixed_dispatch + variable_haul) * rain_logistics_mult, -2)

    batch_id = f"BCH-{year}{month:02d}-{seq_num:04d}"

    return {
        "batch_id": batch_id,
        "harvest_date": harvest_dt.isoformat(),
        "region_code": region_code,
        "commodity_code": commodity_code,
        "supplier_code": supplier.supplier_code,
        "quality_grade": quality_grade,
        "harvested_qty": f"{harvested_kg:.2f}",
        "delivered_qty": f"{delivered_kg:.2f}",
        "weight_unit": "kg",
        "lead_time_hours": f"{lead_time_hours:.2f}",
        "selling_price_idr": f"{selling_price_idr:.2f}",
        "logistics_cost_idr": f"{logistics_cost_idr:.2f}",
    }


def _apply_mixed_unit_anomaly(row: dict[str, Any], rng: np.random.Generator) -> None:
    """Convert weight_unit to mixed Indonesian/case units and scale quantities."""
    unit_choice = str(rng.choice(["KG", "kuintal", "ton", "kilo"], p=[0.25, 0.30, 0.25, 0.20]))
    h_kg = float(row["harvested_qty"])
    d_kg = float(row["delivered_qty"])

    if unit_choice == "kuintal":
        row["harvested_qty"] = f"{h_kg / 100.0:.4f}"
        row["delivered_qty"] = f"{min(d_kg / 100.0, h_kg / 100.0):.4f}"
    elif unit_choice == "ton":
        row["harvested_qty"] = f"{h_kg / 1000.0:.4f}"
        row["delivered_qty"] = f"{min(d_kg / 1000.0, h_kg / 1000.0):.4f}"
    row["weight_unit"] = unit_choice


def _apply_inconsistent_date_anomaly(row: dict[str, Any], rng: np.random.Generator) -> None:
    """Mutate harvest_date into non-ISO formats or add surrounding whitespace."""
    dt = date.fromisoformat(row["harvest_date"])
    style = int(rng.integers(0, 4))
    if style == 0:
        row["harvest_date"] = f"{dt.day:02d}/{dt.month:02d}/{dt.year}"
    elif style == 1:
        row["harvest_date"] = f"{dt.day:02d}-{MONTH_ABBR_EN[dt.month]}-{dt.year}"
    elif style == 2:
        row["harvest_date"] = f"  {dt.isoformat()} "
    else:
        row["harvest_date"] = f" {dt.day:02d}/{dt.month:02d}/{dt.year}  "


def _apply_dirty_casing_anomaly(row: dict[str, Any], rng: np.random.Generator) -> None:
    """Mutate quality_grade and/or region_code with messy casing and whitespace."""
    grade = row["quality_grade"]
    grade_variants = {
        "A": ["grade a", " A ", "Grade-A", "a ", " GRADE A"],
        "B": ["grade b", " B ", "Grade-B", "b", " Grade b "],
        "C": ["grade c", " C ", "Grade-C", " c ", "GRADE-c"],
    }
    region = row["region_code"]
    region_variants = [
        f"{region.lower()} ",
        f" {region.lower()}",
        f" {region.title()} ",
        f"{region[:4].lower()}{region[4:]}  ",
    ]

    mode = int(rng.integers(0, 3))
    if mode in {0, 2}:
        row["quality_grade"] = str(rng.choice(grade_variants[grade]))
    if mode in {1, 2}:
        row["region_code"] = str(rng.choice(region_variants))


def _apply_quarantine_fatal_anomaly(row: dict[str, Any], subtype: str, rng: np.random.Generator) -> None:
    """Corrupt a row with a fatal defect so Phase 2 ETL routes it to quarantine."""
    h_kg = float(row["harvested_qty"])
    if subtype == "non_positive_harvest_qty":
        bad_val = 0.0 if int(rng.integers(0, 2)) == 0 else -round(float(rng.uniform(25.0, 350.0)), 2)
        row["harvested_qty"] = f"{bad_val:.2f}"
    elif subtype == "delivered_exceeds_harvested":
        row["delivered_qty"] = f"{round(h_kg * float(rng.uniform(1.08, 1.32)), 2):.2f}"
    elif subtype == "missing_batch_id":
        row["batch_id"] = ""
    elif subtype == "unknown_commodity_code":
        row["commodity_code"] = "UNK-999"
    else:
        raise ValueError(f"Unsupported quarantine subtype: {subtype}")


def generate_raw_datasets(seed: int = SEED, output_dir: Path = RAW_DATA_DIR) -> dict[str, Any]:
    """Generate 12 monthly raw CSV files and write `_generation_manifest.json`."""
    rng = np.random.default_rng(seed)
    output_dir.mkdir(parents=True, exist_ok=True)

    region_codes = [r.region_code for r in MASTER_REGIONS]
    region_probs = [REGION_WEIGHTS[rc] for rc in region_codes]
    commodity_map = {c.commodity_code: c for c in MASTER_COMMODITIES}
    suppliers_by_region: dict[str, list[Any]] = {}
    for sup in MASTER_SUPPLIERS:
        suppliers_by_region.setdefault(sup.region_code, []).append(sup)

    quarantine_subtypes = (
        "non_positive_harvest_qty",
        "delivered_exceeds_harvested",
        "missing_batch_id",
        "unknown_commodity_code",
    )

    totals = {
        "total_files": 0,
        "total_raw_rows": 0,
        "clean_rows": 0,
        "exact_duplicate_batch": 0,
        "mixed_weight_units": 0,
        "inconsistent_date_format": 0,
        "dirty_text_casing": 0,
        "quarantine_fatal_rows": 0,
    }
    quarantine_subtype_totals = {k: 0 for k in quarantine_subtypes}
    monthly_manifest: list[dict[str, Any]] = []

    for month_idx, (year, month) in enumerate(TARGET_MONTHS):
        # Realistic monthly batch count (312-338 unique rows + ~5 duplicates => ~317-343 raw rows/month)
        base_unique_count = int(rng.integers(312, 339))
        n_dup = max(1, round(base_unique_count * ANOMALY_RATES["exact_duplicate_batch"]))
        projected_total = base_unique_count + n_dup

        n_mixed = max(1, round(projected_total * ANOMALY_RATES["mixed_weight_units"]))
        n_date = max(1, round(projected_total * ANOMALY_RATES["inconsistent_date_format"]))
        n_casing = max(1, round(projected_total * ANOMALY_RATES["dirty_text_casing"]))
        n_fatal = max(1, round(projected_total * ANOMALY_RATES["quarantine_fatal_rows"]))

        rows = [
            _build_clean_row(
                rng=rng,
                year=year,
                month=month,
                seq_num=seq,
                region_codes=region_codes,
                region_probs=region_probs,
                commodity_map=commodity_map,
                suppliers_by_region=suppliers_by_region,
            )
            for seq in range(1, base_unique_count + 1)
        ]

        # Select disjoint indices for each anomaly type so statistics are exact and auditable
        needed_unique = n_dup + n_mixed + n_date + n_casing + n_fatal
        chosen = rng.choice(base_unique_count, size=needed_unique, replace=False)

        cursor = 0
        dup_source_indices = chosen[cursor : cursor + n_dup]
        cursor += n_dup
        mixed_indices = chosen[cursor : cursor + n_mixed]
        cursor += n_mixed
        date_indices = chosen[cursor : cursor + n_date]
        cursor += n_date
        casing_indices = chosen[cursor : cursor + n_casing]
        cursor += n_casing
        fatal_indices = chosen[cursor : cursor + n_fatal]

        # 1. Exact duplicate rows (copy pristine clean rows before any mutation)
        duplicate_rows = [dict(rows[int(idx)]) for idx in dup_source_indices]

        # 2. Mixed weight units
        for idx in mixed_indices:
            _apply_mixed_unit_anomaly(rows[int(idx)], rng)

        # 3. Inconsistent date formats
        for idx in date_indices:
            _apply_inconsistent_date_anomaly(rows[int(idx)], rng)

        # 4. Dirty text casing / whitespace
        for idx in casing_indices:
            _apply_dirty_casing_anomaly(rows[int(idx)], rng)

        # 5. Quarantine fatal rows (balanced rotation across all 4 fatal defect subtypes)
        month_q_subtypes = {k: 0 for k in quarantine_subtypes}
        for offset, idx in enumerate(fatal_indices):
            subtype = quarantine_subtypes[(month_idx + offset) % len(quarantine_subtypes)]
            _apply_quarantine_fatal_anomaly(rows[int(idx)], subtype, rng)
            month_q_subtypes[subtype] += 1
            quarantine_subtype_totals[subtype] += 1

        # Combine and deterministically shuffle final monthly batch rows
        all_rows = rows + duplicate_rows
        perm = rng.permutation(len(all_rows))
        shuffled_rows = [all_rows[int(i)] for i in perm]

        filename = f"harvest_logs_{year}_{month:02d}.csv"
        file_path = output_dir / filename
        with file_path.open("w", newline="", encoding="utf-8") as fh:
            writer = csv.DictWriter(fh, fieldnames=RAW_CSV_COLUMNS)
            writer.writeheader()
            writer.writerows(shuffled_rows)

        total_anomalies = n_dup + n_mixed + n_date + n_casing + n_fatal
        clean_count = len(shuffled_rows) - total_anomalies

        totals["total_files"] += 1
        totals["total_raw_rows"] += len(shuffled_rows)
        totals["clean_rows"] += clean_count
        totals["exact_duplicate_batch"] += n_dup
        totals["mixed_weight_units"] += n_mixed
        totals["inconsistent_date_format"] += n_date
        totals["dirty_text_casing"] += n_casing
        totals["quarantine_fatal_rows"] += n_fatal

        monthly_manifest.append(
            {
                "filename": filename,
                "month": f"{year}-{month:02d}",
                "raw_rows": len(shuffled_rows),
                "clean_rows": clean_count,
                "total_anomaly_rows": total_anomalies,
                "anomaly_rate_pct": round((total_anomalies / len(shuffled_rows)) * 100.0, 2),
                "anomalies": {
                    "exact_duplicate_batch": n_dup,
                    "mixed_weight_units": n_mixed,
                    "inconsistent_date_format": n_date,
                    "dirty_text_casing": n_casing,
                    "quarantine_fatal_rows": n_fatal,
                },
                "quarantine_subtypes": month_q_subtypes,
            }
        )

    total_raw = totals["total_raw_rows"]
    total_anomalies_all = (
        totals["exact_duplicate_batch"]
        + totals["mixed_weight_units"]
        + totals["inconsistent_date_format"]
        + totals["dirty_text_casing"]
        + totals["quarantine_fatal_rows"]
    )

    manifest = {
        "project": "agrochain-data-platform",
        "generated_at_utc": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "seed": seed,
        "date_range": {
            "start_month": f"{TARGET_MONTHS[0][0]}-{TARGET_MONTHS[0][1]:02d}",
            "end_month": f"{TARGET_MONTHS[-1][0]}-{TARGET_MONTHS[-1][1]:02d}",
        },
        "columns": list(RAW_CSV_COLUMNS),
        "summary": {
            "total_files": totals["total_files"],
            "total_raw_rows": total_raw,
            "clean_rows": totals["clean_rows"],
            "total_anomaly_rows": total_anomalies_all,
            "overall_anomaly_rate_pct": round((total_anomalies_all / total_raw) * 100.0, 2),
            "expected_valid_after_cleaning": (
                total_raw - totals["exact_duplicate_batch"] - totals["quarantine_fatal_rows"]
            ),
            "anomaly_breakdown": {
                "exact_duplicate_batch": {
                    "count": totals["exact_duplicate_batch"],
                    "pct_of_total": round((totals["exact_duplicate_batch"] / total_raw) * 100.0, 2),
                },
                "mixed_weight_units": {
                    "count": totals["mixed_weight_units"],
                    "pct_of_total": round((totals["mixed_weight_units"] / total_raw) * 100.0, 2),
                },
                "inconsistent_date_format": {
                    "count": totals["inconsistent_date_format"],
                    "pct_of_total": round((totals["inconsistent_date_format"] / total_raw) * 100.0, 2),
                },
                "dirty_text_casing": {
                    "count": totals["dirty_text_casing"],
                    "pct_of_total": round((totals["dirty_text_casing"] / total_raw) * 100.0, 2),
                },
                "quarantine_fatal_rows": {
                    "count": totals["quarantine_fatal_rows"],
                    "pct_of_total": round((totals["quarantine_fatal_rows"] / total_raw) * 100.0, 2),
                },
            },
            "quarantine_subtype_breakdown": quarantine_subtype_totals,
        },
        "monthly_files": monthly_manifest,
    }

    manifest_path = output_dir / MANIFEST_FILE.name
    with manifest_path.open("w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")

    return manifest


def main() -> int:
    """CLI entrypoint for deterministic raw CSV dataset generation."""
    manifest = generate_raw_datasets()
    summary = manifest["summary"]
    breakdown = summary["anomaly_breakdown"]

    print("[AGROCHAIN] Raw dataset generation completed.")
    print(f"  Output Directory : {RAW_DATA_DIR}")
    print(f"  Seed             : {manifest['seed']}")
    print(f"  CSV Files        : {summary['total_files']}")
    print(f"  Total Raw Rows   : {summary['total_raw_rows']}")
    print(f"  Clean Rows       : {summary['clean_rows']}")
    print(
        f"  Total Anomalies  : {summary['total_anomaly_rows']} "
        f"({summary['overall_anomaly_rate_pct']:.2f}%)"
    )
    print("  Anomaly Breakdown:")
    for key, stats in breakdown.items():
        print(f"    - {key:<26}: {stats['count']:>4} ({stats['pct_of_total']:.2f}%)")
    print(f"  Expected Valid After ETL : {summary['expected_valid_after_cleaning']}")
    print(f"  Manifest File    : {MANIFEST_FILE}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
