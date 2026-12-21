"use client";

import {
    useEscrowSubscription,
    type EscrowSubscriptionResult,
} from "@/hooks/useEscrowSubscription";
import { Button } from "@/components/ui/button";
import { formatDistanceToNow } from "date-fns";
import { useState } from "react";

interface RealTimeEscrowStatusProps {
    escrowId: string;
    /** When set, the subscription is assumed to be owned by the parent (single subscription). */
    subscription?: EscrowSubscriptionResult;
    /** Called when the user retries after a connection error on a parent-owned subscription. */
    onRetry?: () => void;
}

const STATUS_BADGES: Record<string, string> = {
    pending: "bg-yellow-100 text-yellow-800",
    funded: "bg-blue-100 text-blue-800",
    active: "bg-indigo-100 text-indigo-800",
    completed: "bg-green-100 text-green-800",
    released: "bg-green-100 text-green-800",
    disputed: "bg-red-100 text-red-800",
};

export function RealTimeEscrowStatus({
    escrowId,
    subscription,
    onRetry,
}: RealTimeEscrowStatusProps) {
    // Toggling `skip` off/on forces Apollo to re-establish the subscription,
    // which is how the retry button recovers from a dropped connection.
    const [resubscribing, setResubscribing] = useState(false);
    const internal = useEscrowSubscription(escrowId, {
        skip: subscription !== undefined || resubscribing,
    });
    const { escrow, loading, error } = subscription ?? internal;

    const handleRetry = () => {
        if (subscription) {
            onRetry?.();
            return;
        }
        setResubscribing(true);
        // Re-enable the subscription on the next tick so `skip` transitions
        // false -> true -> false and Apollo resubscribes.
        setTimeout(() => setResubscribing(false), 0);
    };

    const isLoading = loading || resubscribing;

    if (isLoading) {
        return (
            <div
                role="status"
                aria-live="polite"
                aria-busy="true"
                className="animate-pulse rounded-lg border border-gray-200 p-4"
            >
                <span className="sr-only">Loading live escrow status…</span>
                <div className="h-4 w-24 rounded bg-gray-200" />
                <div className="mt-2 h-3 w-40 rounded bg-gray-100" />
            </div>
        );
    }

    if (error) {
        return (
            <div
                role="alert"
                className="flex flex-col gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-600"
            >
                <span aria-live="assertive">
                    Unable to connect to live escrow updates
                </span>
                <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="self-start border-red-300 text-red-600 hover:bg-red-100"
                    onClick={handleRetry}
                >
                    Retry connection
                </Button>
            </div>
        );
    }

    if (!escrow) return null;

    const badgeClass =
        STATUS_BADGES[escrow.status] ?? "bg-gray-100 text-gray-800";
    const fundedCount = escrow.escrow_transaction_users.filter(
        (u: any) => u.funding_status === "funded",
    ).length;
    const totalUsers = escrow.escrow_transaction_users.length;

    return (
        <div
            role="status"
            aria-live="polite"
            className="rounded-lg border border-gray-200 p-4"
        >
            <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                    <span
                        className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ${badgeClass}`}
                    >
                        {escrow.status}
                    </span>
                    <span className="text-xs text-gray-500">
                        {fundedCount}/{totalUsers} funded
                    </span>
                </div>
                <span className="text-xs text-gray-400">
                    {formatDistanceToNow(new Date((escrow as any).updated_at as any), {
                        addSuffix: true,
                    })}
                </span>
            </div>
        </div>
    );
}
