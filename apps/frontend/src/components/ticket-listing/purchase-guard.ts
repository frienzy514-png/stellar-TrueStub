/**
 * Client-side guard for purchase actions on ticket listings.
 *
 * Mirrors the backend listing validation (see
 * apps/backend/src/services/listing-fraud.service.ts): a listing is only
 * actionable while its status is one of the active statuses
 * (`active` / `pending` / `reserved`). Terminal statuses such as `sold`,
 * `cancelled`, and `expired` must never start checkout, and neither may a
 * listing whose event date has already passed.
 */

/** Statuses the backend treats as active/actionable. */
export const PURCHASABLE_LISTING_STATUSES = [
  "active",
  "pending",
  "reserved",
] as const;

/** Terminal statuses the backend treats as inactive (not actionable). */
export const BLOCKED_LISTING_STATUSES = [
  "sold",
  "cancelled",
  "canceled",
  "expired",
  "inactive",
  "closed",
] as const;

export interface ListingAvailabilityInput {
  /** Listing status from the API (e.g. "active", "sold", "expired"). */
  status?: string | null;
  /** Date (or timestamp) of the event the ticket is for. */
  eventDate?: string | number | Date | null;
  /** Optional listing expiry timestamp. */
  expiresAt?: string | number | Date | null;
  /** Seat/date availability reported by the availability checker. */
  isAvailable?: boolean;
}

function normalizeStatus(status?: string | null): string {
  return (status ?? "").trim().toLowerCase();
}

function toDate(value?: string | number | Date | null): Date | null {
  if (value === null || value === undefined || value === "") return null;
  const date = value instanceof Date ? value : new Date(value);
  return Number.isNaN(date.getTime()) ? null : date;
}

/** True when the listing's event has already started/ended. */
export function isListingExpired({
  eventDate,
  expiresAt,
}: ListingAvailabilityInput): boolean {
  const now = new Date();
  const event = toDate(eventDate);
  const expiry = toDate(expiresAt);
  return (event !== null && event.getTime() <= now.getTime()) ||
    (expiry !== null && expiry.getTime() <= now.getTime());
}

/**
 * True when the listing can start checkout: active status, not expired, and
 * seats available for the selected dates.
 */
export function isListingPurchasable(
  input: ListingAvailabilityInput
): boolean {
  if (input.isAvailable === false) return false;

  const status = normalizeStatus(input.status);
  if (status) {
    if (BLOCKED_LISTING_STATUSES.includes(status as any)) return false;
    if (!(PURCHASABLE_LISTING_STATUSES as readonly string[]).includes(status)) {
      return false;
    }
  }

  return !isListingExpired(input);
}

/** Human-readable reason a purchase action is blocked, or null. */
export function getPurchaseBlockReason(
  input: ListingAvailabilityInput
): string | null {
  const status = normalizeStatus(input.status);

  if (status === "sold") return "This listing has already been sold.";
  if (status === "cancelled" || status === "canceled") {
    return "This listing was cancelled by the seller.";
  }
  if (status === "expired") return "This listing has expired.";
  if (status && !isListingPurchasable(input)) {
    return "This listing is no longer available for purchase.";
  }
  if (isListingExpired(input)) {
    return "This event has already taken place, so tickets can no longer be purchased.";
  }
  if (input.isAvailable === false) {
    return "The selected dates are not available.";
  }
  return null;
}
