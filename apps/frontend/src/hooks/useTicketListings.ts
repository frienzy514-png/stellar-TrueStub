"use client";

import { useQuery } from "@apollo/client/react";
import { GET_TICKET_LISTINGS } from "@/graphql/queries/ticket-listing-queries";
import type { ListingOccupancyStatus } from "@/components/dashboard/listings/ListingStatusBadge";
import type {
  ListingSortOption,
  PriceRangeFilter,
  StatusTableFilter,
} from "@/components/dashboard/listings/ListingTableFilters";

interface UseTicketListingsOptions {
  limit: number;
  offset: number;
  search?: string;
  /** Price bucket filter; anything but "all" narrows the price column. */
  priceRange?: PriceRangeFilter;
  /** Availability filter derived from the listing status column. */
  statusFilter?: StatusTableFilter;
  /** Show only promoted listings when true. */
  promotedOnly?: boolean;
  /** Column + direction used to order the results server-side. */
  sortOption?: ListingSortOption;
}

/** A ticket listing row as rendered by browse/search tables. */
export interface TicketListingRow {
  id: string;
  name: string;
  location: string;
  price: number;
  status: ListingOccupancyStatus;
  promoted: boolean;
  offers: number;
  created_at: string;
}

interface UseTicketListingsResult {
  data: {
    ticket_listings: TicketListingRow[];
    ticket_listings_aggregate: { aggregate: { count: number } };
  };
  loading: boolean;
  error: Error | undefined;
}

interface GetTicketListingsData {
  ticket_listings: Array<{
    id: number | string;
    name: string;
    location: string;
    price: number | string;
    status: string;
    promoted: boolean | null;
    created_at: string;
    listing_offers_aggregate?: { aggregate?: { count: number } | null } | null;
  }>;
  ticket_listings_aggregate: { aggregate?: { count: number } | null };
}

/** Price bounds for each bucket of the price-range filter. */
const PRICE_BOUNDS: Record<
  Exclude<PriceRangeFilter, "all">,
  { min?: number; max?: number }
> = {
  under_3000: { max: 3000 },
  "3000_5000": { min: 3000, max: 5000 },
  over_5000: { min: 5000 },
};

/**
 * Builds the Hasura `where` clause combining the free-text search with the
 * price, availability and promoted filters. Top-level keys are AND-ed by
 * Hasura, so each control contributes one independent condition.
 */
function buildWhere({
  search,
  priceRange = "all",
  statusFilter = "all",
  promotedOnly = false,
}: {
  search: string;
  priceRange?: PriceRangeFilter;
  statusFilter?: StatusTableFilter;
  promotedOnly?: boolean;
}): Record<string, unknown> {
  const where: Record<string, unknown> = {};

  const query = search.trim();
  if (query) {
    const pattern = `%${query}%`;
    where._or = [
      { name: { _ilike: pattern } },
      { location: { _ilike: pattern } },
    ];
  }

  if (priceRange !== "all") {
    const bounds = PRICE_BOUNDS[priceRange];
    where.price = {
      ...(bounds.min !== undefined && { _gte: bounds.min }),
      ...(bounds.max !== undefined && { _lte: bounds.max }),
    };
  }

  if (statusFilter !== "all") {
    where.status = { _eq: statusFilter };
  }

  if (promotedOnly) {
    where.promoted = { _eq: true };
  }

  return where;
}

/** Maps the UI sort option to a Hasura `order_by` clause. */
function buildOrderBy(sortOption: ListingSortOption = "newest") {
  switch (sortOption) {
    case "oldest":
      return [{ created_at: "asc" as const }];
    case "price-asc":
      return [{ price: "asc" as const }];
    case "price-desc":
      return [{ price: "desc" as const }];
    case "newest":
    default:
      return [{ created_at: "desc" as const }];
  }
}

/**
 * Paginated, searchable, filterable and sortable ticket listings backed by
 * Hasura (GET_TICKET_LISTINGS). Filtering, sorting and pagination all happen
 * server-side via query variables, so changing a control never reloads the page.
 */
export function useTicketListings({
  limit,
  offset,
  search = "",
  priceRange = "all",
  statusFilter = "all",
  promotedOnly = false,
  sortOption = "newest",
}: UseTicketListingsOptions): UseTicketListingsResult {
  const { data, loading, error } = useQuery(GET_TICKET_LISTINGS, {
    variables: {
      limit,
      offset,
      where: buildWhere({ search, priceRange, statusFilter, promotedOnly }),
      order_by: buildOrderBy(sortOption),
    },
  });

  const result = data as GetTicketListingsData | undefined;

  const listings: TicketListingRow[] = (result?.ticket_listings ?? []).map(
    (listing) => ({
      id: String(listing.id),
      name: listing.name,
      location: listing.location,
      price: Number(listing.price),
      status: listing.status as ListingOccupancyStatus,
      promoted: Boolean(listing.promoted),
      offers: listing.listing_offers_aggregate?.aggregate?.count ?? 0,
      created_at: listing.created_at,
    }),
  );

  return {
    data: {
      ticket_listings: listings,
      ticket_listings_aggregate: {
        aggregate: {
          count: result?.ticket_listings_aggregate.aggregate?.count ?? 0,
        },
      },
    },
    loading,
    error: error as Error | undefined,
  };
}
