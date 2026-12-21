import { render, screen } from '@testing-library/react';
import '@testing-library/jest-dom';
import TicketListingDetails, {
  type TicketListingDetailsInfo,
} from './TicketListingDetails';

// The card-based fallback layout is covered by its own cards; mocking keeps
// these tests focused on the `info` layout's field rendering.
jest.mock('./cards', () => ({
  TicketListingDetailsCard: () => <div data-testid="details-card" />,
  AmenitiesCard: () => <div data-testid="amenities-card" />,
  LocationCard: () => <div data-testid="location-card" />,
  HostCard: () => <div data-testid="host-card" />,
  PolicyCard: () => <div data-testid="policy-card" />,
}));

jest.mock('next/image', () => ({
  __esModule: true,
  default: (props: Record<string, unknown>) => (
    // eslint-disable-next-line @next/next/no-img-element
    <img data-testid="map-image" alt={String(props.alt ?? '')} />
  ),
}));

const COMPLETE_INFO: TicketListingDetailsInfo = {
  eventName: 'Shikara Event',
  address: '124 Colte Street, San José',
  beds: 2,
  baths: 1,
  mapImageSrc: '/img/map.png',
  detailsDescription: 'A lakeside ticketed event.',
  payment: {
    priceLabel: '$40.18 / night',
    monthlyAmount: 18000,
    occupancyTaxes: 200,
    totalPerMonth: 18200,
    depositAmount: 14000,
  },
};

describe('TicketListingDetails', () => {
  describe('core fields', () => {
    it('renders the event name', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);
      expect(
        screen.getByRole('heading', { name: 'Shikara Event' })
      ).toBeInTheDocument();
    });

    it('renders the listing address', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);
      expect(screen.getByTestId('listing-address')).toHaveTextContent(
        '124 Colte Street, San José'
      );
    });

    it('renders the event details description', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);
      expect(
        screen.getByText('A lakeside ticketed event.')
      ).toBeInTheDocument();
    });

    it('renders the price label action when provided', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);
      expect(screen.getByText('$40.18 / night')).toBeInTheDocument();
    });
  });

  describe('price summary', () => {
    it('formats the payment amounts as currency', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);

      const summary = screen.getByTestId('payment-summary');
      expect(summary).toHaveTextContent('Monthly amount');
      expect(summary).toHaveTextContent('$18,000.00');
      expect(summary).toHaveTextContent('Occupancy taxes');
      expect(summary).toHaveTextContent('$200.00');
      expect(summary).toHaveTextContent('Total per month');
      expect(summary).toHaveTextContent('$18,200.00');
      expect(summary).toHaveTextContent('Deposit');
      expect(summary).toHaveTextContent('$14,000.00');
    });
  });

  describe('bed/bath sections', () => {
    it('renders bed and bathroom counts', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);

      const amenities = screen.getByTestId('amenities-summary');
      expect(amenities).toHaveTextContent('2 bed');
      expect(amenities).toHaveTextContent('1 bathroom');
    });

    it('falls back to zero counts when bed/bath data is missing', () => {
      render(
        <TicketListingDetails
          info={{ eventName: 'Shikara Event' } as TicketListingDetailsInfo}
        />
      );

      const amenities = screen.getByTestId('amenities-summary');
      expect(amenities).toHaveTextContent('0 bed');
      expect(amenities).toHaveTextContent('0 bathroom');
    });
  });

  describe('missing optional data fallbacks', () => {
    it('falls back to $0.00 amounts when payment data is missing', () => {
      render(<TicketListingDetails info={{ eventName: 'Shikara Event' }} />);

      const summary = screen.getByTestId('payment-summary');
      expect(summary.textContent).toMatch(/\$0\.00/);
    });

    it('shows a placeholder address when the address is missing', () => {
      render(<TicketListingDetails info={{ eventName: 'Shikara Event' }} />);
      expect(screen.getByTestId('listing-address')).toHaveTextContent(
        'Location to be announced'
      );
    });

    it('shows a placeholder description when details are missing', () => {
      render(<TicketListingDetails info={{ eventName: 'Shikara Event' }} />);
      expect(
        screen.getByText('No additional event details provided.')
      ).toBeInTheDocument();
    });

    it('skips the map image when no map source is provided', () => {
      render(<TicketListingDetails info={{ eventName: 'Shikara Event' }} />);
      expect(screen.queryByTestId('map-image')).not.toBeInTheDocument();
    });

    it('renders the map image when a source is provided', () => {
      render(<TicketListingDetails info={COMPLETE_INFO} />);
      expect(screen.getByTestId('map-image')).toBeInTheDocument();
    });
  });

  describe('card-based fallback layout', () => {
    it('renders the card sections when no info object is provided', () => {
      render(<TicketListingDetails />);
      expect(screen.getByTestId('details-card')).toBeInTheDocument();
      expect(screen.getByTestId('amenities-card')).toBeInTheDocument();
      expect(screen.getByTestId('location-card')).toBeInTheDocument();
      expect(screen.getByTestId('host-card')).toBeInTheDocument();
      expect(screen.getByTestId('policy-card')).toBeInTheDocument();
    });
  });
});
