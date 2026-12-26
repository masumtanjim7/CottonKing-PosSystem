export function formatBDT(value: number | string | null | undefined): string {
  const numeric = typeof value === "number" ? value : Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  return `৳${safe.toLocaleString("en-BD", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

export function formatCompactBDT(value: number | string): string {
  const numeric = typeof value === "number" ? value : Number(value ?? 0);
  const safe = Number.isFinite(numeric) ? numeric : 0;
  if (Math.abs(safe) >= 1_000_000) {
    return `৳${(safe / 1_000_000).toFixed(1)}M`;
  }
  if (Math.abs(safe) >= 1_000) {
    return `৳${(safe / 1_000).toFixed(1)}k`;
  }
  return `৳${safe.toFixed(0)}`;
}

export function formatShortDate(isoDate: string): string {
  const parts = isoDate.split("-");
  if (parts.length !== 3) return isoDate;
  const date = new Date(Number(parts[0]), Number(parts[1]) - 1, Number(parts[2]));
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}
