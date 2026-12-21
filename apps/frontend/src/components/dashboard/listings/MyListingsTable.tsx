"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Home } from "lucide-react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { ListingStatusBadge } from "@/components/dashboard/listings/ListingStatusBadge";
import { ListingActionsMenu } from "@/components/dashboard/listings/ListingActionsMenu";
import {
  ListingTableFilters,
  type ListingSortOption,
  type PriceRangeFilter,
  type StatusTableFilter,
} from "@/components/dashboard/listings/ListingTableFilters";
import { Skeleton } from "@/components/ui/skeleton";
import { useTicketListings } from "@/hooks/useTicketListings";

const ITEMS_PER_PAGE = 5;

/** URL keys for every filter/sort control (#754). */
const FILTER_KEYS = {
  search: "q",
  priceRange: "price",
  statusFilter: "status",
  sortOption: "sort",
  promotedOnly: "promoted",
} as const;

interface ListingFilterState {
  search: string;
  priceRange: PriceRangeFilter;
  statusFilter: StatusTableFilter;
  sortOption: ListingSortOption;
  promotedOnly: boolean;
}

const DEFAULT_FILTERS: ListingFilterState = {
  search: "",
  priceRange: "all",
  statusFilter: "all",
  sortOption: "newest",
  promotedOnly: false,
};

const PRICE_VALUES: PriceRangeFilter[] = ["all", "under_3000", "3000_5000", "over_5000"];
const STATUS_VALUES: StatusTableFilter[] = ["all", "available", "unavailable"];
const SORT_VALUES: ListingSortOption[] = ["newest", "oldest", "price-asc", "price-desc"];
const FILTER_URL_KEYS: string[] = Object.values(FILTER_KEYS);

function parseFilters(params: URLSearchParams): ListingFilterState {
  const sort = params.get(FILTER_KEYS.sortOption) as ListingSortOption | null;
  const price = params.get(FILTER_KEYS.priceRange) as PriceRangeFilter | null;
  const status = params.get(FILTER_KEYS.statusFilter) as StatusTableFilter | null;
  return {
    search: params.get(FILTER_KEYS.search) ?? "",
    priceRange: price && PRICE_VALUES.includes(price) ? price : "all",
    statusFilter: status && STATUS_VALUES.includes(status) ? status : "all",
    sortOption: sort && SORT_VALUES.includes(sort) ? sort : "newest",
    promotedOnly: params.get(FILTER_KEYS.promotedOnly) === "1",
  };
}

/** Serialises filter state into query-string params (omitting defaults). */
function filtersToParams(filters: ListingFilterState, params: URLSearchParams): URLSearchParams {
  const next = new URLSearchParams();
  params.forEach((value, key) => {
    if (!FILTER_URL_KEYS.includes(key)) {
      next.set(key, value);
    }
  });

  if (filters.search.trim()) next.set(FILTER_KEYS.search, filters.search.trim());
  if (filters.priceRange !== "all") next.set(FILTER_KEYS.priceRange, filters.priceRange);
  if (filters.statusFilter !== "all") next.set(FILTER_KEYS.statusFilter, filters.statusFilter);
  if (filters.sortOption !== "newest") next.set(FILTER_KEYS.sortOption, filters.sortOption);
  if (filters.promotedOnly) next.set(FILTER_KEYS.promotedOnly, "1");

  return next;
}

