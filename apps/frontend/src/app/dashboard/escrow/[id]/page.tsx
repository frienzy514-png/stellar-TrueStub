"use client";

import { use } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { EscrowOverviewCard } from "@/components/escrow/EscrowOverviewCard";
import { EscrowStatusBadge } from "@/components/escrow/EscrowStatusBadge";
import { InvoiceHeader } from "@/components/escrow/InvoiceHeader";
import { ProcessStepper } from "@/components/escrow/ProcessStepper";
import { EscrowPartyInfo } from "@/components/escrow/views/EscrowPartyInfo";
import { MilestoneProgress } from "@/components/dashboard/milestone-progress";
import { formatEscrowAmount } from "@/lib/formatEscrowAmount";
import { RatingReviewModal } from "@/components/ratings/RatingReviewModal";
import { RaiseDisputeModal } from "@/components/dispute/RaiseDisputeModal";
import { DisputeArbitrationCard } from "@/components/dispute/DisputeArbitrationCard";
import { useEscrowStatus } from "@/components/escrow/hook/useEscrowStatus";
import { useWallet } from "@/components/auth/wallet/hooks/wallet.hook";
import type { Milestone } from "@/components/dashboard/RoleEscrowDashboard";
import { Button } from "@/components/ui/button";
import { isFeatureEnabled } from "@/lib/featureFlags";
import { useRouter } from "next/navigation";

/**
 * Maps the Trustless Work indexer milestone shape to the Milestone type used
 * by MilestoneProgress.  Accepts whatever the indexer returns and fills gaps
 * with safe defaults so the UI never blows up with real data.
 */
function normalizeMilestones(raw: unknown): Milestone[] {
  if (!Array.isArray(raw)) return [];
  return raw.map((m: any, i: number) => ({
    id: m.id ?? String(i),
    name: m.description ?? m.name ?? `Milestone ${i + 1}`,
    status: m.flags?.released
      ? "completed"
      : m.flags?.disputed
        ? "rejected"
        : m.approved
          ? "in_progress"
          : "pending",
    dueDate: m.dueDate ?? undefined,
    completedAt: m.completedAt ?? undefined,
  }));
}

