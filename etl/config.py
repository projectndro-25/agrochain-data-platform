"""Configuration loader and canonical Indonesian agribusiness master data.

Loads environment variables from the project root `.env` file without ever
logging or exposing raw credentials. Provides shared path constants and
strongly typed reference records for database seeding and raw data generation.
"""

from __future__ import annotations

import os
from dataclasses import dataclass
from decimal import Decimal
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit

from dotenv import load_dotenv

# ---------------------------------------------------------------------------
# Filesystem Path Constants
# ---------------------------------------------------------------------------
PROJECT_ROOT: Path = Path(__file__).resolve().parent.parent
ENV_FILE: Path = PROJECT_ROOT / ".env"
SQL_DIR: Path = PROJECT_ROOT / "sql"
SCHEMA_SQL_FILE: Path = SQL_DIR / "01_schema.sql"
DATA_DIR: Path = PROJECT_ROOT / "data"
RAW_DATA_DIR: Path = DATA_DIR / "raw"
MANIFEST_FILE: Path = RAW_DATA_DIR / "_generation_manifest.json"
DOCS_DIR: Path = PROJECT_ROOT / "docs"

# Load `.env` once at module import without overwriting explicit OS env vars.
if ENV_FILE.exists():
    load_dotenv(dotenv_path=ENV_FILE, override=False)


# ---------------------------------------------------------------------------
# Environment Helpers & Credential Masking
# ---------------------------------------------------------------------------
def get_database_url(required: bool = True) -> str | None:
    """Return DATABASE_URL from environment and validate its PostgreSQL scheme."""
    raw_url = os.getenv("DATABASE_URL", "").strip()
    if not raw_url:
        if required:
            raise ValueError(
                "DATABASE_URL is not configured. Ensure `.env` exists at the "
                "project root with a valid Neon PostgreSQL connection string."
            )
        return None

    parsed = urlsplit(raw_url)
    if parsed.scheme not in {"postgresql", "postgres"} or not parsed.hostname:
        raise ValueError(
            "DATABASE_URL is malformed. Expected scheme 'postgresql://' or "
            "'postgres://' with a valid host."
        )
    return raw_url


def mask_database_url(url: str | None) -> str:
    """Mask username and password in a PostgreSQL URL for safe log output."""
    if not url:
        return "<not-configured>"

    try:
        parsed = urlsplit(url)
        if not parsed.scheme or not parsed.hostname:
            return "<redacted-invalid-url>"

        host_part = parsed.hostname
        if parsed.port:
            host_part = f"{host_part}:{parsed.port}"
        netloc = f"***:***@{host_part}"
        return urlunsplit((parsed.scheme, netloc, parsed.path, parsed.query, ""))
    except Exception:
        return "<redacted-invalid-url>"


def get_open_meteo_base_url() -> str:
    """Return Open-Meteo archive API base URL."""
    return os.getenv(
        "OPEN_METEO_BASE_URL",
        "https://archive-api.open-meteo.com/v1/archive",
    ).strip()


def get_app_env() -> str:
    """Return active application environment label."""
    return os.getenv("APP_ENV", "development").strip()


# ---------------------------------------------------------------------------
# Canonical Master Dimension Records (Single Source of Truth)
# ---------------------------------------------------------------------------
@dataclass(frozen=True)
class RegionRecord:
    region_code: str
    region_name: str
    province: str
    latitude: Decimal
    longitude: Decimal
    elevation_m: int


@dataclass(frozen=True)
class CommodityRecord:
    commodity_code: str
    commodity_name: str
    category: str
    shelf_life_days: int
    target_shrinkage_pct: Decimal
    base_price_idr: Decimal


@dataclass(frozen=True)
class SupplierRecord:
    supplier_code: str
    supplier_name: str
    region_code: str
    farm_area_ha: Decimal
    certification_status: str


MASTER_REGIONS: tuple[RegionRecord, ...] = (
    RegionRecord(
        region_code="REG-LMB",
        region_name="Lembang",
        province="Jawa Barat",
        latitude=Decimal("-6.811700"),
        longitude=Decimal("107.617500"),
        elevation_m=1312,
    ),
    RegionRecord(
        region_code="REG-GRT",
        region_name="Garut",
        province="Jawa Barat",
        latitude=Decimal("-7.227900"),
        longitude=Decimal("107.908700"),
        elevation_m=717,
    ),
    RegionRecord(
        region_code="REG-DNG",
        region_name="Dieng",
        province="Jawa Tengah",
        latitude=Decimal("-7.206700"),
        longitude=Decimal("109.908300"),
        elevation_m=2093,
    ),
    RegionRecord(
        region_code="REG-BRB",
        region_name="Brebes",
        province="Jawa Tengah",
        latitude=Decimal("-6.873100"),
        longitude=Decimal("109.042200"),
        elevation_m=5,
    ),
    RegionRecord(
        region_code="REG-BTU",
        region_name="Batu",
        province="Jawa Timur",
        latitude=Decimal("-7.871100"),
        longitude=Decimal("112.526900"),
        elevation_m=897,
    ),
    RegionRecord(
        region_code="REG-KRW",
        region_name="Karawang",
        province="Jawa Barat",
        latitude=Decimal("-6.322700"),
        longitude=Decimal("107.337600"),
        elevation_m=18,
    ),
)

