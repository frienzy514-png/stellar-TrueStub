import { Skeleton } from "@/components/ui/skeleton";
import { TicketListingCardSkeleton } from "@/components/ticket-listing/TicketListingCardSkeleton";

/**
 * Route-level loading UI for listing pages.
 *
 * Matches the listing detail layout (gallery, details, booking card) so the
 * page does not jump when data is ready.
 */
export default function ListingLoading() {
  return (
    <div
      className="container mx-auto pb-8 max-w-7xl min-h-screen bg-background"
      role="status"
      aria-busy="true"
      aria-label="Loading listing"
    >
      <span className="sr-only">Loading listing…</span>

      <div className="px-4 md:px-6 my-4 lg:mb-6">
        <Skeleton className="h-8 w-48" />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 mb-8 px-2 md:px-6">
        <div className="lg:col-span-8 space-y-2">
          <Skeleton className="aspect-video md:aspect-[16/9] w-full rounded-lg" />
          <div className="flex gap-2 py-2">
            {Array.from({ length: 4 }).map((_, index) => (
              <Skeleton
                key={index}
                className="h-16 w-16 md:h-20 md:w-20 flex-shrink-0 rounded-md"
              />
            ))}
          </div>
        </div>
        <div className="lg:col-span-4 grid grid-cols-3 lg:grid-cols-1 gap-2">
          {Array.from({ length: 3 }).map((_, index) => (
            <Skeleton
              key={index}
              className="h-24 lg:h-full min-h-[120px] w-full rounded-lg"
            />
          ))}
        </div>
      </div>

      <div className="grid grid-cols-1 xl:grid-cols-3 gap-8 px-2 md:px-6">
        <div className="xl:col-span-2 space-y-6">
          <Skeleton className="h-36 w-full rounded-xl" />
          <Skeleton className="h-16 w-full rounded-xl" />
          <Skeleton className="h-44 w-full rounded-xl" />
          <Skeleton className="h-32 w-full rounded-xl" />
        </div>
        <div className="xl:col-span-1">
          <div className="hidden xl:block sticky top-24">
            <TicketListingCardSkeleton />
          </div>
          <Skeleton className="xl:hidden h-16 w-full rounded-xl" />
        </div>
      </div>
    </div>
  );
}
