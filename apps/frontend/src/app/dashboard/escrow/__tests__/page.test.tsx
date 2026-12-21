/**
 * Tests for /dashboard/escrow — issues #494 & #495
 *
 * Covers: loading, error, empty, populated, and status-filter states (#494).
 * Covers: New Escrow button navigates to /dashboard/event/create-escrow (#495).
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

// ── mock next/navigation ───────────────────────────────────────────────────
const mockPush = jest.fn();
const mockRefresh = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: mockRefresh }),
}));

// ── mock wallet hook ───────────────────────────────────────────────────────
jest.mock("@/components/auth/wallet/hooks/wallet.hook", () => ({
  useWallet: () => ({ address: "GTEST000ADDRESS" }),
}));

// ── mock signer query ─────────────────────────────────────────────────────
const mockUseEscrowsBySignerQuery = jest.fn();
jest.mock(
  "@/components/tw-blocks/tanstack/useEscrowsBySignerQuery",
  () => ({ useEscrowsBySignerQuery: (...args: any[]) => mockUseEscrowsBySignerQuery(...args) }),
);

// ── mock EscrowStatusBadge so we don't need full UI setup ──────────────────
jest.mock("@/components/dashboard/EscrowStatusBadge", () => ({
  EscrowStatusBadge: ({ status }: { status: string }) => (
    <span data-testid="status-badge">{status}</span>
  ),
}));

import EscrowPage from "../page";

describe("EscrowPage (#494 + #495)", () => {
  afterEach(() => {
    jest.clearAllMocks();
  });

  it("shows a loading spinner while fetching", () => {
    mockUseEscrowsBySignerQuery.mockReturnValue({
      data: [],
      isLoading: true,
      isError: false,
    });
    render(<EscrowPage />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("shows an error message when the fetch fails", () => {
    mockUseEscrowsBySignerQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: true,
    });
    render(<EscrowPage />);
    expect(
      screen.getByText(/failed to load your escrows/i),
    ).toBeInTheDocument();
  });

  it("shows empty state when the user has no escrows", () => {
    mockUseEscrowsBySignerQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
    });
    render(<EscrowPage />);
    expect(screen.getByText(/no escrows found/i)).toBeInTheDocument();
  });

  it("renders live escrow rows from backend data", () => {
    mockUseEscrowsBySignerQuery.mockReturnValue({
      data: [
        {
          contractId: "ABC123XYZ",
          title: "Event escrow one",
          status: "funded",
          balance: 1500,
        },
        {
          contractId: "DEF456UVW",
          title: "Event escrow two",
          status: "pending",
          balance: 800,
        },
      ],
      isLoading: false,
      isError: false,
    });
    render(<EscrowPage />);
    expect(screen.getByText("Event escrow one")).toBeInTheDocument();
    expect(screen.getByText("Event escrow two")).toBeInTheDocument();
    // Stub data should not appear
    expect(screen.queryByText(/la sabana apartment/i)).not.toBeInTheDocument();
  });

  it("filters rows by status when a tab is clicked", () => {
    mockUseEscrowsBySignerQuery.mockReturnValue({
      data: [
        { contractId: "A1", title: "Pending escrow", status: "pending", balance: 100 },
        { contractId: "B2", title: "Funded escrow", status: "funded", balance: 200 },
        { contractId: "C3", title: "Done escrow", status: "completed", balance: 300 },
      ],
      isLoading: false,
      isError: false,
    });
    render(<EscrowPage />);

    // Click "Completed" tab
    fireEvent.click(screen.getByRole("button", { name: "Completed" }));
    expect(screen.getByText("Done escrow")).toBeInTheDocument();
    expect(screen.queryByText("Pending escrow")).not.toBeInTheDocument();
    expect(screen.queryByText("Funded escrow")).not.toBeInTheDocument();
  });

  // #495 — New Escrow button navigates; never console.logs
  it("navigates to /dashboard/event/create-escrow when New Escrow is clicked", () => {
    mockUseEscrowsBySignerQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
    });
    const consoleSpy = jest.spyOn(console, "log");
    render(<EscrowPage />);

    fireEvent.click(screen.getByRole("button", { name: /new escrow/i }));

    expect(mockPush).toHaveBeenCalledWith("/dashboard/event/create-escrow");
    expect(consoleSpy).not.toHaveBeenCalledWith(
      expect.stringMatching(/navigate to new escrow/i),
    );
    consoleSpy.mockRestore();
  });
});
