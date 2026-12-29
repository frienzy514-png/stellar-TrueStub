import { useId } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";

/** The TrueStub ticket mark. Mirrors public/img/logo.svg but follows the theme. */
export function BrandMark({ className }: { className?: string }) {
  const maskId = useId();
  return (
    <svg viewBox="0 0 128 128" aria-hidden="true" className={cn("h-8 w-8 shrink-0", className)}>
      <defs>
        <mask id={maskId}>
          <rect width="128" height="128" fill="#fff" />
          <circle cx="86" cy="26" r="9" fill="#000" />
          <circle cx="86" cy="102" r="9" fill="#000" />
        </mask>
      </defs>
      <rect x="10" y="26" width="108" height="76" rx="12" fill="hsl(var(--primary))" mask={`url(#${maskId})`} />
      <path
        d="M86 40 V88"
        stroke="hsl(var(--primary-foreground))"
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeDasharray="0.1 8"
      />
      <path
        d="M32 64 L45 77 L68 51"
        fill="none"
        stroke="hsl(var(--primary-foreground))"
        strokeWidth="10"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect x="96" y="52" width="10" height="24" rx="3" fill="hsl(var(--primary-foreground))" opacity="0.9" />
    </svg>
  );
}

/** Mark + wordmark, linking home. */
export function BrandLogo({ className, href = "/" }: { className?: string; href?: string }) {
  return (
    <Link
      href={href}
      aria-label="TrueStub home"
      className={cn("inline-flex items-center gap-2 rounded-md text-foreground", className)}
    >
      <BrandMark />
      <span className="font-display text-2xl leading-none" aria-hidden="true">TrueStub</span>
    </Link>
  );
}
