# AgroChain — Harvest & Supply Analytics Platform

End-to-end Indonesian agribusiness Data Engineering and Analytics platform ingesting dirty multi-month harvest logs alongside live Open-Meteo Archive weather data into a Neon PostgreSQL Star Schema. Serves reconciled analytical SQL views through Cloudflare Pages Functions into a Warm Obsidian Spatial Glass executive dashboard with 4-sheet client-side Excel (`.xlsx`) reporting.

| Resource | Location / Target |
| :--- | :--- |
| Live Dashboard (Cloudflare Pages) | [https://agrochain.hendrahernawan.my.id](https://agrochain.hendrahernawan.my.id) |
| Warehouse Star Schema DDL | `sql/01_schema.sql` |
| Analytical SQL Views (5 Views) | `sql/02_analytical_views.sql` |
| Curated Business Insights SQL (6 Queries) | `sql/03_business_insights.sql` |
| Data Dictionary & ERD | `docs/DATA_DICTIONARY.md` |
| Automated ETL Workflow (GitHub Actions) | `.github/workflows/etl_pipeline.yml` |

---

## 1. System Architecture

```mermaid
flowchart LR
    A["12 Monthly Raw CSVs<br/>(3,972 Rows, 8.06% Dirty)"] --> C["Python 3.11 ETL Engine<br/>extract -> transform -> load"]
    B["Open-Meteo Archive API<br/>(6 Regions x 365 Days)"] --> C
    C -->|"60 Fatal Rows (JSONB)"| D["etl_quarantine_logs &<br/>etl_pipeline_runs"]
    C -->|"Idempotent UPSERT"| E["Neon PostgreSQL Star Schema<br/>4 Dimensions + 2 Fact Tables"]
    E --> F["5 Analytical SQL Views<br/>CTE, LAG, RANK, Anti-Fan-Out"]
    F --> G["6 Cloudflare Pages Functions<br/>@neondatabase/serverless"]
    G --> H["React + Vite + Recharts UI<br/>Warm Obsidian Spatial Glass"]
    G --> I["SheetJS Browser Export<br/>4-Sheet .xlsx Workbook"]
```

---

## 2. Verified Live Business Insights (Neon PostgreSQL)

All figures below are reconciled directly against live `fact_harvest_supply` (`3,852` validated batches across `2025-11` to `2026-10`) and `fact_daily_weather` (`2,190` Open-Meteo records across 6 Java production centers) with **`0.00` cross-view delta** (zero join fan-out).

| Executive KPI / Finding | Verified Live Value | Operational Takeaway |
| :--- | :--- | :--- |
| Total Harvested Volume | `7,736.6 ton` (`7,736,622.71 kg`) | `7,418.2 ton` net delivered across `3,852` validated batches |
| Total 12-Month Net Margin | `Rp 189,05 Miliar` (`Rp 189,052,085,592`) | Reconciled identically across monthly, regional, and commodity views |
| Weighted Shrinkage Rate | `4.12%` (`50.52%` Grade A Share) | Computed strictly via `SUM(shrinkage_kg) / SUM(harvested_kg)` |
| Top Production Center | `Karawang (REG-KRW)` — `Rp 49,02 Miliar` | Ranked `#1` margin with lowest shrinkage (`1.87%`) across `Beras Pandan Wangi` |
| Highest Risk Commodity | `Cabai Merah Keriting (CBM-KRT)` — `AT_RISK` | Actual shrinkage `10.34%` vs `9.00%` target (`+1.34%` variance, 7-day shelf life) |
| Seasonal Weather Impact | `Hujan 4.96%` vs `Kemarau 3.28%` shrinkage | `+1.68` percentage point post-harvest spoilage surge during rainy season (`13,729.1 mm` total rain) |
| Shrinkage Anomaly Leakage | `57` supplier-commodity pairs | Estimated `Rp 1,61 Miliar` (`Rp 1,605,961,879`) excess loss ranked by `DENSE_RANK()` |

---

## 3. Data Quality & Pipeline Governance Metrics

The ETL engine enforces strict quarantine-before-deduplication ordering (preventing blank `batch_id` rows from being miscounted as duplicates), normalizes mixed Indonesian mass units (`kg`, `kilo`, `kuintal`, `ton`), parses multi-format dates, and persists raw JSONB forensic payloads for every rejected row.

| Pipeline Stage | Verified Count | Governance Rule |
| :--- | ---: | :--- |
| Raw Rows Extracted | `3,972` | 12 monthly files (`harvest_logs_2025_11.csv` to `2026_10.csv`) |
| Exact Duplicates Removed | `60` | Deduplicated on trimmed non-empty `batch_id` (`keep='first'`) |
| Quarantined Fatal Rows | `60` | `15` `missing_batch_id`, `15` `non_positive_harvest_qty`, `15` `delivered_exceeds_harvested`, `15` `unknown_commodity_code` |
| Clean Harvest Facts Loaded | `3,852` | Idempotent `ON CONFLICT (batch_id) DO UPDATE` into `fact_harvest_supply` |
| Live Weather Facts Loaded | `2,190` | Live Open-Meteo Archive API (`6` regions x `365` days), `ON CONFLICT (date_key, region_id) DO UPDATE` |
| Automated Unit Tests | `32 / 32 PASS` | Offline `pytest` suite (`tests/test_transform.py`) with zero DB dependency |
| Pooler Compatibility | `prepare_threshold=None` | Verified across consecutive live runs on Neon `-pooler` (`PgBouncer` transaction mode) |

---

## 4. Tech Stack Matrix

| Layer | Technology | Architectural Rationale |
| :--- | :--- | :--- |
| Cloud Data Warehouse | Neon PostgreSQL (`neondb`, AWS `ap-southeast-1`) | Serverless PostgreSQL supporting strict PK/FK/CHECK constraints, JSONB quarantine logs, and window functions |
| Multi-Source ETL Engine | Python 3.11, `psycopg` v3 (`binary`), Pandas, NumPy, Requests | Modular extraction, deterministic cleaning, batch `executemany` upserts, and zero-credential-leak logging |
| Analytical SQL Layer | PostgreSQL Views (`CTE`, `LAG()`, `RANK()`, `DENSE_RANK()`, `CASE WHEN`) | Isolates multi-grain harvest and weather aggregations in separate CTEs to guarantee `0.00` fan-out error |
| Automated CI/CD | GitHub Actions (`cron` weekly + `workflow_dispatch`) | Runs `pytest`, schema verification, and incremental live ETL runs using `secrets.DATABASE_URL` |
| Edge API Runtime | Cloudflare Pages Functions + `@neondatabase/serverless` | Zero-cold-start HTTP SQL driver with allowlist parameter validation and parameterized tagged SQL templates |
| Frontend Dashboard | React 18, Vite 6, TypeScript, Tailwind CSS v4, Framer Motion, Recharts, Lucide | Warm Obsidian Spatial Glass UI with desktop icon rail, mobile bottom dock, skeleton/empty/error states |
| Browser Reporting | SheetJS (`xlsx`) | Generates formatted 4-sheet `.xlsx` executive workbooks client-side directly from `/api/export-data` |

---

## 5. Local Setup & Cloudflare Pages Deployment Guide

### 5.1 Environment Configuration

Create `.env` in the repository root using `.env.example` as a template:

```bash
cp .env.example .env
# Populate DATABASE_URL with your Neon PostgreSQL pooled connection string
```

### 5.2 Run Python ETL, Unit Tests & Analytical Views

```bash
# Provision Python 3.11 virtual environment
python -m venv .venv
# Windows PowerShell: .\.venv\Scripts\Activate.ps1
# macOS / Linux:      source .venv/bin/activate

pip install -r etl/requirements.txt

# 1. Initialize 8-table Star Schema & seed 4 dimensions (idempotent)
python etl/init_db.py

# 2. Run 32 offline transformation unit tests
pytest -v

# 3. Execute live multi-source ETL (12 CSVs + live Open-Meteo API -> Neon)
python -m etl.run_pipeline --trigger-source manual

# 4. Deploy 5 Analytical SQL Views & verify 0.00 reconciliation delta
python etl/apply_views.py
```

### 5.3 Run Web Dashboard & Cloudflare Pages Functions Locally

```bash
cd web
npm install
npm run typecheck
npm run build

# Copy root .env to web/.dev.vars (gitignored) for local Wrangler Edge runtime
cp ../.env .dev.vars
npm run cf:dev
# Open http://127.0.0.1:8788
```

### 5.4 Cloudflare Pages Production Deployment Settings

Connect the GitHub repository (`projectndro-25/agrochain-data-platform`) in Cloudflare Pages with the following exact configuration:

- **Framework preset:** `Vite` (or `None`)
- **Root directory:** `web`
- **Build command:** `npm run build`
- **Build output directory:** `dist`
- **Functions directory:** Auto-detected at `web/functions/`
- **Environment variables (Production & Preview):**
  - `DATABASE_URL` = Neon PostgreSQL pooled connection string (`sslmode=require&channel_binding=require`)
- **GitHub Actions Repository Secret:**
  - `DATABASE_URL` configured under *Settings -> Secrets and variables -> Actions* to power `.github/workflows/etl_pipeline.yml`.
