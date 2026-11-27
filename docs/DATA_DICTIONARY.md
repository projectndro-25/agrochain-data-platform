# AgroChain Harvest & Supply Analytics — Data Dictionary & Architecture Reference

This document defines the Star Schema Data Warehouse, ETL governance audit tables, indexing strategy, master agribusiness reference catalog, raw dataset anomaly specifications, and locked UI/UX design tokens for `agrochain-data-platform`.

---

## 1. Entity Relationship Diagram (Star Schema & ETL Governance)

```mermaid
erDiagram
    dim_date {
        INT date_key PK
        DATE full_date UK
        SMALLINT year
        SMALLINT quarter
        SMALLINT month
        VARCHAR month_name
        SMALLINT week_of_year
        SMALLINT day_of_week
        VARCHAR season_type
    }

    dim_region {
        SERIAL region_id PK
        VARCHAR region_code UK
        VARCHAR region_name
        VARCHAR province
        NUMERIC latitude
        NUMERIC longitude
        INT elevation_m
    }

    dim_commodity {
        SERIAL commodity_id PK
        VARCHAR commodity_code UK
        VARCHAR commodity_name
        VARCHAR category
        INT shelf_life_days
        NUMERIC target_shrinkage_pct
        NUMERIC base_price_idr
    }

    dim_supplier {
        SERIAL supplier_id PK
        VARCHAR supplier_code UK
        VARCHAR supplier_name
        INT region_id FK
        NUMERIC farm_area_ha
        VARCHAR certification_status
    }

    fact_harvest_supply {
        VARCHAR batch_id PK
        INT harvest_date_key FK
        INT region_id FK
        INT commodity_id FK
        INT supplier_id FK
        CHAR quality_grade
        NUMERIC harvested_kg
        NUMERIC delivered_kg
        NUMERIC shrinkage_kg
        NUMERIC shrinkage_rate_pct
        NUMERIC lead_time_hours
        NUMERIC selling_price_idr
        NUMERIC gross_revenue_idr
        NUMERIC logistics_cost_idr
        NUMERIC net_margin_idr
        TIMESTAMPTZ loaded_at
    }

    fact_daily_weather {
        BIGSERIAL weather_id PK
        INT date_key FK
        INT region_id FK
        NUMERIC rainfall_mm
        NUMERIC temp_mean_c
        NUMERIC humidity_pct
        VARCHAR weather_condition
        TIMESTAMPTZ fetched_at
    }

    etl_pipeline_runs {
        VARCHAR run_id PK
        TIMESTAMPTZ started_at
        TIMESTAMPTZ finished_at
        VARCHAR status
        INT raw_rows_extracted
        INT clean_rows_loaded
        INT quarantined_rows
        INT duplicate_rows_removed
        INT api_records_fetched
        NUMERIC duration_seconds
        VARCHAR trigger_source
        TEXT notes
    }

    etl_quarantine_logs {
        BIGSERIAL quarantine_id PK
        VARCHAR run_id FK
        VARCHAR source_file
        VARCHAR raw_batch_id
        VARCHAR error_reason
        JSONB raw_payload_json
        TIMESTAMPTZ quarantined_at
    }

    dim_region ||--o{ dim_supplier : "hosts cooperatives"
    dim_date ||--o{ fact_harvest_supply : "harvest date"
    dim_region ||--o{ fact_harvest_supply : "origin center"
    dim_commodity ||--o{ fact_harvest_supply : "harvested crop"
    dim_supplier ||--o{ fact_harvest_supply : "supplied by"
    dim_date ||--o{ fact_daily_weather : "observation date"
    dim_region ||--o{ fact_daily_weather : "weather station point"
    etl_pipeline_runs ||--o{ etl_quarantine_logs : "records rejected rows"
```

---

## 2. Table & Column Specifications (8 Tables)

All tables reside in the `public` schema of Neon PostgreSQL (`neondb`, AWS `ap-southeast-1`) and are defined idempotently in `sql/01_schema.sql`. Connections over Neon `-pooler` endpoints use `psycopg` v3 with `prepare_threshold=None`.

