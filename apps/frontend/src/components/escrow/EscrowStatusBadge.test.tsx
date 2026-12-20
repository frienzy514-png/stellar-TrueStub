import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import { EscrowStatusBadge } from './EscrowStatusBadge';
import { useEscrowStatus } from './hook/useEscrowStatus';

// The SDK hook is only reached through useEscrowStatus, which is mocked
// below; stub the SDK so the real helper functions can be imported.
jest.mock('@trustless-work/escrow', () => ({
  useGetEscrowFromIndexerByContractIds: jest.fn(() => ({
    getEscrowByContractIds: jest.fn(),
  })),
}));

// Keep the real getEscrowStatusString / getStatusVariant / formatStatus so the
// polling-mode assertions exercise production mapping logic.
jest.mock('./hook/useEscrowStatus', () => ({
  ...jest.requireActual('./hook/useEscrowStatus'),
  useEscrowStatus: jest.fn(),
}));

const mockUseEscrowStatus = useEscrowStatus as jest.MockedFunction<typeof useEscrowStatus>;

type HookResult = ReturnType<typeof useEscrowStatus>;

function mockHook(result: { data?: unknown; isLoading?: boolean; error?: unknown }) {
  mockUseEscrowStatus.mockReturnValue({
    data: undefined,
    isLoading: false,
    error: null,
    ...result,
  } as unknown as HookResult);
}

beforeEach(() => {
  mockUseEscrowStatus.mockReset();
  mockHook({});
});

describe('EscrowStatusBadge — static mode', () => {
  // [input status, expected label, expected data-status, expected colour class, expected icon]
  const cases: Array<[string, string, string, string, string]> = [
    ['PENDING', 'Pending', 'PENDING', 'bg-amber-100', '🟡'],
    ['ACTIVE', 'Active', 'ACTIVE', 'bg-green-100', '🟢'],
    ['FUNDED', 'Funded', 'FUNDED', 'bg-green-100', '🟢'],
    ['COMPLETED', 'Completed', 'COMPLETED', 'bg-blue-100', '🔵'],
    ['RELEASED', 'Released', 'RELEASED', 'bg-blue-100', '🔵'],
    ['DISPUTED', 'Disputed', 'DISPUTED', 'bg-red-100', '🔴'],
    ['INDISPUTE', 'In Dispute', 'INDISPUTE', 'bg-red-100', '🔴'],
    ['RESOLVED', 'Resolved', 'RESOLVED', 'bg-purple-100', '⚖️'],
    ['CANCELLED', 'Cancelled', 'CANCELLED', 'bg-gray-100', '⚪'],
  ];

  it.each(cases)(
    'renders %s with label "%s", correct style and semantics',
    (status, label, dataStatus, colourClass, icon) => {
      render(<EscrowStatusBadge status={status} />);

      const badge = screen.getByRole('status', { name: `Escrow status: ${label}` });
      expect(badge).toHaveTextContent(label);
      expect(badge).toHaveAttribute('data-status', dataStatus);
      expect(badge).toHaveClass(colourClass);
      expect(badge).toHaveClass('rounded-full', 'border');

      // The emoji icon is decorative and hidden from assistive tech.
      const iconEl = screen.getByText(icon);
      expect(iconEl).toHaveAttribute('aria-hidden', 'true');
    },
  );

  it.each([
    ['in_dispute', 'In Dispute', 'INDISPUTE'],
    ['In Dispute', 'In Dispute', 'INDISPUTE'],
    ['in-dispute', 'In Dispute', 'INDISPUTE'],
    ['funded', 'Funded', 'FUNDED'],
    ['  released  ', 'Released', 'RELEASED'],
  ])('normalises "%s" to the %s status', (status, label, dataStatus) => {
    render(<EscrowStatusBadge status={status} />);
    const badge = screen.getByRole('status');
    expect(badge).toHaveTextContent(label);
    expect(badge).toHaveAttribute('data-status', dataStatus);
  });

  it('renders an unrecognised status as a neutral badge showing the raw value', () => {
    render(<EscrowStatusBadge status="awaiting_review" />);
    const badge = screen.getByRole('status', { name: 'Escrow status: awaiting_review' });
    expect(badge).toHaveTextContent('awaiting_review');
    expect(badge).toHaveAttribute('data-status', 'UNKNOWN');
    expect(badge).toHaveClass('bg-gray-100', 'text-gray-700');
    expect(screen.getByText('ℹ️')).toHaveAttribute('aria-hidden', 'true');
  });

  it.each(['', '   '])('renders an empty status (%j) as "Unknown"', (status) => {
    render(<EscrowStatusBadge status={status} />);
    const badge = screen.getByRole('status', { name: 'Escrow status: Unknown' });
    expect(badge).toHaveTextContent('Unknown');
    expect(badge).toHaveAttribute('data-status', 'UNKNOWN');
  });

  it('merges a custom className', () => {
    render(<EscrowStatusBadge status="FUNDED" className="ml-2" />);
    expect(screen.getByRole('status')).toHaveClass('ml-2', 'bg-green-100');
  });

  it('does not use the polling result when a static status is provided', () => {
    mockHook({ data: { status: 'released' } });
    render(<EscrowStatusBadge status="PENDING" escrowId="C1" signer="G1" />);
    expect(screen.getByRole('status')).toHaveTextContent('Pending');
    expect(screen.queryByText('Released')).not.toBeInTheDocument();
  });
});

