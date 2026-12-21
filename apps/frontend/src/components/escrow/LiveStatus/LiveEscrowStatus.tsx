"use client";

import React from "react";

import { Button } from "@/components/ui/button";
import { useEscrowUpdates } from "../hook/useEscrowUpdates";

export function LiveEscrowStatus({ escrowId }: { escrowId: string }) {
  const { status, isLoading, error, retry } = useEscrowUpdates(escrowId);

  if (isLoading) {
    return (
      <div
        role="status"
        aria-live="polite"
        aria-busy="true"
        className="flex items-center gap-3 p-3 rounded-2xl shadow-sm border bg-white"
      >
        <span className="sr-only">Loading live escrow status…</span>
        <div className="h-3 w-3 animate-pulse rounded-full bg-gray-400" />
        <div className="flex flex-col gap-2">
          <div className="h-5 w-32 animate-pulse rounded bg-gray-200" />
          <div className="h-4 w-48 animate-pulse rounded bg-gray-100" />
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div
        role="alert"
        className="flex flex-col gap-2 rounded-2xl border border-red-200 bg-red-50 p-3 text-sm text-red-600"
      >
        <span aria-live="assertive">
          Live escrow status is unavailable — updates could not be loaded.
        </span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="self-start border-red-300 text-red-600 hover:bg-red-100"
          onClick={retry}
        >
          Retry
        </Button>
      </div>
    );
  }

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        className="flex items-center gap-3 p-3 rounded-2xl shadow-sm border bg-white"
      >
        <div className="relative flex items-center">
          <span
            className={`w-3 h-3 rounded-full ${
              status === "pending"
                ? "bg-gray-400"
                : status === "pending_action"
                  ? "bg-yellow-500"
                  : status === "milestone_approved"
                    ? "bg-green-500"
                    : status === "disputed"
                      ? "bg-red-500"
                      : "bg-gray-400"
            }`}
          />
          <span
            className={`absolute inline-flex w-3 h-3 rounded-full opacity-75 animate-ping ${
              status === "pending"
                ? "bg-gray-400"
                : status === "pending_action"
                  ? "bg-yellow-500"
                  : status === "milestone_approved"
                    ? "bg-green-500"
                    : status === "disputed"
                      ? "bg-red-500"
                      : "bg-gray-400"
            }`}
          />
        </div>

        <div className="flex flex-col">
          <span
            className={`font-semibold capitalize text-xl ${
              status === "pending"
                ? "text-gray-500"
                : status === "pending_action"
                  ? "text-yellow-600"
                  : status === "milestone_approved"
                    ? "text-green-600"
                    : status === "disputed"
                      ? "text-red-600"
                      : "text-gray-600"
            }`}
          >
            {status.replace("_", " ")}
          </span>
          <span className="text-base text-black">
            Last updated: {new Date().toLocaleTimeString()}
          </span>
        </div>
      </div>
    </>
  );
}