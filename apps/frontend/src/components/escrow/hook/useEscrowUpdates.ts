"use client";
import { useCallback, useState, useEffect } from "react";
import {
  checkPendingNotifications,
  checkMilestoneUpdates,
  checkDisputeNotifications,
} from "@/core/config/axios/notifications";

type EscrowStatus =
  | "pending"
  | "pending_action"
  | "milestone_approved"
  | "disputed";

export const useEscrowUpdates = (escrowId: string) => {
  const [status, setStatus] = useState<EscrowStatus>("pending");
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryToken, setRetryToken] = useState(0);

  const retry = useCallback(() => setRetryToken((token) => token + 1), []);

  useEffect(() => {
    let active = true;
    if (!escrowId) return;

    setIsLoading(true);
    setError(null);

    const fetchUpdates = async () => {
      try {
        const pending = await checkPendingNotifications(escrowId);
        const milestones = await checkMilestoneUpdates(escrowId);
        const disputes = await checkDisputeNotifications(escrowId);

        if (!active) return;

        setStatus("pending");

        if (pending?.length > 0) {
          setStatus("pending_action");
        }

        if (milestones?.some((m: any) => m.status === "approved")) {
          setStatus("milestone_approved");
        }

        if (disputes?.length > 0) {
          setStatus("disputed");
        }

        setError(null);
      } catch (fetchError) {
        console.error("Failed to fetch escrow updates:", fetchError);
        if (!active) return;
        setError("Failed to fetch escrow updates");
      } finally {
        if (active) {
          setIsLoading(false);
        }
      }
    };

    fetchUpdates();

    const interval = setInterval(fetchUpdates, 15000);

    return () => {
      clearInterval(interval);
      active = false;
    };
  }, [escrowId, retryToken]);

  return { status, isLoading, error, retry };
};
