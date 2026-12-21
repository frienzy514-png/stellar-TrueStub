/**
 * Tests for /dashboard/escrow/[id] — issue #496
 *
 * Covers: loading, not-found, fetch-error, and populated states.
 * Verifies that the requested contract ID and real backend data are rendered.
 */
import React from "react";
import { render, screen } from "@testing-library/react";

// ── mock next/navigation ───────────────────────────────────────────────────
const mockPush = jest.fn();
jest.mock("next/navigation", () => ({
  useRouter: () => ({ push: mockPush, refresh: jest.fn() }),
}));

// ── mock React.use so we can pass a plain object as params ─────────────────
jest.mock("react", () => {
  const actual = jest.requireActual("react");
  return { ...actual, use: (p: any) => p };
});

// ── mock wallet hook ───────────────────────────────────────────────────────
jest.mock("@/components/auth/wallet/hooks/wallet.hook", () => ({
  useWallet: () => ({ address: "GWALLETADDRESS00" }),
}));

// ── mock useEscrowStatus ───────────────────────────────────────────────────
const mockUseEscrowStatus = jest.fn();
jest.mock("@/components/escrow/hook/useEscrowStatus", () => ({
  useEscrowStatus: (...args: any[]) => mockUseEscrowStatus(...args),
}));

// ── mock heavy UI components that need providers ───────────────────────────
jest.mock("@/components/escrow/EscrowOverviewCard", () => ({
  EscrowOverviewCard: () => <div data-testid="overview-card" />,
}));
jest.mock("@/components/escrow/InvoiceHeader", () => ({
  InvoiceHeader: ({ invoiceNumber, status }: any) => (
    <div data-testid="invoice-header">
      <span>{invoiceNumber}</span>
      <span>{status}</span>
    </div>
  ),
}));
jest.mock("@/components/escrow/ProcessStepper", () => ({
  ProcessStepper: () => <div data-testid="process-stepper" />,
}));
jest.mock("@/components/escrow/views/EscrowPartyInfo", () => ({
  EscrowPartyInfo: ({ tenant, owner, beneficiary }: any) => (
    <div data-testid="party-info">
      {tenant?.name}
      {owner?.name}
      {beneficiary?.name}
    </div>
  ),
}));
jest.mock("@/components/dashboard/milestone-progress", () => ({
  MilestoneProgress: () => <div data-testid="milestone-progress" />,
}));
jest.mock("@/components/dashboard/EscrowStatusBadge", () => ({
  EscrowStatusBadge: ({ status }: any) => (
    <span data-testid="status-badge">{status}</span>
  ),
}));
jest.mock("@/components/ratings/RatingReviewModal", () => ({
  RatingReviewModal: () => <div data-testid="rating-modal" />,
}));
jest.mock("@/components/dispute/RaiseDisputeModal", () => ({
  RaiseDisputeModal: () => <div data-testid="raise-dispute" />,
}));
jest.mock("@/components/dispute/DisputeArbitrationCard", () => ({
  DisputeArbitrationCard: () => <div data-testid="arbitration-card" />,
}));

import EscrowDetailPage from "../page";

const TEST_ID = "CONTRACT_ID_XYZ";
const params = { id: TEST_ID } as any;

describe("EscrowDetailPage (#496)", () => {
  afterEach(() => jest.clearAllMocks());

  it("shows a loading spinner while fetching", () => {
    mockUseEscrowStatus.mockReturnValue({
      data: null,
      isLoading: true,
      isError: false,
    });
    render(<EscrowDetailPage params={params} />);
    expect(screen.getByRole("status")).toBeInTheDocument();
  });

  it("shows an error state when fetch fails", () => {
    mockUseEscrowStatus.mockReturnValue({
      data: null,
      isLoading: false,
      isError: true,
    });
    render(<EscrowDetailPage params={params} />);
    expect(
      screen.getByText(/failed to load escrow details/i),
    ).toBeInTheDocument();
  });

  it("shows not-found state when no escrow returned", () => {
    mockUseEscrowStatus.mockReturnValue({
      data: null,
      isLoading: false,
      isError: false,
    });
    render(<EscrowDetailPage params={params} />);
    expect(screen.getByText(/escrow not found/i)).toBeInTheDocument();
  });

  it("renders escrow data from the backend for the requested ID", () => {
    mockUseEscrowStatus.mockReturnValue({
      data: {
        contractId: TEST_ID,
        status: "funded",
        balance: 2500,
        tokenSymbol: "USDC",
        engagementId: "INV-9999",
        title: "Concert Ticket Escrow",
        createdAt: "2025-01-15T10:00:00Z",
        approver: "GBUYER000ADDRESS",
        serviceProvider: "GSELLER000ADDRESS",
        disputeResolver: "GDISPUTE0ADDRESS",
        milestones: [],
      },
      isLoading: false,
      isError: false,
    });
    render(<EscrowDetailPage params={params} />);

    // The requested contract ID must appear in the page
    expect(screen.getByText(TEST_ID)).toBeInTheDocument();

    // Real invoice number, not a hard-coded stub
    expect(screen.getByText("INV-9999")).toBeInTheDocument();

    // Real title
    expect(screen.getByText("Concert Ticket Escrow")).toBeInTheDocument();

    // Status from backend
    expect(screen.getByTestId("status-badge")).toHaveTextContent("funded");
  });

  it("passes the correct contractId to useEscrowStatus", () => {
    mockUseEscrowStatus.mockReturnValue({
      data: null,
      isLoading: true,
      isError: false,
    });
    render(<EscrowDetailPage params={params} />);
    expect(mockUseEscrowStatus).toHaveBeenCalledWith(
      expect.objectContaining({ contractId: TEST_ID }),
    );
  });
});
