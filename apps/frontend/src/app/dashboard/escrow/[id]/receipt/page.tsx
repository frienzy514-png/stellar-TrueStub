"use client";

import { use } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { PrintReceiptButton } from "@/components/escrow/PrintReceiptButton";
import { useEscrowStatus } from "@/components/escrow/hook/useEscrowStatus";
import { useWallet } from "@/components/auth/wallet/hooks/wallet.hook";
import { formatEscrowAmount } from "@/lib/formatEscrowAmount";
import { isFeatureEnabled } from "@/lib/featureFlags";

const explorerNetwork =
  process.env.NEXT_PUBLIC_TRUSTLESS_NETWORK === "mainnet" ? "public" : "testnet";

const RECEIPT_STATUSES = ["released", "completed"];

/** Wallet addresses that count as a party to the escrow (buyer, seller, receiver, signer). */
function partyWallets(escrow: Record<string, any>): string[] {
  const roles = escrow.roles ?? {};
  return [
    escrow.approver,
    escrow.serviceProvider,
    escrow.receiver,
    escrow.releaseSigner,
    roles.approver,
    roles.serviceProvider,
    roles.receiver,
    roles.releaseSigner,
  ].filter((wallet): wallet is string => typeof wallet === "string" && wallet.length > 0);
}

function Message({ id, children }: { id: string; children: React.ReactNode }) {
  return (
    <div className="mx-auto flex max-w-md flex-col items-start gap-4 py-16">
      <p className="text-base">{children}</p>
      <Link
        href={`/dashboard/escrow/${encodeURIComponent(id)}`}
        className="font-semibold text-primary underline underline-offset-4"
      >
        Back to escrow
      </Link>
    </div>
  );
}

/**
 * Printable receipt for a released escrow (#197). Loads the escrow the same
 * way the escrow detail page does (connected wallet + Trustless Work), and
 * only shows it to a wallet that is a party to the escrow.
 */
export default function EscrowReceiptPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  if (!isFeatureEnabled("ESCROW_RECEIPTS")) notFound();

  const { address } = useWallet();
  const { data: escrow, isLoading, isError } = useEscrowStatus({
    contractId: id,
    signer: address ?? "",
    enabled: !!address && !!id,
    validateOnChain: false,
  });

  if (!address) {
    return <Message id={id}>Connect the wallet you used for this escrow to view its receipt.</Message>;
  }
  if (isLoading) {
    return (
      <div role="status" aria-busy="true" className="mx-auto max-w-2xl py-16 text-muted-foreground">
        Loading receipt…
      </div>
    );
  }
  if (isError) {
    return <Message id={id}>The receipt couldn&rsquo;t be loaded. Check your connection and try again.</Message>;
  }

  const record = (escrow ?? null) as Record<string, any> | null;
  // Same answer for "doesn't exist" and "not yours", so receipts can't be probed by id.
  if (!record || !partyWallets(record).includes(address)) {
    return <Message id={id}>There&rsquo;s no receipt for this escrow on your account.</Message>;
  }

  const status = String(record.status ?? "").toLowerCase();
  if (!RECEIPT_STATUSES.includes(status)) {
    return <Message id={id}>A receipt is available once the escrow has been released to the seller.</Message>;
  }

  const contractId: string = record.contractId ?? id;
  const currency: string = record.tokenSymbol ?? record.currency ?? "USDC";
  const amount = formatEscrowAmount(Number(record.balance ?? record.amount ?? 0), currency);
  const explorerUrl = `https://stellar.expert/explorer/${explorerNetwork}/contract/${encodeURIComponent(contractId)}`;
  const issued = record.createdAt
    ? new Date(record.createdAt).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric" })
    : "—";

  const rows: [string, string][] = [
    ["Receipt for", record.engagementId ?? contractId],
    ["Event / listing", record.title ?? record.description ?? "Escrow"],
    ["Amount", amount],
    ["Buyer", record.approver ?? record.roles?.approver ?? "—"],
    ["Seller", record.serviceProvider ?? record.roles?.serviceProvider ?? "—"],
    ["Issued", issued],
    ["Escrow contract", contractId],
  ];

  return (
    <div className="mx-auto max-w-2xl space-y-6">
      <div className="flex items-center justify-between print:hidden">
        <Link
          href={`/dashboard/escrow/${encodeURIComponent(id)}`}
          className="flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          Back to escrow
        </Link>
        <PrintReceiptButton />
      </div>

      <article className="print-receipt rounded-lg border border-border bg-card p-8 text-card-foreground">
        <header className="border-b border-border pb-4">
          <p className="text-sm font-semibold text-primary">TrueStub</p>
          <h1 className="font-display mt-1 text-4xl">Escrow receipt</h1>
          <p className="mt-1 text-sm text-muted-foreground">Released to the seller</p>
        </header>

        <dl className="mt-6 grid gap-4 text-sm">
          {rows.map(([label, value]) => (
            <div key={label} className="flex justify-between gap-6">
              <dt className="text-muted-foreground">{label}</dt>
              <dd className="break-all text-right font-medium">{value}</dd>
            </div>
          ))}
        </dl>

        <footer className="mt-8 border-t border-border pt-4 text-xs text-muted-foreground">
          <p>
            Verify this transaction on the Stellar network:{" "}
            <a
              href={explorerUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 break-all text-primary underline"
            >
              {explorerUrl}
              <ExternalLink className="h-3 w-3 print:hidden" aria-hidden="true" />
            </a>
          </p>
        </footer>
      </article>
    </div>
  );
}
