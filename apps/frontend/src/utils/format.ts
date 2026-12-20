/**
 * Shared formatting helpers for frontend components.
 *
 * Several ticket-listing / escrow components import these from "@/utils/format".
 */

const FIAT_SYMBOLS = new Set(["$", "€", "£", "¥", "₡"]);

/**
 * Formats an amount as currency.
 *
 * - `formatCurrency(120.5)` → `$120.50`
 * - `formatCurrency(120.5, "USDC")` → `USDC 120.50`
 * - `formatCurrency(null)` → `$0.00`
 */
export function formatCurrency(
  value?: number | null,
  currency?: string | null
): string {
  const amount =
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  const formatted = amount.toLocaleString("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });

  if (!currency) return `$${formatted}`;
  if (FIAT_SYMBOLS.has(currency)) return `${currency}${formatted}`;
  return `${currency} ${formatted}`;
}

/**
 * Formats a date defensively, returning a placeholder for missing/invalid input.
 *
 * - `formatDateSafe("2025-04-01")` → localized date string
 * - `formatDateSafe(undefined)` → `-`
 */
export function formatDateSafe(
  value?: string | number | Date | null,
  options?: Intl.DateTimeFormatOptions
): string {
  if (value === null || value === undefined || value === "") return "-";

  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return new Intl.DateTimeFormat("en-US", options).format(date);
}
