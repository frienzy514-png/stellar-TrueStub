import { EscrowTicket } from "@/components/landing/EscrowTicket";
import { cn } from "@/lib/utils";

/**
 * Right-hand brand panel shared by the auth screens (login, register,
 * password reset, email verification). Hidden below md.
 */
export default function Illustration({ className }: { className?: string }) {
  return (
    <aside
      aria-label="How TrueStub protects a purchase"
      className={cn(
        "relative hidden flex-col justify-between overflow-hidden bg-ink-950 px-12 py-14 text-ink-50 dark:border-l dark:border-border md:flex md:w-1/2 lg:px-16",
        className,
      )}
    >
      <p className="font-display max-w-md text-5xl text-white lg:text-6xl">
        Your money waits until the ticket is yours.
      </p>
      <div className="flex justify-center py-10">
        <EscrowTicket className="-rotate-2" />
      </div>
      <p className="max-w-sm text-base leading-relaxed text-ink-300">
        Every purchase is held in a Stellar escrow and released to the seller only after you
        confirm the ticket arrived.
      </p>
    </aside>
  );
}
