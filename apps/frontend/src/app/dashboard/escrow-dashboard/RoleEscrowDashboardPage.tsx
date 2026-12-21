"use client";

import { useCallback } from "react";
import { useSubscription } from "@apollo/client/react";
import { RoleEscrowDashboard } from "@/components/dashboard/RoleEscrowDashboard";
import type {
  EscrowData,
  NotificationData,
} from "@/components/dashboard/RoleEscrowDashboard";
import { useEscrowsByRoleQuery } from "@/components/tw-blocks/tanstack/useEscrowsByRoleQuery";
import { useWallet } from "@/components/auth/wallet/hooks/wallet.hook";
import { getUserRole } from "@/utils/role-utils";
import { USER_NOTIFICATIONS_SUBSCRIPTION } from "@/graphql/subscriptions/notification-subscriptions";
import type { UserNotificationsSubscription } from "@/graphql/types";
import { useQueryClient } from "@tanstack/react-query";

/**
 * Map a Trustless Work indexer escrow record to the EscrowData shape consumed
 * by RoleEscrowDashboard.  Uses safe defaults so the dashboard never crashes
 * when the backend evolves its schema.
 */
function toEscrowData(raw: any): EscrowData {
  return {
    id: raw.contractId ?? raw.id ?? "",
    contractId: raw.contractId ?? raw.id ?? "",
    status: raw.status ?? "pending",
    amount: Number(raw.balance ?? raw.amount ?? 0),
    asset: {
      code: raw.tokenSymbol ?? "XLM",
      issuer: raw.tokenAddress ?? undefined,
    },
    metadata: raw.metadata ?? {
      purchaseId: raw.engagementId ?? "",
      eventName: raw.title ?? "",
      transferDate: raw.createdAt ?? new Date().toISOString(),
      eventDate: raw.updatedAt ?? new Date().toISOString(),
    },
    nextMilestone: Array.isArray(raw.milestones)
      ? raw.milestones.find(
          (m: any) => !m.flags?.released && !m.approved,
        )?.id
      : undefined,
    milestones: Array.isArray(raw.milestones)
      ? raw.milestones.map((m: any, i: number) => ({
          id: m.id ?? String(i),
          name: m.description ?? m.name ?? `Milestone ${i + 1}`,
          status: m.flags?.released
            ? ("completed" as const)
            : m.flags?.disputed
              ? ("rejected" as const)
              : m.approved
                ? ("in_progress" as const)
                : ("pending" as const),
          dueDate: m.dueDate ?? undefined,
          completedAt: m.completedAt ?? undefined,
        }))
      : [],
    marker: raw.approver ?? raw.marker ?? "",
    createdAt: raw.createdAt ?? new Date().toISOString(),
    updatedAt: raw.updatedAt ?? new Date().toISOString(),
  };
}

/**
 * Map a Hasura notification row to the NotificationData shape.
 */
function toNotificationData(raw: any): NotificationData {
  const typeMap: Record<string, NotificationData["type"]> = {
    payment: "payment",
    milestone: "milestone",
    alert: "alert",
  };
  return {
    id: raw.id,
    type: typeMap[raw.type] ?? "milestone",
    message: raw.message ?? raw.title ?? "",
    timestamp: raw.created_at ?? new Date().toISOString(),
    read: raw.read ?? false,
  };
}

export function RoleEscrowDashboardPage() {
  const { address } = useWallet();
  const queryClient = useQueryClient();

  // Derive the role from the wallet address stored in localStorage (existing
  // helper) so we don't change the role-resolution strategy.
  const userRole: "guest" | "event" | "admin" =
    (typeof window !== "undefined" ? getUserRole() : null) ?? "guest";

  // Map dashboard role to the Trustless Work indexer "role" parameter.
  // guests → approver (buyer), event organisers → serviceProvider (seller),
  // admins see all escrows they participate in as disputeResolver.
  const twRole =
    userRole === "admin"
      ? "disputeResolver"
      : userRole === "event"
        ? "serviceProvider"
        : "approver";

  const {
    data: rawEscrows = [],
    isLoading: escrowsLoading,
    isError: escrowsError,
    refetch,
  } = useEscrowsByRoleQuery({
    role: twRole as any,
    roleAddress: address ?? "",
    enabled: !!address,
    validateOnChain: false,
  });

  const escrows: EscrowData[] = rawEscrows.map(toEscrowData);

  // Real-time notifications from Hasura via GraphQL subscription.
  // The subscription is skipped when there is no authenticated user address
  // so we never send unauthenticated requests.
  const { data: notifData } = useSubscription<UserNotificationsSubscription>(
    USER_NOTIFICATIONS_SUBSCRIPTION,
    {
      variables: { userId: address ?? "" },
      skip: !address,
    },
  );

  const notifications: NotificationData[] = (
    notifData?.notifications ?? []
  ).map(toNotificationData);

  const handleRefresh = useCallback(() => {
    // Invalidate the TanStack Query cache so the next render re-fetches.
    queryClient.invalidateQueries({ queryKey: ["escrows"] });
    refetch();
  }, [queryClient, refetch]);

  const error = escrowsError
    ? "Failed to load escrow dashboard data."
    : null;

  return (
    <RoleEscrowDashboard
      userRole={userRole}
      escrows={escrows}
      notifications={notifications}
      isLoading={escrowsLoading}
      error={error}
      onRefresh={handleRefresh}
    />
  );
}
