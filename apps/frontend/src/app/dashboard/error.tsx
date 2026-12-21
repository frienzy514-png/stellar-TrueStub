"use client";

import { useEffect } from "react";
import Link from "next/link";
import * as Sentry from "@sentry/nextjs";
import { AlertTriangle, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";

interface DashboardErrorProps {
  error: Error & { digest?: string };
  reset: () => void;
}

/**
 * Route-level error UI for the dashboard segment.
 *
 * Keeps the dashboard shell (sidebar/header) mounted while showing a friendly
 * message, a retry action, and a way back to a safe dashboard route.
 */
export default function DashboardError({ error, reset }: DashboardErrorProps) {
  useEffect(() => {
    console.error("Dashboard error:", error);
    Sentry.captureException(error);
  }, [error]);

  return (
    <div
      role="alert"
      className="flex min-h-[400px] flex-col items-center justify-center rounded-2xl border border-red-500/20 bg-white p-8 text-center dark:bg-gray-900"
    >
      <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full bg-red-50 dark:bg-red-900/30">
        <AlertTriangle className="h-6 w-6 text-red-600 dark:text-red-400" aria-hidden="true" />
      </div>

      <h1 className="mb-2 text-2xl font-bold text-gray-900 dark:text-gray-100">
        Something went wrong
      </h1>
      <p className="mb-6 max-w-md text-sm text-gray-600 dark:text-gray-400">
        We could not load this part of your dashboard. Try again, or go back to
        your dashboard home.
      </p>

      <div className="flex flex-col gap-3 sm:flex-row">
        <Button type="button" onClick={reset}>
          <RefreshCw className="mr-2 h-4 w-4" aria-hidden="true" />
          Try again
        </Button>
        <Button variant="outline" asChild>
          <Link href="/dashboard">Back to dashboard</Link>
        </Button>
      </div>
    </div>
  );
}