export function MyListingsTable() {
  const router = useRouter();
  const pathname = usePathname();
  const searchParams = useSearchParams();

  const [page, setPage] = useState(0);
  const [filters, setFilters] = useState<ListingFilterState>(DEFAULT_FILTERS);

  // Adopt filters shared through the URL (deep links / browser navigation)
  // once on mount, before any local edits take over.
  useEffect(() => {
    setFilters(parseFilters(new URLSearchParams(searchParams.toString())));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Keep the URL in sync with the selected controls without a full reload.
  useEffect(() => {
    const next = filtersToParams(filters, new URLSearchParams(searchParams.toString()));
    const query = next.toString();
    router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filters]);

  const updateFilters = useCallback((patch: Partial<ListingFilterState>) => {
    setPage(0);
    setFilters((current) => ({ ...current, ...patch }));
  }, []);

  const resetFilters = useCallback(() => {
    setPage(0);
    setFilters(DEFAULT_FILTERS);
  }, []);

  const offset = page * ITEMS_PER_PAGE;

  const { data, loading, error } = useTicketListings({
    limit: ITEMS_PER_PAGE,
    offset,
    search: filters.search,
    priceRange: filters.priceRange,
    statusFilter: filters.statusFilter,
    promotedOnly: filters.promotedOnly,
    sortOption: filters.sortOption,
  });

  const listings = data.ticket_listings;
  const total = data.ticket_listings_aggregate.aggregate.count;

  const filtersApplied =
    Boolean(filters.search.trim()) ||
    filters.priceRange !== "all" ||
    filters.statusFilter !== "all" ||
    filters.promotedOnly;

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-gray-100">
          My listings
        </h1>
        <Button asChild className="w-fit bg-orange-500 text-white hover:bg-orange-600">
          <Link href="/dashboard/listings/new">
            <Home className="mr-2 h-4 w-4" />
            New listing
          </Link>
        </Button>
      </div>

      <ListingTableFilters
        searchQuery={filters.search}
        onSearchChange={(value) => updateFilters({ search: value })}
        promotedOnly={filters.promotedOnly}
        onPromotedOnlyChange={(value) => updateFilters({ promotedOnly: value })}
        priceRange={filters.priceRange}
        onPriceRangeChange={(value) => updateFilters({ priceRange: value })}
        statusFilter={filters.statusFilter}
        onStatusFilterChange={(value) => updateFilters({ statusFilter: value })}
        sortOption={filters.sortOption}
        onSortChange={(value) => updateFilters({ sortOption: value })}
        onReset={resetFilters}
      />

      <div className="flex items-center justify-between text-sm text-muted-foreground">
        <span>
          Showing {listings.length} of {total}
        </span>
        <span>Items per page: {ITEMS_PER_PAGE}</span>
      </div>

      {loading && (
        <span className="sr-only" role="status">
          Loading listings...
        </span>
      )}

      <div className="overflow-hidden rounded-lg border border-border">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead className="w-16">ID No.</TableHead>
              <TableHead>Listing name</TableHead>
              <TableHead>Location</TableHead>
              <TableHead>Offers</TableHead>
              <TableHead>Status</TableHead>
              <TableHead>Promoted</TableHead>
              <TableHead>Price</TableHead>
              <TableHead>Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loading ? (
              Array.from({ length: ITEMS_PER_PAGE }).map((_, index) => (
                <TableRow key={index}>
                  <TableCell>
                    <Skeleton className="h-4 w-6" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-32" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-24" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-10" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-5 w-20 rounded-full" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-8" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-4 w-16" />
                  </TableCell>
                  <TableCell>
                    <Skeleton className="h-8 w-8" />
                  </TableCell>
                </TableRow>
              ))
            ) : error || listings.length === 0 ? (
              <TableRow>
                <TableCell colSpan={8} className="py-10 text-center text-muted-foreground">
                  {error ? (
                    "Failed to load listings."
                  ) : filtersApplied ? (
                    <span className="inline-flex flex-col items-center gap-2" data-testid="listings-empty-filtered">
                      No listings match your current filters.
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        onClick={resetFilters}
                      >
                        Clear filters
                      </Button>
                    </span>
                  ) : (
                    "No listings found."
                  )}
                </TableCell>
              </TableRow>
            ) : (
              listings.map((listing, index) => (
                <TableRow key={listing.id}>
                  <TableCell className="text-muted-foreground">
                    {offset + index + 1}
                  </TableCell>
                  <TableCell className="font-semibold text-foreground">
                    {listing.name}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {listing.location}
                  </TableCell>
                  <TableCell className="text-muted-foreground">
                    {listing.offers}
                  </TableCell>
                  <TableCell>
                    <ListingStatusBadge status={listing.status} />
                  </TableCell>
                  <TableCell>
                    {listing.promoted && (
                      <span className="text-lg text-orange-500" aria-label="Promoted listing">
                        🔥
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="font-medium text-foreground">
                    ${listing.price.toLocaleString()}
                  </TableCell>
                  <TableCell>
                    <ListingActionsMenu listingId={Number(listing.id)} />
                  </TableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </div>

      {total > ITEMS_PER_PAGE && (
        <div className="flex items-center justify-between pt-2">
          <span className="text-sm text-muted-foreground">
            Showing {listings.length} of {total}
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              aria-label="Previous page"
              title="Previous page"
              disabled={page === 0}
              onClick={() => setPage((current) => current - 1)}
              className="px-2 text-sm disabled:opacity-40"
            >
              ←
            </button>
            <span className="text-sm text-muted-foreground">Page {page + 1}</span>
            <button
              type="button"
              aria-label="Next page"
              title="Next page"
              disabled={(page + 1) * ITEMS_PER_PAGE >= total}
              onClick={() => setPage((current) => current + 1)}
              className="px-2 text-sm disabled:opacity-40"
            >
              →
            </button>
          </div>
          <span className="text-sm text-muted-foreground">
            Items per page: {ITEMS_PER_PAGE}
          </span>
        </div>
      )}
    </div>
  );
}
