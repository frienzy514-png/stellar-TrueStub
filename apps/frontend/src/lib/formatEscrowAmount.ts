import { formatCurrency } from "./utils";

/**
 * Formats a numeric amount with a currency label — avoids `$` + `USDC` mismatch.
 *
 * Delegates to the shared `formatCurrency` helper so escrow amounts use the
 * same consistent currency formatting and handle invalid amounts safely.
 */
export function formatEscrowAmount(amount: number, currency: string): string {
  return formatCurrency(amount, currency);
}