export default function EscrowDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = use(params);
  const router = useRouter();
  const { address } = useWallet();

  const {
    data: escrow,
    isLoading,
    isError,
  } = useEscrowStatus({
    contractId: id,
    signer: address ?? "",
    enabled: !!address && !!id,
    validateOnChain: false,
  });

  if (isLoading || (!address && !escrow)) {
    return (
      <div className="flex items-center justify-center min-h-[60vh]">
        <div
          role="status"
          aria-label="Loading escrow"
          className="animate-spin rounded-full h-12 w-12 border-t-2 border-b-2 border-primary dark:border-white"
        />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-red-500 dark:text-red-400">
          Failed to load escrow details. Please try again.
        </p>
        <Button variant="outline" onClick={() => router.refresh()}>
          Retry
        </Button>
      </div>
    );
  }

  if (!escrow) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[60vh] gap-4">
        <p className="text-gray-500 dark:text-slate-400">Escrow not found.</p>
        <Link
          href="/dashboard/escrow"
          className="text-blue-600 dark:text-blue-400 hover:underline"
        >
          Back to My Escrows
        </Link>
      </div>
    );
  }

  // Normalise fields from the Trustless Work indexer response
  const escrowAny = escrow as any;
  const contractId: string = escrowAny.contractId ?? id;
  const rawStatus: string = escrowAny.status ?? "unknown";
  const amount: number = Number(escrowAny.balance ?? escrowAny.amount ?? 0);
  const currency: string = escrowAny.tokenSymbol ?? escrowAny.currency ?? "USDC";
  const formattedAmount = formatEscrowAmount(amount, currency);

  const invoiceNumber: string =
    escrowAny.engagementId ?? escrowAny.invoiceNumber ?? contractId;
  const subject: string =
    escrowAny.title ??
    escrowAny.description ??
    escrowAny.subject ??
    "Escrow";
  const issued: string = escrowAny.createdAt
    ? new Date(escrowAny.createdAt).toLocaleDateString("en-US", {
        year: "numeric",
        month: "long",
        day: "numeric",
      })
    : "—";
  const dueDate: string = escrowAny.dueDate ?? "—";
  const billingDetails: string = escrowAny.description ?? subject;

  const milestones = normalizeMilestones(escrowAny.milestones ?? []);

  // Party info — supply all fields required by EscrowTenant / EscrowBeneficiary
  // so EscrowPartyInfo never receives an incomplete shape.
  const tenant: import("@/components/escrow/views/types").EscrowTenant =
    escrowAny.tenant ?? {
      name: escrowAny.approver ?? "—",
      wallet: escrowAny.approver ?? "",
      email: "",
      rentalDate: "—",
      depositAmount: formattedAmount,
    };
  const owner: import("@/components/escrow/views/types").EscrowParty =
    escrowAny.owner ?? {
      name: escrowAny.disputeResolver ?? "—",
      wallet: escrowAny.disputeResolver ?? "",
      email: "",
    };
  const beneficiary: import("@/components/escrow/views/types").EscrowBeneficiary =
    escrowAny.beneficiary ?? {
      name: escrowAny.serviceProvider ?? "—",
      wallet: escrowAny.serviceProvider ?? "",
      email: "",
      releasedDate: "—",
      depositAmount: formattedAmount,
      phone: "",
    };

  return (
    <div className="space-y-6 max-w-6xl mx-auto">
      <div className="flex items-center gap-2 text-sm w-fit">
        <Link
          href="/dashboard/escrow"
          className="flex items-center gap-2 text-gray-400 hover:text-gray-900 dark:hover:text-white transition-colors"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to My Escrows
        </Link>
      </div>

      <InvoiceHeader invoiceNumber={invoiceNumber} status={rawStatus as any} />

      {isFeatureEnabled("ESCROW_RECEIPTS") &&
        ["released", "completed"].includes(rawStatus.toLowerCase()) && (
          <Link
            href={`/dashboard/escrow/${encodeURIComponent(contractId)}/receipt`}
            className="inline-block text-sm font-semibold text-primary underline underline-offset-4"
          >
            View printable receipt
          </Link>
        )}

      <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,1fr)_280px] gap-6">
        <div className="space-y-6">
          <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm shadow-slate-100/50 dark:border-slate-700 dark:bg-slate-900">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-4">
                <div>
                  <p className="text-sm text-gray-400">Escrow amount</p>
                  <p className="text-2xl font-semibold text-gray-900 dark:text-white">
                    {formattedAmount}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-400">Escrow address</p>
                  <p className="font-mono text-sm text-gray-900 dark:text-white break-all">
                    {contractId}
                  </p>
                </div>
                <div>
                  <p className="text-sm text-gray-400">Issued</p>
                  <p className="text-sm text-gray-900 dark:text-white">{issued}</p>
                </div>
              </div>

              <div className="flex flex-col justify-between rounded-3xl border border-gray-100 bg-slate-50 p-5 dark:border-slate-700 dark:bg-slate-800 space-y-4">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <p className="text-sm text-gray-400">Current Status</p>
                    <EscrowStatusBadge status={rawStatus as any} />
                  </div>
                  <RaiseDisputeModal
                    contractId={contractId}
                    engagementId={invoiceNumber}
                    userWallet={tenant?.wallet}
                    userRole="buyer"
                  />
                </div>
                <div>
                  <p className="text-sm text-gray-400">Booking subject</p>
                  <p className="text-sm text-gray-900 dark:text-white">{subject}</p>
                </div>
              </div>
            </div>
          </div>

          {/* Dispute / Arbitration card */}
          {rawStatus === "DISPUTED" && (
            <DisputeArbitrationCard
              contractId={contractId}
              engagementId={invoiceNumber}
              arbitratorAddress={owner?.wallet ?? ""}
            />
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm shadow-slate-100/50 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Process</h2>
              <p className="text-sm text-gray-400 mb-4">
                Timeline view of the escrow status and milestone progress.
              </p>
              <ProcessStepper currentStep={milestones.filter((m) => m.status === "completed").length} />
            </div>

            <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm shadow-slate-100/50 dark:border-slate-700 dark:bg-slate-900">
              <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Milestone progress</h2>
              <p className="text-sm text-gray-400 mb-4">
                Review milestone completion, pending steps, and due dates.
              </p>
              <MilestoneProgress milestones={milestones} />
            </div>
          </div>

          <div className="grid grid-cols-1 xl:grid-cols-3 gap-6">
            <EscrowPartyInfo variant="tenant" tenant={tenant} />
            <EscrowPartyInfo variant="owner" owner={owner} />
            <EscrowPartyInfo variant="beneficiary" beneficiary={beneficiary} />
          </div>

          <div className="rounded-3xl border border-yellow-500/30 bg-yellow-50/40 dark:bg-yellow-950/20 p-6 shadow-sm">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div className="space-y-1">
                <h3 className="text-base font-semibold text-gray-900 dark:text-white flex items-center gap-2">
                  <span>⭐</span> Post-Transaction Ratings &amp; Reputation
                </h3>
                <p className="text-xs text-muted-foreground">
                  Leave a verified review for your counterparty once the ticket or service escrow completes.
                </p>
              </div>
              <div className="flex flex-wrap gap-2">
                <RatingReviewModal
                  escrowId={contractId}
                  reviewerId={tenant.wallet}
                  reviewerName={tenant.name}
                  revieweeId={beneficiary.wallet}
                  revieweeName={beneficiary.name}
                  role="buyer"
                />
              </div>
            </div>
          </div>
        </div>

        <div className="space-y-6">
          <EscrowOverviewCard contractId={contractId} />
          <div className="rounded-3xl border border-gray-200 bg-white p-6 shadow-sm shadow-slate-100/50 dark:border-slate-700 dark:bg-slate-900">
            <h2 className="text-lg font-semibold text-gray-900 dark:text-white">Invoice details</h2>
            <div className="mt-4 grid gap-3">
              <div className="flex justify-between text-sm text-gray-500 dark:text-slate-400">
                <span>Due date</span>
                <span>{dueDate}</span>
              </div>
              <div className="flex justify-between text-sm text-gray-500 dark:text-slate-400">
                <span>Amount billed</span>
                <span>{formattedAmount}</span>
              </div>
              <div className="flex justify-between text-sm text-gray-500 dark:text-slate-400">
                <span>Billing details</span>
                <span>{billingDetails}</span>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
