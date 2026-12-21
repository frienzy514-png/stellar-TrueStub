import { render, screen } from "@testing-library/react";
import { TicketPriceCalculator } from "./TicketPriceCalculator";

const dateRange = {
  from: new Date(2026, 0, 1),
  to: new Date(2026, 0, 3),
};

describe("TicketPriceCalculator pricing", () => {
  it("calculates subtotal, tax, platform fee and total for normal input", () => {
    render(<TicketPriceCalculator basePrice={100} dateRange={dateRange} guestCount={2} />);

    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByText("Tax (10%)")).toBeInTheDocument();
    expect(screen.getByText("TrueStub Fee (5%)")).toBeInTheDocument();
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(screen.getByText("$20.00")).toBeInTheDocument();
    expect(screen.getByText("$460.00")).toBeInTheDocument();
    expect(screen.getByText(/2 nights/)).toBeInTheDocument();
    expect(screen.getByText(/2 guests/)).toBeInTheDocument();
  });

  it("uses custom tax and platform fee rates", () => {
    render(
      <TicketPriceCalculator
        basePrice={100}
        dateRange={dateRange}
        guestCount={1}
        taxRate={0.2}
        platformFee={0.1}
      />
    );

    expect(screen.getByText("Tax (20%)")).toBeInTheDocument();
    expect(screen.getByText("TrueStub Fee (10%)")).toBeInTheDocument();
    expect(screen.getByText("$40.00")).toBeInTheDocument();
    expect(screen.getByText("$20.00")).toBeInTheDocument();
    expect(screen.getByText("$260.00")).toBeInTheDocument();
  });

  it("handles zero base price and zero guest count without crashing", () => {
    render(<TicketPriceCalculator basePrice={0} dateRange={dateRange} guestCount={0} />);

    expect(screen.getAllByText("$0.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Tax (10%)")).toBeInTheDocument();
  });

  it("treats zero-night ranges as zero totals", () => {
    const sameDay = {
      from: new Date(2026, 0, 1),
      to: new Date(2026, 0, 1),
    };

    render(<TicketPriceCalculator basePrice={100} dateRange={sameDay} guestCount={2} />);

    expect(screen.getAllByText("$0.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/0 nights/)).toBeInTheDocument();
  });

  it("clamps reversed date ranges to zero nights", () => {
    const reversed = {
      from: new Date(2026, 0, 3),
      to: new Date(2026, 0, 1),
    };

    render(<TicketPriceCalculator basePrice={100} dateRange={reversed} guestCount={2} />);

    expect(screen.getAllByText("$0.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText(/0 nights/)).toBeInTheDocument();
  });

  it("shows the empty state when dates are missing", () => {
    render(<TicketPriceCalculator basePrice={100} guestCount={2} />);

    expect(screen.getByText("Select dates to see pricing")).toBeInTheDocument();
  });

  it("shows the empty state for invalid date objects", () => {
    render(
      <TicketPriceCalculator
        basePrice={100}
        dateRange={{
          from: new Date("invalid"),
          to: new Date("invalid"),
        }}
        guestCount={2}
      />
    );

    expect(screen.getByText("Select dates to see pricing")).toBeInTheDocument();
  });

  it("formats large currency amounts with thousands separators", () => {
    render(
      <TicketPriceCalculator
        basePrice={1234.56}
        dateRange={{ from: new Date(2026, 0, 1), to: new Date(2026, 0, 2) }}
        guestCount={1}
      />
    );

    expect(screen.getByText("$1,234.56")).toBeInTheDocument();
    expect(screen.getByText("$1,419.74")).toBeInTheDocument();
  });

  it("supports zero fees", () => {
    render(
      <TicketPriceCalculator
        basePrice={50}
        dateRange={{ from: new Date(2026, 0, 1), to: new Date(2026, 0, 3) }}
        guestCount={1}
        taxRate={0}
        platformFee={0}
      />
    );

    expect(screen.getAllByText("$100.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText("$0.00").length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText("Tax (0%)")).toBeInTheDocument();
    expect(screen.getByText("TrueStub Fee (0%)")).toBeInTheDocument();
  });
});
