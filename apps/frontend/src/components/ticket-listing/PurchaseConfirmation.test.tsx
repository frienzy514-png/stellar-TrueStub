import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { toast } from "sonner";
import { PurchaseConfirmation } from "./PurchaseConfirmation";

const mockPush = jest.fn();

jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush }),
}));

jest.mock("sonner", () => ({
  toast: {
    success: jest.fn(),
    error: jest.fn(),
  },
}));

const baseProps = {
  purchaseId: "escrow-123",
  eventName: "Shikara Event",
  transferInitiated: new Date("2026-12-20T00:00:00.000Z"),
  transferCompleted: new Date("2026-12-22T00:00:00.000Z"),
  guestCount: 2,
  totalPrice: 120.54,
};

describe("PurchaseConfirmation toast feedback", () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  it("shows a specific success toast when the purchase completes", () => {
    render(<PurchaseConfirmation {...baseProps} />);

    expect(toast.success).toHaveBeenCalledWith(
      "Booking confirmed for Shikara Event",
      expect.objectContaining({
        id: "purchase-success-escrow-123",
        description: expect.stringContaining("secured in TrueStub escrow"),
      })
    );
    expect(toast.success.mock.calls[0][1].description).toContain("Next: view your booking details");
  });

  it("keeps refund failures distinguishable from success", async () => {
    const onClaimRefund = jest.fn().mockRejectedValue(new Error("Wallet rejected the transaction"));

    render(
      <PurchaseConfirmation
        {...baseProps}
        refundAmount={50}
        refundAsset="USDC"
        refundDestination="GABC123"
        onClaimRefund={onClaimRefund}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Claim Refund" }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm refund of 50\.00 USDC/ }));

    await waitFor(() => {
      expect(toast.error).toHaveBeenCalledWith(
        "Refund claim failed",
        expect.objectContaining({
          description: expect.stringContaining("Wallet rejected the transaction"),
        })
      );
    });
    expect(toast.success).not.toHaveBeenCalledWith("Refund claim submitted", expect.anything());
  });

  it("shows a success toast after a refund claim is submitted", async () => {
    const onClaimRefund = jest.fn().mockResolvedValue(undefined);

    render(
      <PurchaseConfirmation
        {...baseProps}
        refundAmount={50}
        refundAsset="USDC"
        refundDestination="GABC123"
        onClaimRefund={onClaimRefund}
      />
    );

    fireEvent.click(screen.getByRole("button", { name: "Claim Refund" }));
    fireEvent.click(screen.getByRole("button", { name: /Confirm refund of 50\.00 USDC/ }));

    await waitFor(() => {
      expect(toast.success).toHaveBeenCalledWith(
        "Refund claim submitted",
        expect.objectContaining({
          description: "50.00 USDC will be returned to GABC123.",
        })
      );
    });
    expect(toast.error).not.toHaveBeenCalled();
  });
});
