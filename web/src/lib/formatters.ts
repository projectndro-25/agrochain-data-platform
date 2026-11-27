const idrFormatter = new Intl.NumberFormat("id-ID", {
  style: "currency",
  currency: "IDR",
  maximumFractionDigits: 0,
});

const numberFormatter = new Intl.NumberFormat("id-ID", {
  maximumFractionDigits: 1,
});

const decimalFormatter = new Intl.NumberFormat("id-ID", {
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

export function formatIDR(value: number): string {
  if (!Number.isFinite(value)) {
    return "Rp 0";
  }
  return idrFormatter.format(value);
}

export function formatCompactIDR(value: number): string {
  if (!Number.isFinite(value)) {
    return "Rp 0";
  }
  const absVal = Math.abs(value);
  const sign = value < 0 ? "-" : "";

  if (absVal >= 1_000_000_000_000) {
    return `${sign}Rp ${decimalFormatter.format(absVal / 1_000_000_000_000)} T`;
  }
  if (absVal >= 1_000_000_000) {
    return `${sign}Rp ${decimalFormatter.format(absVal / 1_000_000_000)} M`;
  }
  if (absVal >= 1_000_000) {
    return `${sign}Rp ${decimalFormatter.format(absVal / 1_000_000)} Jt`;
  }
  return idrFormatter.format(value);
}

export function formatWeightKg(kg: number): string {
  if (!Number.isFinite(kg)) {
    return "0 kg";
  }
  if (Math.abs(kg) >= 1_000) {
    return `${numberFormatter.format(kg / 1_000)} ton`;
  }
  return `${numberFormatter.format(kg)} kg`;
}

export function formatPercent(value: number | null, showSign = false): string {
  if (value === null || !Number.isFinite(value)) {
    return "-";
  }
  const prefix = showSign && value > 0 ? "+" : "";
  return `${prefix}${value.toFixed(2)}%`;
}

export function formatDateTimeWIB(isoString: string | null): string {
  if (!isoString) {
    return "-";
  }
  const dt = new Date(isoString);
  if (Number.isNaN(dt.getTime())) {
    return "-";
  }
  const formatted = new Intl.DateTimeFormat("id-ID", {
    timeZone: "Asia/Jakarta",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: false,
  }).format(dt);
  return `${formatted} WIB`;
}
