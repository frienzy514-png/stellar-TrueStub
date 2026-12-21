import { render, screen } from "@testing-library/react";
import { SeatAvailabilityChecker } from "./SeatAvailabilityChecker";

const dateRange = {
  from: new Date(2026, 0, 1),
  to: new Date(2026, 0, 3),
};

describe("SeatAvailabilityChecker validation", () => {
  it("shows a helpful message for an invalid seat number", () => {
    render(<SeatAvailabilityChecker dateRange={dateRange} listingId="listing-1" seatNumber="0" />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Seat number must be a whole number greater than 0."
    );
  });

  it("blocks a seat number above the available seat count", () => {
    render(
      <SeatAvailabilityChecker
        dateRange={dateRange}
        listingId="listing-1"
        seatNumber="5"
        availableSeats={4}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Seat 5 is not available. Choose a seat between 1 and 4."
    );
  });

  it("blocks invalid quantities including non-integers", () => {
    const { rerender } = render(
      <SeatAvailabilityChecker dateRange={dateRange} listingId="listing-1" quantity={0} />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Quantity must be a whole number greater than 0."
    );

    rerender(
      <SeatAvailabilityChecker dateRange={dateRange} listingId="listing-1" quantity={1.5} />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Quantity must be a whole number greater than 0."
    );
  });

  it("blocks quantities above the available seat count", () => {
    render(
      <SeatAvailabilityChecker
        dateRange={dateRange}
        listingId="listing-1"
        quantity={4}
        availableSeats={3}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Only 3 seats available. Choose 3 or fewer."
    );
  });

  it("blocks reversed or invalid date ranges", () => {
    const { rerender } = render(
      <SeatAvailabilityChecker
        dateRange={{ from: new Date(2026, 0, 3), to: new Date(2026, 0, 1) }}
        listingId="listing-1"
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("End date must be after the start date.");

    rerender(
      <SeatAvailabilityChecker
        dateRange={{
          from: new Date("invalid"),
          to: new Date(2026, 0, 3),
        }}
        listingId="listing-1"
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent("Select valid start and end dates.");
  });
});
