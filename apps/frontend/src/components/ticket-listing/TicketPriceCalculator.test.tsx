import { render, screen } from "@testing-library/react";
import { TicketPriceCalculator } from "./TicketPriceCalculator";

const dateRange = {
  from: new Date(2026, 0, 1),
  to: new Date(2026, 0, 3),
};

describe("TicketPriceCalculator validation", () => {
  it("shows the calculated price for a valid quantity", () => {
    const onValidationChange = jest.fn();

    render(
      <TicketPriceCalculator
        basePrice={100}
        dateRange={dateRange}
        guestCount={2}
        onValidationChange={onValidationChange}
      />
    );

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("$460.00")).toBeInTheDocument();
    expect(onValidationChange).toHaveBeenCalledWith(true);
  });

  it.each([0, -2, 1.5])("blocks quantity %s with a helpful message", (guestCount) => {
    render(<TicketPriceCalculator basePrice={100} dateRange={dateRange} guestCount={guestCount} />);

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Quantity must be a whole number greater than 0."
    );
    expect(screen.queryByText("Total")).not.toBeInTheDocument();
  });

  it("blocks quantities above the available seats", () => {
    render(
      <TicketPriceCalculator
        basePrice={100}
        dateRange={dateRange}
        guestCount={4}
        availableSeats={3}
      />
    );

    expect(screen.getByRole("alert")).toHaveTextContent(
      "Only 3 seats available. Choose 3 or fewer."
    );
  });

  it("blocks a negative base price", () => {
    render(<TicketPriceCalculator basePrice={-10} dateRange={dateRange} guestCount={1} />);

    expect(screen.getByRole("alert")).toHaveTextContent("Price must be a non-negative number.");
  });
});
