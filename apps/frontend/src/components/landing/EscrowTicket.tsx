"use client";

import { useEffect, useState } from "react";
import { Check, Clock } from "lucide-react";
import { cn } from "@/lib/utils";

const SEAT_DETAILS: Array<{ label: string; value: string }> = [
  { label: "Section", value: "B" },
  { label: "Row", value: "12" },
  { label: "Seat", value: "7" },
];

/**
 * The landing page's one moving part: an example ticket whose stub tears
 * along the perforation as the escrow moves from held to released.
 * Under prefers-reduced-motion it stays still on the held state.
 */
export function EscrowTicket({ className }: { className?: string }) {
  const [released, setReleased] = useState(false);

  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (reduce) return;
    const timer = window.setTimeout(() => setReleased(true), 1600);
    return () => window.clearTimeout(timer);
  }, []);

  return (
    <figure className={cn("w-full max-w-[22rem]", className)}>
      <div className="ticket-shape rounded-xl bg-card text-card-foreground [--notch-y:68%]">
        <div className="px-7 pb-7 pt-6">
          <p className="text-sm text-muted-foreground">Example ticket</p>
          <p className="font-display mt-3 text-[2.75rem] text-foreground">Night Market Tour</p>
          <p className="mt-2 text-base text-muted-foreground">Harbour Hall, Friday 14 March</p>

          <dl className="mt-6 grid grid-cols-3 gap-4 border-t border-border pt-4">
            {SEAT_DETAILS.map((item) => (
              <div key={item.label}>
                <dt className="text-sm text-muted-foreground">{item.label}</dt>
                <dd className="font-display mt-1 text-3xl tabular-nums">{item.value}</dd>
              </div>
            ))}
          </dl>

          <div className="mt-5 flex items-baseline justify-between">
            <span className="text-sm text-muted-foreground">Price</span>
            <span className="text-xl font-semibold tabular-nums">85.00 USDC</span>
          </div>
        </div>

        <div className="perforation mx-6 text-muted-foreground" aria-hidden="true" />

        <div
          className={cn(
            "origin-top-left px-7 pb-6 pt-5 transition-colors duration-500",
            released && "animate-stub-tear",
          )}
        >
          <p className="text-sm text-muted-foreground">Payment</p>
          <p
            aria-live="polite"
            className={cn(
              "mt-2 inline-flex items-center gap-2 rounded-md px-2.5 py-1 text-base font-semibold",
              released ? "bg-released/10 text-released" : "bg-held/10 text-held",
            )}
          >
            {released ? (
              <Check className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Clock className="h-4 w-4" aria-hidden="true" />
            )}
            {released ? "Released to the seller" : "Held in escrow"}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
            {released
              ? "The buyer confirmed the ticket arrived, so the escrow paid out."
              : "The seller gets paid when the buyer confirms the ticket arrived."}
          </p>
        </div>
      </div>
      <figcaption className="sr-only">
        An example ticket showing a payment held in escrow until the buyer confirms delivery.
      </figcaption>
    </figure>
  );
}
