"""Multi-source extraction layer for AgroChain ETL pipeline.

Extracts:
  1. Monthly raw operational harvest CSVs from `data/raw/harvest_logs_*.csv`
     preserving exact raw strings and source-file provenance.
  2. Live historical daily weather observations from Open-Meteo Archive API
     for all 6 agricultural production centers with retry and polite pacing.
"""

from __future__ import annotations

import logging
import time
from pathlib import Path
from typing import Any

import pandas as pd
import requests

from etl.config import RAW_DATA_DIR, get_open_meteo_base_url

logger = logging.getLogger(__name__)

OPEN_METEO_DAILY_FIELDS = (
    "weather_code,temperature_2m_mean,precipitation_sum,relative_humidity_2m_mean"
)
OPEN_METEO_TIMEZONE = "Asia/Jakarta"


def extract_raw_harvest_csvs(raw_dir: Path = RAW_DATA_DIR) -> pd.DataFrame:
    """Read all chronological raw harvest CSV files as raw strings with provenance."""
    csv_files = sorted(raw_dir.glob("harvest_logs_*.csv"))
    if not csv_files:
        raise FileNotFoundError(
            f"No raw harvest CSV files matching 'harvest_logs_*.csv' found in {raw_dir}"
        )

    frames: list[pd.DataFrame] = []
    for csv_path in csv_files:
        df = pd.read_csv(csv_path, dtype=str, keep_default_na=False)
        df["_source_file"] = csv_path.name
        df["_raw_row_number"] = range(1, len(df) + 1)
        frames.append(df)
        logger.debug("Extracted %d raw rows from %s", len(df), csv_path.name)

    combined = pd.concat(frames, ignore_index=True)
    logger.info(
        "Extracted %d total raw harvest rows across %d CSV files.",
        len(combined),
        len(csv_files),
    )
    return combined


def _fetch_region_weather_with_retry(
    session: requests.Session,
    base_url: str,
    params: dict[str, Any],
    region_code: str,
    timeout_seconds: int = 30,
    max_retries: int = 3,
) -> dict[str, Any]:
    """Fetch Open-Meteo JSON payload for one region with exponential backoff."""
    last_exc: Exception | None = None

    for attempt in range(1, max_retries + 1):
        try:
            response = session.get(base_url, params=params, timeout=timeout_seconds)
            if response.status_code == 200:
                payload = response.json()
                if "daily" not in payload or "time" not in payload["daily"]:
                    raise ValueError(
                        f"Open-Meteo response missing 'daily.time' for region {region_code}"
                    )
                return payload

            if response.status_code in {429, 500, 502, 503, 504} and attempt < max_retries:
                backoff = float(2 ** (attempt - 1))
                logger.warning(
                    "Open-Meteo HTTP %d for %s (attempt %d/%d); retrying in %.1fs.",
                    response.status_code,
                    region_code,
                    attempt,
                    max_retries,
                    backoff,
                )
                time.sleep(backoff)
                continue

            response.raise_for_status()
        except (requests.RequestException, ValueError) as exc:
            last_exc = exc
            if attempt < max_retries:
                backoff = float(2 ** (attempt - 1))
                logger.warning(
                    "Open-Meteo request error for %s (attempt %d/%d): %s; retrying in %.1fs.",
                    region_code,
                    attempt,
                    max_retries,
                    exc,
                    backoff,
                )
                time.sleep(backoff)
            else:
                break

    raise RuntimeError(
        f"Failed to fetch Open-Meteo weather data for {region_code} after "
        f"{max_retries} attempts: {last_exc}"
    ) from last_exc


def extract_open_meteo_weather(
    regions: list[dict[str, Any]],
    start_date: str,
    end_date: str,
    base_url: str | None = None,
    delay_seconds: float = 0.3,
    timeout_seconds: int = 30,
    max_retries: int = 3,
) -> pd.DataFrame:
    """Fetch live daily historical weather data from Open-Meteo Archive API."""
    if not regions:
        raise ValueError("regions list must not be empty when extracting weather data.")

    endpoint = (base_url or get_open_meteo_base_url()).strip()
    records: list[dict[str, Any]] = []

    with requests.Session() as session:
        session.headers.update({"User-Agent": "AgroChain-ETL/1.0"})
        for idx, region in enumerate(regions):
            region_id = int(region["region_id"])
            region_code = str(region["region_code"])
            params = {
                "latitude": float(region["latitude"]),
                "longitude": float(region["longitude"]),
                "start_date": start_date,
                "end_date": end_date,
                "daily": OPEN_METEO_DAILY_FIELDS,
                "timezone": OPEN_METEO_TIMEZONE,
            }

            payload = _fetch_region_weather_with_retry(
                session=session,
                base_url=endpoint,
                params=params,
                region_code=region_code,
                timeout_seconds=timeout_seconds,
                max_retries=max_retries,
            )

            daily = payload["daily"]
            times = daily.get("time", [])
            rainfalls = daily.get("precipitation_sum", [None] * len(times))
            temps = daily.get("temperature_2m_mean", [None] * len(times))
            humidities = daily.get("relative_humidity_2m_mean", [None] * len(times))
            codes = daily.get("weather_code", [None] * len(times))

            for day_idx, weather_date in enumerate(times):
                records.append(
                    {
                        "region_id": region_id,
                        "region_code": region_code,
                        "weather_date": weather_date,
                        "rainfall_mm": rainfalls[day_idx] if day_idx < len(rainfalls) else None,
                        "temp_mean_c": temps[day_idx] if day_idx < len(temps) else None,
                        "humidity_pct": humidities[day_idx] if day_idx < len(humidities) else None,
                        "weather_code": codes[day_idx] if day_idx < len(codes) else None,
                    }
                )

            logger.info(
                "Fetched %d daily weather observations for %s (%s to %s).",
                len(times),
                region_code,
                start_date,
                end_date,
            )

            if delay_seconds > 0 and idx < len(regions) - 1:
                time.sleep(delay_seconds)

    weather_df = pd.DataFrame(
        records,
        columns=[
            "region_id",
            "region_code",
            "weather_date",
            "rainfall_mm",
            "temp_mean_c",
            "humidity_pct",
            "weather_code",
        ],
    )
    logger.info(
        "Extracted %d total live Open-Meteo weather observations across %d regions.",
        len(weather_df),
        len(regions),
    )
    return weather_df
