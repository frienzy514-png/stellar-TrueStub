import { type ClassValue, clsx } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

export type DateInput = Date | string | number | null | undefined;

const DEFAULT_DATE_FALLBACK = "—";
const DEFAULT_CURRENCY_FALLBACK = "—";

const CURRENCY_STYLE_CODES = new Set([
  "USD",
  "EUR",
  "GBP",
  "MXN",
  "CRC",
]);

export function formatDateSafe(
  value: DateInput,
  fallback: string = DEFAULT_DATE_FALLBACK,
): string {
  if (value === null || value === undefined || value === "") {
    return fallback;
  }

  let date: Date;

  if (value instanceof Date) {
    date = value;
  } else if (typeof value === "number") {
    if (!Number.isFinite(value)) {
      return fallback;
    }
    date = new Date(value);
  } else if (typeof value === "string") {
    const trimmed = value.trim();
    if (!trimmed) {
      return fallback;
    }
    date = new Date(trimmed);
  } else {
    return fallback;
  }

  if (Number.isNaN(date.getTime())) {
    return fallback;
  }

  try {
    return new Intl.DateTimeFormat("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
    }).format(date);
  } catch {
    return fallback;
  }
}

export function formatCurrency(
  amount: number | string | null | undefined,
  currency: string | null | undefined = "USD",
  fallback: string = DEFAULT_CURRENCY_FALLBACK,
): string {
  if (amount === null || amount === undefined || amount === "") {
    return fallback;
  }

  const numericAmount =
    typeof amount === "number" ? amount : Number(String(amount).trim());

  if (!Number.isFinite(numericAmount)) {
    return fallback;
  }

  const code = (currency ?? "USD").toString().trim().toUpperCase() || "USD";

  if (CURRENCY_STYLE_CODES.has(code)) {
    try {
      return new Intl.NumberFormat("en-US", {
        style: "currency",
        currency: code,
        minimumFractionDigits: 2,
        maximumFractionDigits: 2,
      }).format(numericAmount);
    } catch {
      // Fall through to plain code formatting below.
    }
  }

  try {
    const formattedAmount = new Intl.NumberFormat("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    }).format(numericAmount);
    return `${formattedAmount} ${code}`;
  } catch {
    return `${numericAmount} ${code}`;
  }
}

export function formatListingPrice(
  amount: number | string | null | undefined,
  currency: string | null | undefined = "USD",
  fallback: string = DEFAULT_CURRENCY_FALLBACK,
): string {
  return formatCurrency(amount, currency, fallback);
}