### 2.1 `dim_date` (Calendar & Climatology Dimension)

Pre-seeded for `2025-01-01` through `2026-12-31` (`730` daily rows).

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `date_key` | `INT` | `PRIMARY KEY` | Surrogate integer key formatted as `YYYYMMDD` (e.g., `20251114`). |
| `full_date` | `DATE` | `UNIQUE NOT NULL` | Calendar date in ISO-8601 format. |
| `year` | `SMALLINT` | `NOT NULL` | Four-digit calendar year (`2025` or `2026`). |
| `quarter` | `SMALLINT` | `NOT NULL`, `CHECK (1..4)` | Calendar quarter (`1` through `4`). |
| `month` | `SMALLINT` | `NOT NULL`, `CHECK (1..12)` | Calendar month number (`1` through `12`). |
| `month_name` | `VARCHAR(20)` | `NOT NULL` | Indonesian month name (`Januari` through `Desember`). |
| `week_of_year` | `SMALLINT` | `NOT NULL`, `CHECK (1..53)` | ISO-8601 week number. |
| `day_of_week` | `SMALLINT` | `NOT NULL`, `CHECK (1..7)` | ISO day of week (`1` = Monday, `7` = Sunday). |
| `season_type` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('Hujan', 'Kemarau')` | Indonesian Java season classification: `Hujan` (Nov-Apr), `Kemarau` (May-Oct). |

### 2.2 `dim_region` (Agricultural Production Centers)

Pre-seeded with `6` verified Indonesian agricultural centers.

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `region_id` | `SERIAL` | `PRIMARY KEY` | Surrogate region identifier. |
| `region_code` | `VARCHAR(16)` | `UNIQUE NOT NULL` | Natural business key (e.g., `REG-LMB`, `REG-DNG`). |
| `region_name` | `VARCHAR(80)` | `NOT NULL` | Agricultural center municipality/regency name. |
| `province` | `VARCHAR(80)` | `NOT NULL` | Indonesian province name. |
| `latitude` | `NUMERIC(9,6)` | `NOT NULL`, `CHECK (-90..90)` | WGS84 latitude used for Open-Meteo API queries. |
| `longitude` | `NUMERIC(9,6)` | `NOT NULL`, `CHECK (-180..180)` | WGS84 longitude used for Open-Meteo API queries. |
| `elevation_m` | `INT` | `NOT NULL`, `CHECK (>= 0)` | Elevation above sea level in meters. |

### 2.3 `dim_commodity` (Strategic Agricultural Commodities)

Pre-seeded with `5` Indonesian strategic commodities.

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `commodity_id` | `SERIAL` | `PRIMARY KEY` | Surrogate commodity identifier. |
| `commodity_code` | `VARCHAR(16)` | `UNIQUE NOT NULL` | Natural business key (e.g., `KOP-ARB`, `CBM-KRT`). |
| `commodity_name` | `VARCHAR(80)` | `NOT NULL` | Standardized Indonesian commodity name. |
| `category` | `VARCHAR(40)` | `NOT NULL` | Agronomic group (`Perkebunan`, `Hortikultura`, `Pangan Pokok`). |
| `shelf_life_days` | `INT` | `NOT NULL`, `CHECK (> 0)` | Typical post-harvest shelf life in days. |
| `target_shrinkage_pct` | `NUMERIC(5,2)` | `NOT NULL`, `CHECK (0..100)` | Operational benchmark shrinkage rate percentage. |
| `base_price_idr` | `NUMERIC(12,2)` | `NOT NULL`, `CHECK (> 0)` | Reference wholesale selling price in Indonesian Rupiah per kg. |

### 2.4 `dim_supplier` (Farmer Cooperatives — KUD / Gapoktan / Poktan)

Pre-seeded with `18` cooperatives (`3` per region).

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `supplier_id` | `SERIAL` | `PRIMARY KEY` | Surrogate supplier identifier. |
| `supplier_code` | `VARCHAR(20)` | `UNIQUE NOT NULL` | Natural business key (e.g., `SUP-LMB-01`). |
| `supplier_name` | `VARCHAR(120)` | `NOT NULL` | Cooperative or farmer group name. |
| `region_id` | `INT` | `NOT NULL`, `FK -> dim_region(region_id)` | Home production center reference. |
| `farm_area_ha` | `NUMERIC(8,2)` | `NOT NULL`, `CHECK (> 0)` | Active collective cultivation area in hectares (`18.60` - `84.50` ha). |
| `certification_status` | `VARCHAR(40)` | `NOT NULL` | Quality/compliance tier (`Organik SNI`, `Prima 3`, `GAP Terdaftar`, `Konvensional`). |

### 2.5 `fact_harvest_supply` (Core Supply Chain Fact Table)

Grain: one row per validated harvest dispatch batch (`batch_id`). Populated in Phase 2 ETL.

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `batch_id` | `VARCHAR(32)` | `PRIMARY KEY` | Unique batch identifier (`BCH-YYYYMM-NNNN`). |
| `harvest_date_key` | `INT` | `NOT NULL`, `FK -> dim_date(date_key)` | Foreign key to harvest calendar date. |
| `region_id` | `INT` | `NOT NULL`, `FK -> dim_region(region_id)` | Foreign key to origin production center. |
| `commodity_id` | `INT` | `NOT NULL`, `FK -> dim_commodity(commodity_id)` | Foreign key to harvested commodity. |
| `supplier_id` | `INT` | `NOT NULL`, `FK -> dim_supplier(supplier_id)` | Foreign key to supplying cooperative. |
| `quality_grade` | `CHAR(1)` | `NOT NULL`, `CHECK IN ('A', 'B', 'C')` | Standardized post-harvest sorting grade. |
| `harvested_kg` | `NUMERIC(12,2)` | `NOT NULL`, `CHECK (> 0)` | Gross harvested weight normalized to kilograms. |
| `delivered_kg` | `NUMERIC(12,2)` | `NOT NULL`, `CHECK (>= 0 AND <= harvested_kg)` | Net weight arriving at distribution hub in kilograms. |
| `shrinkage_kg` | `NUMERIC(12,2)` | `NOT NULL`, `CHECK (>= 0)` | Post-harvest weight loss (`harvested_kg - delivered_kg`). |
| `shrinkage_rate_pct` | `NUMERIC(5,2)` | `NOT NULL`, `CHECK (0..100)` | Percentage weight loss (`(shrinkage_kg / harvested_kg) * 100`). |
| `lead_time_hours` | `NUMERIC(6,2)` | `NOT NULL`, `CHECK (> 0)` | Elapsed farm-to-hub transit time in hours. |
| `selling_price_idr` | `NUMERIC(12,2)` | `NOT NULL`, `CHECK (> 0)` | Realized wholesale unit price in IDR per kg. |
| `gross_revenue_idr` | `NUMERIC(16,2)` | `NOT NULL` | Total batch revenue (`delivered_kg * selling_price_idr`). |
| `logistics_cost_idr` | `NUMERIC(16,2)` | `NOT NULL`, `CHECK (>= 0)` | Total transport, handling, and cold-chain cost in IDR. |
| `net_margin_idr` | `NUMERIC(16,2)` | `NOT NULL` | Batch contribution margin (`gross_revenue_idr - logistics_cost_idr`). |
| `loaded_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | UTC timestamp of warehouse upsert. |

