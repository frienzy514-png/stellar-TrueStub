import { validateDateRange, validateQuantity, validateSeatNumber } from "./booking-validation";

describe("validateQuantity", () => {
  it("accepts positive whole numbers", () => {
    expect(validateQuantity(1)).toEqual([]);
    expect(validateQuantity(4, 10)).toEqual([]);
  });

  it("rejects zero, negative, non-integer and non-finite values", () => {
    expect(validateQuantity(0)).toEqual(["Quantity must be a whole number greater than 0."]);
    expect(validateQuantity(-2)).toEqual(["Quantity must be a whole number greater than 0."]);
    expect(validateQuantity(2.5)).toEqual(["Quantity must be a whole number greater than 0."]);
    expect(validateQuantity(Number.NaN)).toEqual([
      "Quantity must be a whole number greater than 0.",
    ]);
  });

  it("rejects quantities above the available seats", () => {
    expect(validateQuantity(4, 3)).toEqual(["Only 3 seats available. Choose 3 or fewer."]);
    expect(validateQuantity(2, 1)).toEqual(["Only 1 seat available. Choose 1 or fewer."]);
  });
});

describe("validateSeatNumber", () => {
  it("accepts a valid seat number", () => {
    expect(validateSeatNumber("3", 10)).toEqual([]);
    expect(validateSeatNumber(3, 10)).toEqual([]);
  });

  it("rejects empty, zero, negative and non-integer seats", () => {
    expect(validateSeatNumber("")).toEqual(["Enter a seat number."]);
    expect(validateSeatNumber(undefined)).toEqual(["Enter a seat number."]);
    expect(validateSeatNumber("0")).toEqual(["Seat number must be a whole number greater than 0."]);
    expect(validateSeatNumber("-1")).toEqual([
      "Seat number must be a whole number greater than 0.",
    ]);
    expect(validateSeatNumber("2.5")).toEqual([
      "Seat number must be a whole number greater than 0.",
    ]);
    expect(validateSeatNumber("abc")).toEqual([
      "Seat number must be a whole number greater than 0.",
    ]);
  });

  it("rejects seats above the available count", () => {
    expect(validateSeatNumber("5", 4)).toEqual([
      "Seat 5 is not available. Choose a seat between 1 and 4.",
    ]);
  });
});

describe("validateDateRange", () => {
  it("rejects missing, invalid and reversed ranges", () => {
    expect(validateDateRange(undefined, undefined)).toEqual(["Select both a start and end date."]);
    expect(validateDateRange(new Date("invalid"), new Date("2026-12-22"))).toEqual([
      "Select valid start and end dates.",
    ]);
    expect(validateDateRange(new Date("2026-12-22"), new Date("2026-12-20"))).toEqual([
      "End date must be after the start date.",
    ]);
  });

  it("accepts a valid range", () => {
    expect(validateDateRange(new Date("2026-12-20"), new Date("2026-12-22"))).toEqual([]);
  });
});
