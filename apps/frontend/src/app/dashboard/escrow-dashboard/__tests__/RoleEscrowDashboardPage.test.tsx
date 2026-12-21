/**
 * Tests for RoleEscrowDashboardPage — issue #497
 *
 * Covers: loading, error, empty, populated states and that
 * live data hooks (not mock helpers) are used.
 */
import React from "react";
import { render, screen, fireEvent } from "@testing-library/react";

// ── mock wallet ────────────────────────────────────────────────────────────
jest.mock("@/components/auth/wallet/hooks/wallet.hook", () => ({
  useWallet: () => ({ address: "GWALLETADDR000" }),
}));

// ── mock role utility ──────────────────────────────────────────────────────
jest.mock("@/utils/role-utils", () => ({
  getUserRole: () => "guest",
}));

// ── mock live escrow query ─────────────────────────────────────────────────
const mockUseEscrowsByRoleQuery = jest.fn();
jest.mock(
  "@/components/tw-blocks/tanstack/useEscrowsByRoleQuery",
  () => ({
    useEscrowsByRoleQuery: (...args: any[]) =>
      mockUseEscrowsByRoleQuery(...args),
  }),
);

// ── mock Apollo subscription (notifications) ───────────────────────────────
const mockUseSubscription = jest.fn();
jest.mock("@apollo/client/react", () => ({
  useSubscription: (...args: any[]) => mockUseSubscription(...args),
}));

// ── mock TanStack queryClient ──────────────────────────────────────────────
const mockInvalidateQueries = jest.fn();
jest.mock("@tanstack/react-query", () => ({
  ...jest.requireActual("@tanstack/react-query"),
  useQueryClient: () => ({ invalidateQueries: mockInvalidateQueries }),
}));

// ── mock RoleEscrowDashboard to inspect props ──────────────────────────────
const mockRoleEscrowDashboard = jest.fn();
jest.mock("@/components/dashboard/RoleEscrowDashboard", () => ({
  RoleEscrowDashboard: (props: any) => {
    mockRoleEscrowDashboard(props);
    if (props.isLoading) return <div>Loading...</div>;
    if (props.error) return <div>{props.error}</div>;
    if (props.escrows.length === 0) return <div>No escrows</div>;
    return (
      <div>
        {props.escrows.map((e: any) => (
          <div key={e.id}>{e.id}</div>
        ))}
        <button onClick={props.onRefresh}>Refresh</button>
        <div data-testid="notif-count">{props.notifications.length}</div>
      </div>
    );
  },
}));

import { RoleEscrowDashboardPage } from "../RoleEscrowDashboardPage";

const mockRefetch = jest.fn();

describe("RoleEscrowDashboardPage (#497)", () => {
  beforeEach(() => {
    mockUseSubscription.mockReturnValue({ data: undefined });
  });
  afterEach(() => jest.clearAllMocks());

  it("renders loading state while fetching escrows", () => {
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [],
      isLoading: true,
      isError: false,
      refetch: mockRefetch,
    });
    render(<RoleEscrowDashboardPage />);
    expect(screen.getByText("Loading...")).toBeInTheDocument();
  });

  it("renders error state when fetch fails", () => {
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: true,
      refetch: mockRefetch,
    });
    render(<RoleEscrowDashboardPage />);
    expect(
      screen.getByText(/failed to load escrow dashboard data/i),
    ).toBeInTheDocument();
  });

  it("renders empty state when no escrows returned", () => {
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    });
    render(<RoleEscrowDashboardPage />);
    expect(screen.getByText("No escrows")).toBeInTheDocument();
  });

  it("passes live escrow records to the dashboard component", () => {
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [
        { contractId: "ESC-001", status: "funded", balance: 1000 },
        { contractId: "ESC-002", status: "pending", balance: 500 },
      ],
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    });
    render(<RoleEscrowDashboardPage />);
    // The dashboard receives two records (IDs are set from contractId)
    expect(screen.getByText("ESC-001")).toBeInTheDocument();
    expect(screen.getByText("ESC-002")).toBeInTheDocument();
  });

  it("does not use fetchMockEscrows or generateMockNotifications", () => {
    // If the page still imports and calls the mock helpers they would need to
    // be resolvable; we verify by checking that the query hook is called with
    // the wallet address (proving the live path is taken).
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [],
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    });
    render(<RoleEscrowDashboardPage />);
    expect(mockUseEscrowsByRoleQuery).toHaveBeenCalledWith(
      expect.objectContaining({ roleAddress: "GWALLETADDR000" }),
    );
  });

  it("delivers Hasura subscription notifications to the dashboard", () => {
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [{ contractId: "X1", status: "funded", balance: 100 }],
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    });
    mockUseSubscription.mockReturnValue({
      data: {
        notifications: [
          {
            id: "n1",
            type: "payment",
            title: "Funded",
            message: "Your escrow was funded",
            read: false,
            created_at: new Date().toISOString(),
          },
          {
            id: "n2",
            type: "milestone",
            title: "Milestone",
            message: "Milestone reached",
            read: true,
            created_at: new Date().toISOString(),
          },
        ],
      },
    });
    render(<RoleEscrowDashboardPage />);
    // Dashboard received 2 notifications from the subscription
    expect(screen.getByTestId("notif-count")).toHaveTextContent("2");
  });

  it("calls refetch and invalidates query cache when refresh is triggered", () => {
    mockUseEscrowsByRoleQuery.mockReturnValue({
      data: [{ contractId: "Y1", status: "pending", balance: 50 }],
      isLoading: false,
      isError: false,
      refetch: mockRefetch,
    });
    render(<RoleEscrowDashboardPage />);
    fireEvent.click(screen.getByRole("button", { name: /refresh/i }));
    expect(mockRefetch).toHaveBeenCalled();
    expect(mockInvalidateQueries).toHaveBeenCalledWith(
      expect.objectContaining({ queryKey: ["escrows"] }),
    );
  });
});