### 2.6 `fact_daily_weather` (Daily Regional Weather Fact Table)

Grain: one row per `(date_key, region_id)` observation fetched from Open-Meteo Archive API in Phase 2.

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `weather_id` | `BIGSERIAL` | `PRIMARY KEY` | Surrogate weather record identifier. |
| `date_key` | `INT` | `NOT NULL`, `FK -> dim_date(date_key)` | Observation calendar date key. |
| `region_id` | `INT` | `NOT NULL`, `FK -> dim_region(region_id)` | Agricultural center reference. |
| `rainfall_mm` | `NUMERIC(8,2)` | `NOT NULL`, `CHECK (>= 0)` | Daily cumulative precipitation in millimeters. |
| `temp_mean_c` | `NUMERIC(5,2)` | `NOT NULL` | Daily mean air temperature in degrees Celsius. |
| `humidity_pct` | `NUMERIC(5,2)` | `CHECK (0..100)` | Daily mean relative humidity percentage. |
| `weather_condition` | `VARCHAR(40)` | `NOT NULL` | Derived weather category (e.g., `Cerah`, `Berawan`, `Hujan Ringan`, `Hujan Lebat`). |
| `fetched_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | UTC timestamp when fetched from Open-Meteo. |
| `UNIQUE(date_key, region_id)` | Table Constraint | `UNIQUE` | Guarantees idempotent upserts per region per day. |

### 2.7 `etl_pipeline_runs` (Pipeline Execution Audit Log)

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `run_id` | `VARCHAR(40)` | `PRIMARY KEY` | Unique pipeline execution identifier. |
| `started_at` | `TIMESTAMPTZ` | `NOT NULL` | Execution start timestamp (UTC). |
| `finished_at` | `TIMESTAMPTZ` | Nullable | Execution completion timestamp (UTC). |
| `status` | `VARCHAR(20)` | `NOT NULL`, `CHECK IN ('RUNNING', 'SUCCESS', 'PARTIAL_SUCCESS', 'FAILED')` | Run lifecycle status. |
| `raw_rows_extracted` | `INT` | `NOT NULL DEFAULT 0`, `CHECK (>= 0)` | Total raw CSV rows read across source files. |
| `clean_rows_loaded` | `INT` | `NOT NULL DEFAULT 0`, `CHECK (>= 0)` | Validated rows upserted into `fact_harvest_supply`. |
| `quarantined_rows` | `INT` | `NOT NULL DEFAULT 0`, `CHECK (>= 0)` | Fatal invalid rows diverted to `etl_quarantine_logs`. |
| `duplicate_rows_removed` | `INT` | `NOT NULL DEFAULT 0`, `CHECK (>= 0)` | Exact duplicate batch rows deduplicated during transform. |
| `api_records_fetched` | `INT` | `NOT NULL DEFAULT 0`, `CHECK (>= 0)` | Daily weather records fetched from Open-Meteo. |
| `duration_seconds` | `NUMERIC(8,2)` | `CHECK (IS NULL OR >= 0)` | Total runtime duration in seconds. |
| `trigger_source` | `VARCHAR(32)` | `NOT NULL DEFAULT 'manual'` | Trigger origin (`manual`, `github_actions`, `backfill`). |
| `notes` | `TEXT` | Nullable | Optional diagnostic or operator summary. |

### 2.8 `etl_quarantine_logs` (Rejected Raw Records Audit Table)

| Column | Data Type | Constraints | Description |
| :--- | :--- | :--- | :--- |
| `quarantine_id` | `BIGSERIAL` | `PRIMARY KEY` | Surrogate quarantine record identifier. |
| `run_id` | `VARCHAR(40)` | `NOT NULL`, `FK -> etl_pipeline_runs(run_id) ON DELETE CASCADE` | Pipeline run that rejected the row. |
| `source_file` | `VARCHAR(160)` | `NOT NULL` | Source CSV filename where the defect originated. |
| `raw_batch_id` | `VARCHAR(64)` | Nullable | Original `batch_id` value (NULL/empty when missing). |
| `error_reason` | `VARCHAR(160)` | `NOT NULL` | Machine-readable validation failure code/reason. |
| `raw_payload_json` | `JSONB` | `NOT NULL` | Exact unmodified raw row payload preserved for forensics. |
| `quarantined_at` | `TIMESTAMPTZ` | `NOT NULL DEFAULT NOW()` | UTC timestamp of quarantine insertion. |

---

## 3. B-Tree Indexing Strategy

| Index Name | Target Table & Columns | Performance Rationale |
| :--- | :--- | :--- |
| `idx_dim_supplier_region` | `dim_supplier (region_id)` | Accelerates regional supplier lookup filters and dimension joins. |
| `idx_fact_harvest_date` | `fact_harvest_supply (harvest_date_key)` | Optimizes time-series aggregations, monthly rollups, and date-range slicers. |
| `idx_fact_harvest_region` | `fact_harvest_supply (region_id)` | Accelerates regional harvest volume, shrinkage, and margin rollups. |
| `idx_fact_harvest_commodity` | `fact_harvest_supply (commodity_id)` | Accelerates commodity-level KPI views and comparison charts. |
| `idx_fact_harvest_supplier` | `fact_harvest_supply (supplier_id)` | Supports supplier scorecard rankings and certification benchmarking. |
| `idx_fact_harvest_date_region` | `fact_harvest_supply (harvest_date_key, region_id)` | Composite index accelerating fact-to-weather joins (`fact_harvest_supply` x `fact_daily_weather`) on date and region. |
| `idx_fact_weather_date_region` | `fact_daily_weather (date_key, region_id)` | Composite index matching weather-to-harvest correlation joins and daily climate queries. |
| `idx_fact_weather_region` | `fact_daily_weather (region_id)` | Speeds up regional rainfall trend filters without full table scans. |
| `idx_pipeline_runs_started_at` | `etl_pipeline_runs (started_at DESC)` | Serves "latest ETL run status" health cards in O(log n) index-only order. |
| `idx_quarantine_run_id` | `etl_quarantine_logs (run_id)` | Speeds up drill-down inspection of quarantined records for a specific pipeline run and supports `ON DELETE CASCADE`. |
| `idx_quarantine_error_reason` | `etl_quarantine_logs (error_reason)` | Accelerates data-quality root-cause breakdown charts by defect category. |

---

## 4. Master Reference Data Catalog

### 4.1 Production Centers (`dim_region` — 6 Rows)

| Code | Region | Province | Latitude | Longitude | Elevation (m) | Primary Agronomic Profile |
| :--- | :--- | :--- | ---: | ---: | ---: | :--- |
| `REG-LMB` | Lembang | Jawa Barat | -6.811700 | 107.617500 | 1312 | Highland horticulture & Java Preanger Arabica |
| `REG-GRT` | Garut | Jawa Barat | -7.227900 | 107.908700 | 717 | Slope horticulture (potato, chili) & Garut Arabica |
| `REG-DNG` | Dieng | Jawa Tengah | -7.206700 | 109.908300 | 2093 | High-altitude Granola potato hub, highland chili, Arabica |
| `REG-BRB` | Brebes | Jawa Tengah | -6.873100 | 109.042200 | 5 | National shallot (bawang merah) hub, lowland chili & rice |
| `REG-BTU` | Batu | Jawa Timur | -7.871100 | 112.526900 | 897 | East Java highland vegetables & Arjuno Arabica |
| `REG-KRW` | Karawang | Jawa Barat | -6.322700 | 107.337600 | 18 | West Java rice granary (`Beras Pandan Wangi`) |

### 4.2 Strategic Commodities (`dim_commodity` — 5 Rows)

| Code | Commodity | Category | Shelf Life (Days) | Target Shrinkage (%) | Base Price (IDR/kg) |
| :--- | :--- | :--- | ---: | ---: | ---: |
| `KOP-ARB` | Kopi Arabika | Perkebunan | 180 | 2.50 | 88,000.00 |
| `KNT-GRN` | Kentang Granola | Hortikultura | 30 | 5.00 | 16,500.00 |
| `CBM-KRT` | Cabai Merah Keriting | Hortikultura | 7 | 9.00 | 44,000.00 |
| `BWG-MRH` | Bawang Merah | Hortikultura | 45 | 4.50 | 34,000.00 |
| `BRS-PDW` | Beras Pandan Wangi | Pangan Pokok | 180 | 1.50 | 15,800.00 |

### 4.3 Partner Cooperatives (`dim_supplier` — 18 Rows)

| Code | Cooperative Name | Region | Farm Area (ha) | Certification |
| :--- | :--- | :--- | ---: | :--- |
| `SUP-LMB-01` | Gapoktan Tani Makmur Cikole | `REG-LMB` | 38.50 | Organik SNI |
| `SUP-LMB-02` | KUD Sari Tani Suntenjaya | `REG-LMB` | 54.20 | Prima 3 |
| `SUP-LMB-03` | Poktan Mitra Horti Cibodas | `REG-LMB` | 26.80 | GAP Terdaftar |
| `SUP-GRT-01` | Gapoktan Cikuray Lestari Cikajang | `REG-GRT` | 62.40 | Organik SNI |
| `SUP-GRT-02` | KUD Harapan Tani Cisurupan | `REG-GRT` | 47.00 | Prima 3 |
| `SUP-GRT-03` | Poktan Karya Mulya Bayongbong | `REG-GRT` | 29.50 | Konvensional |
| `SUP-DNG-01` | KUD Harapan Jaya Wonosobo | `REG-DNG` | 71.30 | Prima 3 |
| `SUP-DNG-02` | Gapoktan Dataran Tinggi Kejajar | `REG-DNG` | 44.60 | GAP Terdaftar |
| `SUP-DNG-03` | Poktan Sumber Rejeki Batur | `REG-DNG` | 31.90 | Konvensional |
| `SUP-BRB-01` | Poktan Subur Mandiri Wanasari | `REG-BRB` | 58.70 | GAP Terdaftar |
| `SUP-BRB-02` | Gapoktan Bawang Sejahtera Larangan | `REG-BRB` | 76.50 | Prima 3 |
| `SUP-BRB-03` | KUD Tani Jaya Bulakamba | `REG-BRB` | 41.20 | Konvensional |
| `SUP-BTU-01` | Gapoktan Sumber Brantas Bumiaji | `REG-BTU` | 49.80 | Organik SNI |
| `SUP-BTU-02` | KUD Karya Sejahtera Pujon | `REG-BTU` | 66.10 | Prima 3 |
| `SUP-BTU-03` | Poktan Agro Lestari Junrejo | `REG-BTU` | 18.60 | GAP Terdaftar |
| `SUP-KRW-01` | Gapoktan Sri Makmur Rengasdengklok | `REG-KRW` | 84.50 | Prima 3 |
| `SUP-KRW-02` | KUD Lumbung Padi Telagasari | `REG-KRW` | 79.20 | GAP Terdaftar |
| `SUP-KRW-03` | Poktan Sawah Berkah Cilamaya | `REG-KRW` | 52.00 | Konvensional |

---

## 5. Raw Operational CSV Specification & Dirty Data Anomaly Catalog

Raw operational logs are generated deterministically (`seed=42`) by `etl/generate_raw_data.py` across 12 monthly files (`data/raw/harvest_logs_2025_11.csv` through `data/raw/harvest_logs_2026_10.csv`), accompanied by `data/raw/_generation_manifest.json`.

### 5.1 Raw CSV Columns

`batch_id`, `harvest_date`, `region_code`, `commodity_code`, `supplier_code`, `quality_grade`, `harvested_qty`, `delivered_qty`, `weight_unit`, `lead_time_hours`, `selling_price_idr`, `logistics_cost_idr`

### 5.2 Controlled Anomaly Injection Catalog (~8.0% Total Raw Rows)

All 5 anomaly groups are injected on mutually exclusive row sets for transparent Phase 2 ETL verification:

| # | Anomaly Category | Target Rate | Raw Data Pattern / Examples | Required Phase 2 ETL Action |
| :--- | :--- | :---: | :--- | :--- |
| 1 | `exact_duplicate_batch` | ~1.5% | Identical duplicate row with same `batch_id` and column values. | Deduplicate on `batch_id`; increment `duplicate_rows_removed` in `etl_pipeline_runs`. |
| 2 | `mixed_weight_units` | ~2.0% | `weight_unit` varies across `KG`, `kilo`, `kuintal` (x100 kg), and `ton` (x1000 kg) with values scaled to unit. | Normalize `harvested_qty` and `delivered_qty` into `harvested_kg` / `delivered_kg` (`1 kuintal = 100 kg`, `1 ton = 1000 kg`). |
| 3 | `inconsistent_date_format` | ~1.5% | `harvest_date` formatted as `DD/MM/YYYY`, `DD-Mon-YYYY`, or padded with leading/trailing spaces. | Strip whitespace and parse multi-format dates into canonical `DATE` / `harvest_date_key`. |
| 4 | `dirty_text_casing` | ~1.5% | `quality_grade` (`grade a`, ` B `, `Grade-C`) and/or `region_code` (`reg-lmb `, ` Reg-Grt`). | Trim, normalize case, extract canonical single-letter grade (`A`/`B`/`C`) and uppercase `region_code`. |
| 5 | `quarantine_fatal_rows` | ~1.5% | Four fatal defect subtypes rotated evenly: (a) `harvested_qty <= 0`, (b) `delivered_qty > harvested_qty`, (c) blank `batch_id`, (d) unknown `commodity_code` (`UNK-999`). | Reject from `fact_harvest_supply`; log exact raw JSON payload into `etl_quarantine_logs` with structured `error_reason`. |

---

## 6. Validation & Integrity Rules Summary

1. **Idempotency:** Schema DDL uses `CREATE TABLE IF NOT EXISTS` / `CREATE INDEX IF NOT EXISTS`. Dimension seeding uses `ON CONFLICT (...) DO UPDATE SET ...` on natural business keys (`date_key`, `region_code`, `commodity_code`, `supplier_code`), ensuring repeated executions never duplicate rows.
2. **Physical Conservation:** `delivered_kg` must satisfy `0 <= delivered_kg <= harvested_kg`, and `harvested_kg > 0`.
3. **Referential Completeness:** Every `fact_harvest_supply` row must resolve valid foreign keys in `dim_date`, `dim_region`, `dim_commodity`, and `dim_supplier`.
4. **Financial Precision:** Unit prices use `NUMERIC(12,2)` and aggregated IDR values (`gross_revenue_idr`, `logistics_cost_idr`, `net_margin_idr`) use `NUMERIC(16,2)` to eliminate floating-point drift.
5. **Credential Hygiene:** `.env` is excluded via `.gitignore`; Python logs only emit masked connection URIs via `mask_database_url()`.

---

## 7. Locked UI/UX Design Token Registry (Phase 3-4 Reference)

The following visual system (*Warm Obsidian Spatial Glass*) is locked for Phase 3-4 frontend implementation (React + Vite + TypeScript + Tailwind CSS + Framer Motion + Recharts + Lucide Icons + SheetJS on Cloudflare Pages) and is documented here as the canonical architectural contract.

```css
:root {
  --bg-ambient-start: #161412;
  --bg-ambient-end: #24201C;
  --surface-glass-main: rgba(26, 24, 22, 0.72);
  --surface-glass-card: rgba(38, 35, 32, 0.58);
  --border-specular: rgba(255, 255, 255, 0.10);
  --text-primary: #F5F2EB;
  --text-secondary: #A39D93;
  --accent-emerald: #34D399;
  --accent-amber: #E5A952;
  --accent-crimson: #E05D5D;
  --accent-steel: #7FA6B8;
}
```

- **Motion Curve:** `cubic-bezier(0.22, 1, 0.36, 1)`
- **Spacing & Typography:** Strict 4px/8px spatial grid, `font-variant-numeric: tabular-nums` on all KPI and financial figures.
- **Iconography & Visual Hygiene:** Lucide Icons only; zero emojis, zero sparkles icons, zero purple-blue gradients.
- **Required Interactive States:** Real Skeleton Loading states, informative Empty states, and recoverable Error states across all data views.
