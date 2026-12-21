import { render, screen } from "@testing-library/react";
import { TicketListingCardSkeleton } from "./TicketListingCardSkeleton";

describe("TicketListingCardSkeleton", () => {
  it("renders an accessible loading placeholder", () => {
    render(<TicketListingCardSkeleton />);

    const status = screen.getByRole("status", { name: "Loading listing details" });
    expect(status).toHaveAttribute("aria-busy", "true");
    expect(status).toHaveTextContent("Loading listing details");
  });
});