MASTER_COMMODITIES: tuple[CommodityRecord, ...] = (
    CommodityRecord(
        commodity_code="KOP-ARB",
        commodity_name="Kopi Arabika",
        category="Perkebunan",
        shelf_life_days=180,
        target_shrinkage_pct=Decimal("2.50"),
        base_price_idr=Decimal("88000.00"),
    ),
    CommodityRecord(
        commodity_code="KNT-GRN",
        commodity_name="Kentang Granola",
        category="Hortikultura",
        shelf_life_days=30,
        target_shrinkage_pct=Decimal("5.00"),
        base_price_idr=Decimal("16500.00"),
    ),
    CommodityRecord(
        commodity_code="CBM-KRT",
        commodity_name="Cabai Merah Keriting",
        category="Hortikultura",
        shelf_life_days=7,
        target_shrinkage_pct=Decimal("9.00"),
        base_price_idr=Decimal("44000.00"),
    ),
    CommodityRecord(
        commodity_code="BWG-MRH",
        commodity_name="Bawang Merah",
        category="Hortikultura",
        shelf_life_days=45,
        target_shrinkage_pct=Decimal("4.50"),
        base_price_idr=Decimal("34000.00"),
    ),
    CommodityRecord(
        commodity_code="BRS-PDW",
        commodity_name="Beras Pandan Wangi",
        category="Pangan Pokok",
        shelf_life_days=180,
        target_shrinkage_pct=Decimal("1.50"),
        base_price_idr=Decimal("15800.00"),
    ),
)

MASTER_SUPPLIERS: tuple[SupplierRecord, ...] = (
    # Lembang, Jawa Barat
    SupplierRecord("SUP-LMB-01", "Gapoktan Tani Makmur Cikole", "REG-LMB", Decimal("38.50"), "Organik SNI"),
    SupplierRecord("SUP-LMB-02", "KUD Sari Tani Suntenjaya", "REG-LMB", Decimal("54.20"), "Prima 3"),
    SupplierRecord("SUP-LMB-03", "Poktan Mitra Horti Cibodas", "REG-LMB", Decimal("26.80"), "GAP Terdaftar"),
    # Garut, Jawa Barat
    SupplierRecord("SUP-GRT-01", "Gapoktan Cikuray Lestari Cikajang", "REG-GRT", Decimal("62.40"), "Organik SNI"),
    SupplierRecord("SUP-GRT-02", "KUD Harapan Tani Cisurupan", "REG-GRT", Decimal("47.00"), "Prima 3"),
    SupplierRecord("SUP-GRT-03", "Poktan Karya Mulya Bayongbong", "REG-GRT", Decimal("29.50"), "Konvensional"),
    # Dieng, Jawa Tengah
    SupplierRecord("SUP-DNG-01", "KUD Harapan Jaya Wonosobo", "REG-DNG", Decimal("71.30"), "Prima 3"),
    SupplierRecord("SUP-DNG-02", "Gapoktan Dataran Tinggi Kejajar", "REG-DNG", Decimal("44.60"), "GAP Terdaftar"),
    SupplierRecord("SUP-DNG-03", "Poktan Sumber Rejeki Batur", "REG-DNG", Decimal("31.90"), "Konvensional"),
    # Brebes, Jawa Tengah
    SupplierRecord("SUP-BRB-01", "Poktan Subur Mandiri Wanasari", "REG-BRB", Decimal("58.70"), "GAP Terdaftar"),
    SupplierRecord("SUP-BRB-02", "Gapoktan Bawang Sejahtera Larangan", "REG-BRB", Decimal("76.50"), "Prima 3"),
    SupplierRecord("SUP-BRB-03", "KUD Tani Jaya Bulakamba", "REG-BRB", Decimal("41.20"), "Konvensional"),
    # Batu, Jawa Timur
    SupplierRecord("SUP-BTU-01", "Gapoktan Sumber Brantas Bumiaji", "REG-BTU", Decimal("49.80"), "Organik SNI"),
    SupplierRecord("SUP-BTU-02", "KUD Karya Sejahtera Pujon", "REG-BTU", Decimal("66.10"), "Prima 3"),
    SupplierRecord("SUP-BTU-03", "Poktan Agro Lestari Junrejo", "REG-BTU", Decimal("18.60"), "GAP Terdaftar"),
    # Karawang, Jawa Barat
    SupplierRecord("SUP-KRW-01", "Gapoktan Sri Makmur Rengasdengklok", "REG-KRW", Decimal("84.50"), "Prima 3"),
    SupplierRecord("SUP-KRW-02", "KUD Lumbung Padi Telagasari", "REG-KRW", Decimal("79.20"), "GAP Terdaftar"),
    SupplierRecord("SUP-KRW-03", "Poktan Sawah Berkah Cilamaya", "REG-KRW", Decimal("52.00"), "Konvensional"),
)

EXPECTED_TABLES: tuple[str, ...] = (
    "dim_date",
    "dim_region",
    "dim_commodity",
    "dim_supplier",
    "fact_harvest_supply",
    "fact_daily_weather",
    "etl_pipeline_runs",
    "etl_quarantine_logs",
)

EXPECTED_INDEXES: tuple[str, ...] = (
    "idx_dim_supplier_region",
    "idx_fact_harvest_date",
    "idx_fact_harvest_region",
    "idx_fact_harvest_commodity",
    "idx_fact_harvest_supplier",
    "idx_fact_harvest_date_region",
    "idx_fact_weather_date_region",
    "idx_fact_weather_region",
    "idx_pipeline_runs_started_at",
    "idx_quarantine_run_id",
    "idx_quarantine_error_reason",
)

DIM_DATE_START = "2025-01-01"
DIM_DATE_END = "2026-12-31"
EXPECTED_DIM_DATE_COUNT = 730
