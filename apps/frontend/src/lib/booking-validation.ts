/**
 * Client-side validation helpers for seat and quantity inputs in the
 * purchase flow. Callers should block submission when any message is returned.
 */

export function validateQuantity(quantity: number, availableSeats?: number): string[] {
  if (
    typeof quantity !== "number" ||
    !Number.isFinite(quantity) ||
    !Number.isInteger(quantity) ||
    quantity <= 0
  ) {
    return ["Quantity must be a whole number greater than 0."];
  }

  if (
    typeof availableSeats === "number" &&
    Number.isFinite(availableSeats) &&
    quantity > availableSeats
  ) {
    return [
      `Only ${availableSeats} seat${availableSeats === 1 ? "" : "s"} available. Choose ${availableSeats} or fewer.`,
    ];
  }

  return [];
}

export function validateSeatNumber(
  seatNumber: string | number | null | undefined,
  availableSeats?: number
): string[] {
  if (seatNumber === null || seatNumber === undefined || String(seatNumber).trim() === "") {
    return ["Enter a seat number."];
  }

  const parsed = typeof seatNumber === "number" ? seatNumber : Number(String(seatNumber).trim());

  if (!Number.isFinite(parsed) || !Number.isInteger(parsed) || parsed <= 0) {
    return ["Seat number must be a whole number greater than 0."];
  }

  if (
    typeof availableSeats === "number" &&
    Number.isFinite(availableSeats) &&
    parsed > availableSeats
  ) {
    return [`Seat ${parsed} is not available. Choose a seat between 1 and ${availableSeats}.`];
  }

  return [];
}

export function validateDateRange(
  from: Date | undefined | null,
  to: Date | undefined | null
): string[] {
  if (!from || !to) {
    return ["Select both a start and end date."];
  }

  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) {
    return ["Select valid start and end dates."];
  }

  if (to <= from) {
    return ["End date must be after the start date."];
  }

  return [];
}
