"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { Check, Copy } from "lucide-react";
import { cn } from "@/lib/utils";

type CopyStatus = "idle" | "copied" | "failed";

/**
 * Copy text to the clipboard.
 *
 * Uses the async Clipboard API when available and falls back to a temporary
 * textarea + `document.execCommand("copy")` for browsers/contexts where the
 * Clipboard API is missing or blocked (e.g. non-HTTPS pages).
 */
export async function writeToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== "undefined" && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Permission denied or unavailable — try the legacy fallback below.
    }
  }

  if (typeof document === "undefined") return false;

  const textarea = document.createElement("textarea");
  textarea.value = text;
  textarea.setAttribute("readonly", "");
  textarea.style.position = "fixed";
  textarea.style.top = "0";
  textarea.style.left = "-9999px";
  textarea.style.opacity = "0";
  document.body.appendChild(textarea);

  try {
    textarea.focus();
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

interface CopyButtonProps {
  /** Full value to copy (e.g. an escrow or contract ID). */
  value: string;
  /** Accessible name for the button, e.g. "Copy contract ID". */
  label: string;
  className?: string;
  /** Show the label text next to the icon. */
  showLabel?: boolean;
}

export function CopyButton({
  value,
  label,
  className,
  showLabel = false,
}: CopyButtonProps) {
  const [status, setStatus] = useState<CopyStatus>("idle");
  const timeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timeoutRef.current) clearTimeout(timeoutRef.current);
    },
    [],
  );

  const handleCopy = useCallback(async () => {
    if (!value) return;

    const copied = await writeToClipboard(value);
    setStatus(copied ? "copied" : "failed");

    if (timeoutRef.current) clearTimeout(timeoutRef.current);
    timeoutRef.current = setTimeout(() => setStatus("idle"), 2000);
  }, [value]);

  return (
    <span className="inline-flex items-center gap-1.5">
      <button
        type="button"
        onClick={handleCopy}
        disabled={!value}
        aria-label={label}
        title={label}
        className={cn(
          "inline-flex items-center gap-1 rounded-md p-1 text-muted-foreground transition-colors hover:bg-muted hover:text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50",
          className,
        )}
      >
        {status === "copied" ? (
          <Check className="h-4 w-4 text-emerald-500" aria-hidden="true" />
        ) : (
          <Copy className="h-4 w-4" aria-hidden="true" />
        )}
        {showLabel && <span className="text-xs font-medium">{label}</span>}
      </button>
      <span
        role="status"
        aria-live="polite"
        className={cn(
          "text-xs font-medium",
          status === "copied" && "text-emerald-600",
          status === "failed" && "text-destructive",
        )}
      >
        {status === "copied" ? "Copied" : status === "failed" ? "Copy failed" : ""}
      </span>
    </span>
  );
}

export default CopyButton;
