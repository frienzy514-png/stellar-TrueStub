"use client";

import Link from "next/link";
import { Button } from "@/components/ui/button";
import { CopyButton } from "@/components/ui/copy-button";
import { useWalletContext } from "@/components/tw-blocks/wallet-kit/WalletProvider";
import { useEscrowsBySignerQuery } from "@/components/tw-blocks/tanstack/useEscrowsBySignerQuery";

interface EscrowOverviewCardProps {
  /** Optional escrow/contract ID to show with a copy action. */
  contractId?: string;
}

/**
 * Mirrors EscrowDashboard "Total Escrows" (useEscrowsBySignerQuery, active + validateOnChain).
 */
export function EscrowOverviewCard({ contractId }: EscrowOverviewCardProps = {}) {
  const { walletAddress } = useWalletContext();
  const signer = walletAddress ?? "";

  const { data: myEscrows = [], isLoading } = useEscrowsBySignerQuery({
    signer,
    enabled: !!signer,
    validateOnChain: true,
    isActive: true,
  });

  const total = myEscrows.length;

  const countDisplay = !signer ? (
    <span className="text-muted-foreground">—</span>
  ) : isLoading ? (
    <span className="text-muted-foreground">…</span>
  ) : (
    total
  );

  return (
    <div className="rounded-lg border p-4 bg-card">
      <div className="flex items-center justify-between mb-3">
        <h3 className="font-semibold">My Escrows</h3>
        <Link
          href="/dashboard/escrow-dashboard"
          className="text-sm text-primary hover:underline shrink-0"
        >
          View all escrows →
        </Link>
      </div>

      <div className="mb-3">
        <p className="text-3xl font-bold tabular-nums">{countDisplay}</p>
        <p className="text-xs text-muted-foreground mt-0.5">Total escrows</p>
      </div>

      {contractId && (
        <div className="mb-3 rounded-md border bg-muted/40 p-2">
          <p className="text-xs text-muted-foreground">Contract ID</p>
          <div className="flex items-start gap-1">
            <p className="font-mono text-xs text-foreground break-all flex-1">
              {contractId}
            </p>
            <CopyButton
              value={contractId}
              label="Copy contract ID"
              className="shrink-0"
            />
          </div>
        </div>
      )}

      <p className="text-sm text-muted-foreground">
        Monitor escrows where you are approver, marker, or releaser.
      </p>
      <Button variant="outline" className="mt-3 w-full" asChild>
        <Link href="/dashboard/escrow-dashboard">Open Escrow Dashboard</Link>
      </Button>
    </div>
  );
}
