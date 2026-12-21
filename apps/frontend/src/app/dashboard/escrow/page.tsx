"use client";

import { EscrowStatusBadge } from "@/components/dashboard/EscrowStatusBadge";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useEscrowsBySignerQuery } from "@/components/tw-blocks/tanstack/useEscrowsBySignerQuery";
import { useWallet } from "@/components/auth/wallet/hooks/wallet.hook";

const FILTER_TABS = [
  "All",
  "Pending",
  "Active",
  "Completed",
  "Disputed",
] as const;

/** Map display filter tab labels to Trustless Work status strings. */
const FILTER_STATUS_MAP: Record<string, string[]> = {
  Pending: ["pending"],
  Active: ["funded", "transfer_confirmed", "transfer_finalized"],
  Completed: ["completed"],
  Disputed: ["disputed"],
};

export default function EscrowPage() {
  const router = useRouter();
  const { address } = useWallet();
  const [activeFilter, setActiveFilter] =
    useState<(typeof FILTER_TABS)[number]>("All");

  const { data: escrows = [], isLoading, isError } = useEscrowsBySignerQuery({
    signer: address ?? "",
    enabled: !!address,
    validateOnChain: false,
  });

  const handleViewEscrow = (id: string) => {
    router.push(`/dashboard/escrow/${id}`);
  };

  // #495 — navigate to the supported creation flow instead of console.log
  const handleNewEscrow = () => {
    router.push("/dashboard/event/create-escrow");
  };

  const formatCurrency = (amount: number) => {
    return new Intl.NumberFormat("en-US", {
      style: "currency",
      currency: "USD",
    }).format(amount);
  };

  const filteredEscrows = escrows.filter((escrow) => {
    if (activeFilter === "All") return true;
    const allowed = FILTER_STATUS_MAP[activeFilter] ?? [];
    return allowed.includes((escrow.status as string).toLowerCase());
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center min-h-[40vh]">
        <div
          role="status"
          aria-label="Loading escrows"
          className="animate-spin rounded-full h-10 w-10 border-t-2 border-b-2 border-primary dark:border-white"
        />
      </div>
    );
  }

  if (isError) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[40vh] gap-4">
        <p className="text-red-500 dark:text-red-400">
          Failed to load your escrows. Please try again.
        </p>
        <Button variant="outline" onClick={() => router.refresh()}>
          Retry
        </Button>
      </div>
    );
  }

  return (
    <div className="space-y-6 w-full">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="text-xl sm:text-2xl font-bold text-gray-900 dark:text-white">
          My Escrows
        </h1>
        <Button
          onClick={handleNewEscrow}
          className="flex items-center gap-2 sm:w-auto w-fit"
        >
          <PlusIcon className="h-4 w-4" />
          New Escrow
        </Button>
      </div>

      {/* Filter Tabs */}
      <div className="border-b border-gray-200 dark:border-slate-700 overflow-hidden">
        <nav className="-mb-px space-x-3  lg:space-x-8 w-full flex gap-2 overflow-hidden whitespace-nowrap items-start">
          {FILTER_TABS.map((tab) => (
            <button
              key={tab}
              onClick={() => setActiveFilter(tab)}
              className={`
                py-2 px-1 border-b-2 lg:text-sm text-xs font-medium transition-colors whitespace-nowrap
                ${
                  activeFilter === tab
                    ? "border-blue-500 text-blue-600 dark:text-blue-400"
                    : "border-transparent text-gray-500 hover:text-gray-700 hover:border-gray-300 dark:text-slate-400 dark:hover:text-slate-200 dark:hover:border-slate-600"
                }
              `}
            >
              {tab}
            </button>
          ))}
        </nav>
      </div>

      {/* Table */}
      <div className="bg-white dark:bg-slate-800 shadow rounded-lg w-screen lg:w-full border border-gray-200 dark:border-slate-700">
        <div className="scrollbar-thin w-full ">
          <Table>
            <TableHeader>
              <TableRow className="bg-gray-50 dark:bg-slate-700 border-b border-gray-200 dark:border-slate-700">
                <TableHead className="w-[100px] min-w-[100px] text-gray-600 dark:text-gray-300 font-semibold">ID</TableHead>
                <TableHead className="min-w-[200px] text-gray-600 dark:text-gray-300 font-semibold">Title</TableHead>
                <TableHead className="w-[120px] min-w-[120px] text-gray-600 dark:text-gray-300 font-semibold">
                  Amount
                </TableHead>
                <TableHead className="w-[120px] min-w-[120px] text-gray-600 dark:text-gray-300 font-semibold">
                  Status
                </TableHead>
                <TableHead className="w-[100px] min-w-[100px] text-right text-gray-600 dark:text-gray-300 font-semibold">
                  Actions
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {filteredEscrows.length === 0 ? (
                <TableRow className="border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800">
                  <TableCell
                    colSpan={5}
                    className="h-24 text-center text-gray-500 dark:text-slate-400"
                  >
                    No escrows found
                  </TableCell>
                </TableRow>
              ) : (
                filteredEscrows.map((escrow) => {
                  const escrowId = (escrow as any).contractId ?? (escrow as any).id ?? "";
                  const title =
                    (escrow as any).title ??
                    (escrow as any).metadata?.eventName ??
                    escrowId;
                  const amount = Number((escrow as any).balance ?? (escrow as any).amount ?? 0);
                  const status: string =
                    (escrow as any).status ?? "unknown";

                  return (
                    <TableRow key={escrowId} className="overflow-scroll border-b border-gray-200 dark:border-slate-700 bg-white dark:bg-slate-800 hover:bg-gray-50 dark:hover:bg-slate-700/50">
                      <TableCell className="font-mono text-sm text-gray-500 dark:text-gray-400">
                        {escrowId.slice(0, 8)}...
                      </TableCell>
                      <TableCell className="font-medium min-w-[200px] text-gray-900 dark:text-white">
                        <div className="truncate" title={title}>
                          {title}
                        </div>
                      </TableCell>
                      <TableCell className="font-medium min-w-[120px] text-gray-900 dark:text-white">
                        {formatCurrency(amount)}
                      </TableCell>
                      <TableCell className="min-w-[120px]">
                        <EscrowStatusBadge status={status as any} />
                      </TableCell>
                      <TableCell className="text-right min-w-[100px]">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => handleViewEscrow(escrowId)}
                          className="whitespace-nowrap bg-white border-gray-300 dark:bg-slate-700 dark:border-slate-600 dark:text-slate-300"
                        >
                          View
                        </Button>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        </div>

        {/* Pagination */}
        <div className="px-4 sm:px-6 py-3 border-t border-gray-200 dark:border-slate-700 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div className="text-sm text-gray-700 dark:text-slate-300">
            Showing <span className="font-medium">1</span> to{" "}
            <span className="font-medium">{filteredEscrows.length}</span> of{" "}
            <span className="font-medium">{filteredEscrows.length}</span>{" "}
            results
          </div>
          <div className="flex items-center space-x-1">
            <Button 
              variant="outline" 
              size="sm" 
              disabled
              className="bg-white border-gray-300 dark:bg-slate-700 dark:border-slate-600 dark:text-slate-400"
            >
              ←
            </Button>
            <Button
              variant="outline"
              size="sm"
              className="bg-blue-50 text-blue-600 border-blue-200 dark:bg-blue-600 dark:text-white dark:border-blue-500"
            >
              1
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              disabled
              className="bg-white border-gray-300 dark:bg-slate-700 dark:border-slate-600 dark:text-slate-400"
            >
              2
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              disabled
              className="bg-white border-gray-300 dark:bg-slate-700 dark:border-slate-600 dark:text-slate-400"
            >
              3
            </Button>
            <Button 
              variant="outline" 
              size="sm" 
              disabled
              className="bg-white border-gray-300 dark:bg-slate-700 dark:border-slate-600 dark:text-slate-400"
            >
              →
            </Button>
          </div>
        </div>
      </div>
    </div>
  );
}
