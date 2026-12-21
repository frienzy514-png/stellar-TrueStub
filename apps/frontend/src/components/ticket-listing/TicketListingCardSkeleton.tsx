import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Skeleton } from "@/components/ui/skeleton";
import { cn } from "@/lib/utils";

interface TicketListingCardSkeletonProps {
  className?: string;
}

/**
 * Loading placeholder for {@link TicketListingCard}.
 *
 * Mirrors the card's outer dimensions and section spacing so the layout does
 * not shift when the real listing data resolves.
 */
export function TicketListingCardSkeleton({
  className,
}: TicketListingCardSkeletonProps) {
  return (
    <Card
      className={cn(
        "w-full max-w-md sticky top-4 !rounded-3xl !shadow-none border-black/10",
        className,
      )}
      role="status"
      aria-busy="true"
      aria-label="Loading listing details"
    >
      <span className="sr-only">Loading listing details…</span>
      <CardHeader className="pb-4">
        <CardTitle className="flex items-center space-x-2">
          <Skeleton className="h-6 w-40" />
        </CardTitle>
      </CardHeader>

      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Skeleton className="h-4 w-36" />
          <Skeleton className="h-12 w-full rounded-3xl" />
        </div>

        <div className="space-y-2">
          <Skeleton className="h-4 w-20" />
          <Skeleton className="h-12 w-full rounded-3xl" />
        </div>

        <Skeleton className="h-5 w-48" />

        <div className="space-y-3 border-t pt-4">
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-4 w-24" />
            <Skeleton className="h-4 w-16" />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-4 w-20" />
            <Skeleton className="h-4 w-14" />
          </div>
          <div className="flex items-center justify-between gap-4">
            <Skeleton className="h-5 w-16" />
            <Skeleton className="h-5 w-20" />
          </div>
        </div>

        <Skeleton className="h-12 w-full rounded-md" />
      </CardContent>
    </Card>
  );
}

export default TicketListingCardSkeleton;