describe('EscrowStatusBadge — polling / undefined status', () => {
  it('renders "Unknown" when status is undefined and no escrow data is available', () => {
    render(<EscrowStatusBadge />);
    expect(screen.getByText('Unknown')).toBeInTheDocument();
    expect(mockUseEscrowStatus).toHaveBeenCalledWith(
      expect.objectContaining({ contractId: '', signer: '' }),
    );
  });

  it('shows a loading indicator while fetching', () => {
    mockHook({ isLoading: true });
    render(<EscrowStatusBadge escrowId="C1" signer="G1" />);
    expect(screen.getByText('Loading...')).toBeInTheDocument();
  });

  it('hides the loading indicator when showLoading is false', () => {
    mockHook({ isLoading: true });
    render(<EscrowStatusBadge escrowId="C1" signer="G1" showLoading={false} />);
    expect(screen.queryByText('Loading...')).not.toBeInTheDocument();
    expect(screen.getByText('Unknown')).toBeInTheDocument();
  });

  it('shows an error badge when the query fails', () => {
    mockHook({ error: new Error('network') });
    render(<EscrowStatusBadge escrowId="C1" signer="G1" />);
    expect(screen.getByText('Error')).toBeInTheDocument();
  });

  it.each([
    ['released', 'Released'],
    ['inDispute', 'In Dispute'],
    ['pending', 'Pending'],
    ['funded', 'Funded'],
    ['cancelled', 'Cancelled'],
    ['resolved', 'Resolved'],
    ['working', 'In Progress'],
    ['pendingRelease', 'Pending Release'],
  ])('renders polled status "%s" as "%s"', (status, label) => {
    mockHook({ data: { status } });
    render(<EscrowStatusBadge escrowId="C1" signer="G1" />);
    expect(screen.getByText(label)).toBeInTheDocument();
  });

  it('capitalises an unrecognised polled status', () => {
    mockHook({ data: { status: 'frozen' } });
    render(<EscrowStatusBadge escrowId="C1" signer="G1" />);
    expect(screen.getByText('Frozen')).toBeInTheDocument();
  });

  it('derives status from multi-release milestones', () => {
    mockHook({
      data: { milestones: [{ flags: { released: true } }, { status: 'released' }] },
    });
    render(<EscrowStatusBadge escrowId="C1" signer="G1" />);
    expect(screen.getByText('Released')).toBeInTheDocument();
  });

  it('passes polling options through to the hook', () => {
    render(
      <EscrowStatusBadge
        escrowId="C1"
        signer="G1"
        refetchInterval={5000}
        validateOnChain={false}
      />,
    );
    expect(mockUseEscrowStatus).toHaveBeenCalledWith({
      contractId: 'C1',
      signer: 'G1',
      refetchInterval: 5000,
      validateOnChain: false,
    });
  });
});
