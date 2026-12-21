"use client";

import * as React from "react";
import { DateRange } from "react-day-picker";
import { Button } from "@/components/ui/button";
import { Loader2, Wallet, Shield } from "lucide-react";
import { useWallet } from "@/components/auth/wallet/hooks/wallet.hook";
import { useGlobalAuthenticationStore } from "@/core/store/data";
import {
  initializedReservationEscrow,
  fundReservationEscrow,
} from "@/services/escrow.service";
import {
  getPurchaseBlockReason,
  type ListingAvailabilityInput,
} from "./purchase-guard";

interface PurchaseButtonProps {
  dateRange?: DateRange;
  isAvailable: boolean;
  totalPrice: number;
  /** Listing status from the API (e.g. "active", "sold", "expired"). */
  listingStatus?: string | null;
  /** Event date used to detect listings whose event already happened. */
  eventDate?: ListingAvailabilityInput["eventDate"];
  /** Optional listing expiry timestamp. */
  expiresAt?: ListingAvailabilityInput["expiresAt"];
  onBookingStart?: () => void;
  onBookingComplete?: (purchaseId: string) => void;
  onBookingError?: (error: string) => void;
  className?: string;
  disabled?: boolean;
  maxRetries?: number;
}

const PurchaseButton: React.FC<PurchaseButtonProps> = ({
  dateRange,
  isAvailable,
  totalPrice,
  listingStatus,
  eventDate,
  expiresAt,
  onBookingStart,
  onBookingComplete,
  onBookingError,
  className,
  disabled = false,
  maxRetries = 3,
}) => {
  const [isBooking, setIsBooking] = React.useState(false);
  const [retryCount, setRetryCount] = React.useState(0);
  const { handleConnect } = useWallet();
  const { address } = useGlobalAuthenticationStore();

  const isConnected = React.useMemo(() => {
    return Boolean(address && address.trim().length > 0);
  }, [address]);

  // Client-side guard aligned with backend listing validation: expired or
  // otherwise unavailable listings must never start checkout.
  const blockReason = React.useMemo(
    () =>
      getPurchaseBlockReason({
        status: listingStatus,
        eventDate,
        expiresAt,
        isAvailable,
      }),
    [listingStatus, eventDate, expiresAt, isAvailable]
  );

  const canBook = React.useMemo(() => {
    return (
      dateRange?.from &&
      dateRange?.to &&
      isAvailable &&
      totalPrice > 0 &&
      !disabled &&
      !blockReason
    );
  }, [dateRange, isAvailable, totalPrice, disabled, blockReason]);

  React.useEffect(() => {
    return () => {
      setIsBooking(false);
      setRetryCount(0);
    };
  }, []);

  const handleBooking = async () => {
    if (!canBook) return;
    if (blockReason) {
      onBookingError?.(blockReason);
      return;
    }

    try {
      setIsBooking(true);
      onBookingStart?.();

      if (!isConnected) {
        await handleConnect();
        setIsBooking(false);
        return;
      }

      if (!dateRange?.from || !dateRange?.to) {
        throw new Error("Please select check-in and check-out dates");
      }

      if (totalPrice <= 0) {
        throw new Error("Invalid price amount");
      }

      const now = new Date();
      now.setHours(0, 0, 0, 0);

      if (dateRange.from < now) {
        throw new Error("Check-in date cannot be in the past");
      }

      if (dateRange.to <= dateRange.from) {
        throw new Error("Check-out date must be after check-in date");
      }

      const nights = Math.ceil(
        (dateRange.to.getTime() - dateRange.from.getTime()) /
          (1000 * 60 * 60 * 24)
      );
      const basePrice = Math.round((totalPrice / (1 + 0.1 + 0.05)) * 100) / 100;
      const tax = Math.round((basePrice * 0.1) * 100) / 100;
      const platformFee = Math.round((basePrice * 0.05) * 100) / 100;

      if (basePrice <= 0 || tax < 0 || platformFee < 0) {
        throw new Error("Invalid price calculation");
      }

      const escrowResult = await initializedReservationEscrow({
        eventName: "Shikara Event",
        description: `Room reservation for ${nights} nights from ${dateRange.from.toLocaleDateString()} to ${dateRange.to.toLocaleDateString()}`,
        price: basePrice,
        tax: tax,
      });

      if (!escrowResult?.data?.contractId) {
        throw new Error("Failed to create escrow contract");
      }
      await fundReservationEscrow({
        contractId: escrowResult.data.contractId,
        amount: totalPrice,
      });

      const purchaseId = escrowResult.data.contractId;
      setRetryCount(0);
      onBookingComplete?.(purchaseId);
    } catch (error) {
      console.error("Booking error:", error);
      const errorMessage =
        error instanceof Error
          ? error.message
          : "An unexpected error occurred during booking";

      const shouldRetry =
        retryCount < maxRetries &&
        (errorMessage.toLowerCase().includes("network") ||
          errorMessage.toLowerCase().includes("timeout") ||
          errorMessage.toLowerCase().includes("connection"));

      if (shouldRetry) {
        setRetryCount((prev) => prev + 1);
        setTimeout(
          () => {
            handleBooking();
          },
          1000 * (retryCount + 1)
        );
        return;
      }

      setRetryCount(0);
      onBookingError?.(errorMessage);
    } finally {
      setIsBooking(false);
    }
  };

  const getButtonText = () => {
    if (isBooking) {
      return retryCount > 0
        ? `Retrying... (${retryCount}/${maxRetries})`
        : "Processing...";
    }
    if (blockReason) return "Unavailable";
    if (!isConnected) return "Connect Wallet to Book";
    if (!dateRange?.from || !dateRange?.to) return "Select Dates";
    if (!isAvailable) return "Not Available";
    return `Book Now - $${totalPrice.toFixed(2)}`;
  };

  const getButtonIcon = () => {
    if (isBooking) return <Loader2 className="h-4 w-4 animate-spin" />;
    if (!isConnected) return <Wallet className="h-4 w-4" />;
    return <Shield className="h-4 w-4" />;
  };

  return (
    <div className="space-y-2">
      <Button
        onClick={handleBooking}
        disabled={!canBook || isBooking}
        size="lg"
        className={`w-full cursor-pointer rounded-3xl h-12 ${className}`}
        aria-label={getButtonText()}
        aria-disabled={!canBook || isBooking}
      >
        {getButtonIcon()}
        {getButtonText()}
      </Button>
      {blockReason && (
        <p
          role="note"
          aria-live="polite"
          className="text-sm text-center text-muted-foreground"
        >
          {blockReason}
        </p>
      )}
    </div>
  );
};

export { PurchaseButton };
export type { PurchaseButtonProps };
