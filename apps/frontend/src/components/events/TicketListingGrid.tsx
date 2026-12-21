'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';
import { Loader2 } from 'lucide-react';
import type { EventListing } from '@/types/event';
import { Button } from '@/components/ui/button';
import ListingCard from './ListingCard';

export const DEFAULT_LISTINGS_PAGE_SIZE = 12;

interface TicketListingGridProps {
  listings: EventListing[];
  onListingClick: (listing: EventListing) => void;
  /** Number of listings revealed per page/chunk. Defaults to 12. */
  pageSize?: number;
  /**
   * When set, the number of loaded pages is mirrored to this URL search
   * param (e.g. `?page=3`) so a reload or shared link restores the same
   * amount of results. Omit to keep pagination purely in component state.
   */
  pageParam?: string;
  /** Automatically load the next page when the end of the grid scrolls into view. Defaults to true. */
  infiniteScroll?: boolean;
}

function readPageFromUrl(param: string): number {
  if (typeof window === 'undefined') return 1;
  const raw = new URLSearchParams(window.location.search).get(param);
  const parsed = raw ? Number.parseInt(raw, 10) : NaN;
  return Number.isFinite(parsed) && parsed > 0 ? parsed : 1;
}

function writePageToUrl(param: string, page: number) {
  if (typeof window === 'undefined') return;
  const url = new URL(window.location.href);
  if (page <= 1) {
    url.searchParams.delete(param);
  } else {
    url.searchParams.set(param, String(page));
  }
  if (url.href !== window.location.href) {
    // replaceState keeps "load more" from flooding the history stack.
    window.history.replaceState(window.history.state, '', url);
  }
}

/**
 * Renders ticket listings in pages instead of all at once.
 *
 * Pagination model (issue #753):
 * - Listings are revealed in chunks of `pageSize`; `page` is the number of
 *   chunks currently shown (page 2 = first 24 items with the default size).
 * - The next chunk loads when the sentinel below the grid enters the
 *   viewport (infinite scroll), or via the "Load more" button, which is
 *   always available as a keyboard/no-JS-observer fallback.
 * - Changing the result set (filters, search, sort) resets to page 1.
 * - With `pageParam`, the page count is persisted as a URL search param.
 */
export default function TicketListingGrid({
  listings,
  onListingClick,
  pageSize = DEFAULT_LISTINGS_PAGE_SIZE,
  pageParam,
  infiniteScroll = true,
}: TicketListingGridProps) {
  const safePageSize = Math.max(1, Math.floor(pageSize));
  const totalPages = Math.max(1, Math.ceil(listings.length / safePageSize));

  const [page, setPage] = useState(1);
  const [isPending, startTransition] = useTransition();
  const sentinelRef = useRef<HTMLDivElement | null>(null);

  // Restore the page from the URL once on mount (client-only to avoid hydration mismatch).
  const restoredRef = useRef(false);
  useEffect(() => {
    if (!pageParam || restoredRef.current) return;
    restoredRef.current = true;
    setPage(readPageFromUrl(pageParam));
  }, [pageParam]);

  // Reset to the first page whenever the result set changes.
  const listingsKey = useMemo(() => listings.map((l) => l.id).join('|'), [listings]);
  const previousKeyRef = useRef(listingsKey);
  useEffect(() => {
    if (previousKeyRef.current === listingsKey) return;
    previousKeyRef.current = listingsKey;
    setPage(1);
  }, [listingsKey]);

  const currentPage = Math.min(page, totalPages);

  useEffect(() => {
    if (pageParam && restoredRef.current) writePageToUrl(pageParam, currentPage);
  }, [pageParam, currentPage]);

  const visibleListings = useMemo(
    () => listings.slice(0, currentPage * safePageSize),
    [listings, currentPage, safePageSize]
  );
  const hasMore = currentPage < totalPages;

  const loadMore = useCallback(() => {
    if (!hasMore || isPending) return;
    startTransition(() => {
      setPage((p) => Math.min(p + 1, totalPages));
    });
  }, [hasMore, isPending, totalPages]);

  useEffect(() => {
    if (!infiniteScroll || !hasMore) return;
    const node = sentinelRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) loadMore();
      },
      { rootMargin: '200px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [infiniteScroll, hasMore, loadMore]);

  return (
    <div className="space-y-6">
      <div
        className="grid grid-cols-1 gap-6 md:grid-cols-2 xl:grid-cols-3"
        aria-busy={isPending}
        data-testid="ticket-listing-grid"
      >
        {visibleListings.map((listing) => (
          <ListingCard
            key={listing.id}
            listing={listing}
            onClick={() => onListingClick(listing)}
          />
        ))}
      </div>

      {listings.length > 0 && (
        <div className="flex flex-col items-center gap-3" aria-live="polite">
          <p className="text-sm text-gray-500 dark:text-gray-400">
            Showing {visibleListings.length} of {listings.length} listing
            {listings.length !== 1 ? 's' : ''}
          </p>

          {hasMore ? (
            <>
              <div ref={sentinelRef} aria-hidden="true" className="h-px w-full" />
              <Button
                type="button"
                variant="outline"
                onClick={loadMore}
                disabled={isPending}
                data-testid="ticket-listing-load-more"
              >
                {isPending ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" aria-hidden="true" />
                    Loading…
                  </>
                ) : (
                  'Load more'
                )}
              </Button>
            </>
          ) : (
            totalPages > 1 && (
              <p
                className="text-sm text-gray-400 dark:text-gray-500"
                data-testid="ticket-listing-end"
              >
                You&apos;ve reached the end of the listings.
              </p>
            )
          )}
        </div>
      )}
    </div>
  );
}
