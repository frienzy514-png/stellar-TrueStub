'use client';

/**
 * WalletEscrowDashboard Component
 *
 * Main dashboard for monitoring escrow status across different roles.
 * Integrates with TrustlessWork API endpoints to fetch and display escrows.
 *
 * API Endpoints integrated:
 * - GET /escrow/single-release/get-escrow - Get single-release escrow details
 * - GET /escrow/multi-release/get-escrow - Get multi-release escrow details
 * - GET /helper/get-escrows-by-signer - Get escrows by wallet address
 * - GET /helper/get-escrows-by-role - Get escrows by role (marker/approver/releaser)
 *
 * @example
 * ```tsx
 * <WalletEscrowDashboard />
 * ```
 */

import { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import Link from 'next/link';
import { EscrowCard } from './EscrowCard';
import { useEscrowsBySignerQuery } from '@/components/tw-blocks/tanstack/useEscrowsBySignerQuery';
import { useWalletContext } from '@/components/tw-blocks/wallet-kit/WalletProvider';
import type { GetEscrowsFromIndexerResponse } from '@trustless-work/escrow/types';
import { ErrorBoundaryWithCache } from '@/components/performance/ErrorBoundaryWithCache';

/** Compact fallback shown when a single escrow card section throws. */
function SimpleErrorFallback({ label }: { label: string }) {
  return (
    <div className="flex items-center justify-center p-6 rounded-xl border border-red-500/20 bg-red-50 dark:bg-red-900/10 text-center">
      <p className="text-sm text-red-600 dark:text-red-400">
        Failed to load <span className="font-semibold">{label}</span>. Please refresh the page.
      </p>
    </div>
  );
}

export interface WalletEscrowDashboardProps {
  /**
   * Optional custom wallet address (defaults to connected wallet)
   */
  walletAddress?: string;

  /**
   * Whether to validate escrows on-chain
   * @default true
   */
  validateOnChain?: boolean;

  /**
   * Callback when an escrow is clicked
   */
  onEscrowClick?: (escrow: GetEscrowsFromIndexerResponse) => void;

  /**
   * Custom class name for the dashboard container
   */
  className?: string;
}

/**
 * Escrow Status Monitoring Dashboard
 *
 * Displays escrows grouped by user role:
 * - As Buyer (Approver): Escrows where user is the approver
 * - As Seller (Marker): Escrows where user is the marker
 * - Platform Managed (Releaser): Escrows where user is the releaser
 */
export function WalletEscrowDashboard({
  walletAddress,
  validateOnChain = true,
  onEscrowClick,
  className = '',
}: WalletEscrowDashboardProps) {
  // Get wallet address from connected wallet or prop.
  // The wallet context hook throws when rendered outside the provider, so
  // guard the call to keep the dashboard (and the console) clean when the
  // wallet is disconnected or the provider is missing.
  let connectedAddress: string | null = null;
  try {
    const context = useWalletContext?.() as { walletAddress?: string | null } | undefined;
    connectedAddress = context?.walletAddress ?? null;
  } catch {
    connectedAddress = null;
  }
  const { t } = useTranslation();
  const address = walletAddress || connectedAddress;

  // Fetch all escrows for the current signer
  const {
    data: myEscrows = [],
    isLoading,
    error,
    refetch,
  } = useEscrowsBySignerQuery({
    signer: address || '',
    enabled: !!address,
    validateOnChain,
    isActive: true, // Only fetch active escrows
  });

  // Filter escrows by role
  const escrowsByRole = useMemo(() => {
    if (!address || !myEscrows) {
      return {
        approver: [],
        marker: [],
        releaser: [],
      };
    }

    return {
      approver: myEscrows.filter(
        (e) => (e as any).roles?.approver?.toLowerCase() === address.toLowerCase()
      ),
      marker: myEscrows.filter(
        (e) => (e as any).roles?.serviceProvider?.toLowerCase() === address.toLowerCase()
      ),
      releaser: myEscrows.filter(
        (e) => (e as any).roles?.releaseSigner?.toLowerCase() === address.toLowerCase()
      ),
    };
  }, [myEscrows, address]);

  const isEmptyState = !isLoading && !error && myEscrows.length === 0;

  // Full-dashboard loading state: show skeleton stat cards and role card
  // placeholders instead of flashing empty "0 escrow" states.
  if (isLoading) {
    return (
      <div className={`space-y-6 ${className}`} aria-busy="true" role="status">
        <span className="sr-only">Loading your escrow dashboard…</span>
        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {[0, 1, 2, 3].map((index) => (
            <div
              key={index}
              className="h-24 rounded-lg border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 animate-pulse"
            />
          ))}
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="h-48 rounded-xl border border-gray-200 dark:border-gray-700 bg-gray-100 dark:bg-gray-800 animate-pulse"
            />
          ))}
        </div>
      </div>
    );
  }

  // Handle wallet not connected
  if (!address) {
    return (
      <div className={`min-h-[400px] flex items-center justify-center ${className}`}>
        <div className="text-center p-8 bg-white dark:bg-gray-800 rounded-lg shadow-md max-w-md">
          <div className="mb-4">
            <svg
              className="w-16 h-16 mx-auto text-gray-400"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M3 10h18M7 15h1m4 0h1m-7 4h12a3 3 0 003-3V8a3 3 0 00-3-3H6a3 3 0 00-3 3v8a3 3 0 003 3z"
              />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
            {t("escrow.walletNotConnectedTitle")}
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-4">
            {t("escrow.walletNotConnectedDescription")}
          </p>
          <button className="px-4 py-2 bg-primary dark:bg-primary/80 text-white rounded-md hover:bg-primary/90 dark:hover:bg-primary/70 transition-colors">
            {t("escrow.connectWallet")}
          </button>
        </div>
      </div>
    );
  }

  return (
    <div className={`space-y-6 ${className}`}>
      {/* Dashboard Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
            {t("escrow.dashboardTitle")}
          </h1>
          <p className="text-sm text-gray-600 dark:text-gray-400 mt-1">
            {t("escrow.dashboardSubtitle")}
          </p>
        </div>
        <button
          onClick={() => refetch()}
          disabled={isLoading}
          className="flex items-center gap-2 px-4 py-2 text-sm bg-white dark:bg-gray-800 border border-gray-300 dark:border-gray-600 rounded-md hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
        >
          <svg
            className={`w-4 h-4 ${isLoading ? 'animate-spin' : ''}`}
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M4 4v5h.582m15.356 2A8.001 8.001 0 004.582 9m0 0H9m11 11v-5h-.581m0 0a8.003 8.003 0 01-15.357-2m15.357 2H15"
            />
          </svg>
          {t("escrow.refresh")}
        </button>
      </div>

      {/* Summary Stats */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
        <StatCard
          title={t("escrow.totalEscrows")}
          value={myEscrows.length}
          icon="clipboard"
          color="blue"
        />
        <StatCard
          title={t("escrow.asApprover")}
          value={escrowsByRole.approver.length}
          icon="user"
          color="green"
        />
        <StatCard
          title={t("escrow.asMarker")}
          value={escrowsByRole.marker.length}
          icon="building"
          color="blue"
        />
        <StatCard
          title={t("escrow.asReleaser")}
          value={escrowsByRole.releaser.length}
          icon="shield"
          color="purple"
        />
      </div>

      {/* Empty state with guidance/CTA */}
      {isEmptyState && (
        <div className="p-8 bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 text-center">
          <div className="mb-4 text-gray-400 dark:text-gray-500" aria-hidden="true">
            <svg className="w-16 h-16 mx-auto" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={1.5}
                d="M20 13V6a2 2 0 00-2-2H6a2 2 0 00-2 2v7m16 0v5a2 2 0 01-2 2H6a2 2 0 01-2-2v-5m16 0h-2.586a1 1 0 00-.707.293l-2.414 2.414a1 1 0 01-.707.293h-3.172a1 1 0 01-.707-.293l-2.414-2.414A1 1 0 006.586 13H4"
              />
            </svg>
          </div>
          <h3 className="text-lg font-semibold text-gray-900 dark:text-white mb-2">
            No escrows yet
          </h3>
          <p className="text-sm text-gray-600 dark:text-gray-400 mb-6 max-w-md mx-auto">
            Escrows appear here as soon as you book an event as a buyer, sell a
            ticket, or manage a release. Browse available events to get started.
          </p>
          <div className="flex flex-col sm:flex-row items-center justify-center gap-3">
            <Link
              href="/dashboard/events"
              className="px-4 py-2 bg-primary dark:bg-primary/80 text-white rounded-md hover:bg-primary/90 dark:hover:bg-primary/70 transition-colors"
            >
              Browse events
            </Link>
            <Link
              href="/dashboard/listings"
              className="px-4 py-2 border border-gray-300 dark:border-gray-600 rounded-md text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              Create a listing
            </Link>
          </div>
        </div>
      )}

      {/* Main Grid - Escrow Cards by Role */}
      {!isEmptyState && (
      <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
        <ErrorBoundaryWithCache fallback={<SimpleErrorFallback label={t("escrow.approverEscrowsLabel")} />}>
          <EscrowCard
            title={t("escrow.asBuyerApprover")}
            escrows={escrowsByRole.approver}
            role="approver"
            signer={address}
            isLoading={isLoading}
            error={error}
            onEscrowClick={onEscrowClick}
          />
        </ErrorBoundaryWithCache>

        <ErrorBoundaryWithCache fallback={<SimpleErrorFallback label={t("escrow.markerEscrowsLabel")} />}>
          <EscrowCard
            title={t("escrow.asSellerMarker")}
            escrows={escrowsByRole.marker}
            role="marker"
            signer={address}
            isLoading={isLoading}
            error={error}
            onEscrowClick={onEscrowClick}
          />
        </ErrorBoundaryWithCache>

        <ErrorBoundaryWithCache fallback={<SimpleErrorFallback label={t("escrow.platformEscrowsLabel")} />}>
          <EscrowCard
            title={t("escrow.platformManaged")}
            escrows={escrowsByRole.releaser}
            role="releaser"
            signer={address}
            isLoading={isLoading}
            error={error}
            onEscrowClick={onEscrowClick}
          />
        </ErrorBoundaryWithCache>
      </div>
      )}

      {/* Error Display */}
      {error && (
        <div className="mt-6 p-4 bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 rounded-lg">
          <div className="flex items-start gap-3">
            <svg
              className="w-5 h-5 text-red-600 dark:text-red-400 flex-shrink-0 mt-0.5"
              fill="none"
              stroke="currentColor"
              viewBox="0 0 24 24"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8v4m0 4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <div className="flex-1">
              <h4 className="text-sm font-semibold text-red-800 dark:text-red-200 mb-1">
                {t("escrow.errorLoadingTitle")}
              </h4>
              <p className="text-sm text-red-700 dark:text-red-300">
                {error.message || t("escrow.unexpectedError")}
              </p>
              <button
                onClick={() => refetch()}
                className="mt-2 text-sm font-medium text-red-600 dark:text-red-400 hover:text-red-700 dark:hover:text-red-300"
              >
                {t("escrow.tryAgain")}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Footer Info */}
      <div className="mt-6 p-4 bg-gray-50 dark:bg-gray-800 rounded-lg border border-gray-200 dark:border-gray-700">
        <div className="flex items-center gap-2 text-sm text-gray-600 dark:text-gray-400">
          <svg
            className="w-4 h-4"
            fill="none"
            stroke="currentColor"
            viewBox="0 0 24 24"
          >
            <path
              strokeLinecap="round"
              strokeLinejoin="round"
              strokeWidth={2}
              d="M13 16h-1v-4h-1m1-4h.01M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
            />
          </svg>
          <span>
            {t("escrow.statusFooter", {
              address: `${address.substring(0, 8)}...${address.substring(address.length - 6)}`,
            })}
          </span>
        </div>
      </div>
    </div>
  );
}

/**
 * Summary stat card component
 */
function StatCard({
  title,
  value,
  icon,
  color,
}: {
  title: string;
  value: number;
  icon: 'clipboard' | 'user' | 'building' | 'shield';
  color: 'blue' | 'green' | 'purple';
}) {
  const colorClasses = {
    blue: 'bg-blue-50 dark:bg-blue-900/30 text-blue-600 dark:text-blue-400',
    green: 'bg-green-50 dark:bg-green-900/30 text-green-600 dark:text-green-400',
    purple:
      'bg-purple-50 dark:bg-purple-900/30 text-purple-600 dark:text-purple-400',
  };

  const iconMap = {
    clipboard: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2"
      />
    ),
    user: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z"
      />
    ),
    building: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M19 21V5a2 2 0 00-2-2H7a2 2 0 00-2 2v16m14 0h2m-2 0h-5m-9 0H3m2 0h5M9 7h1m-1 4h1m4-4h1m-1 4h1m-5 10v-5a1 1 0 011-1h2a1 1 0 011 1v5m-4 0h4"
      />
    ),
    shield: (
      <path
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth={2}
        d="M9 12l2 2 4-4m5.618-4.016A11.955 11.955 0 0112 2.944a11.955 11.955 0 01-8.618 3.04A12.02 12.02 0 003 9c0 5.591 3.824 10.29 9 11.622 5.176-1.332 9-6.03 9-11.622 0-1.042-.133-2.052-.382-3.016z"
      />
    ),
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-lg shadow-sm p-4 border border-gray-200 dark:border-gray-700">
      <div className="flex items-center justify-between">
        <div>
          <p className="text-sm font-medium text-gray-600 dark:text-gray-400">
            {title}
          </p>
          <p className="text-2xl font-bold mt-1 dark:text-white">{value}</p>
        </div>
        <div className={`p-3 rounded-lg ${colorClasses[color]}`}>
          <svg className="w-6 h-6" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            {iconMap[icon]}
          </svg>
        </div>
      </div>
    </div>
  );
}
