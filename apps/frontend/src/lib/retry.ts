/**
 * Retry utility for transient Stellar/network failures.
 *
 * Transient errors (worth retrying): network timeouts, sequence number races,
 * 503 / 504 / 429 HTTP responses, EAGAIN.
 *
 * Definitive errors (never retry): insufficient balance/funds, rejected
 * signature, invalid signature, 400 / 401 / 403 HTTP responses.
 *
 * 429 responses honour the server's `Retry-After` header (delta-seconds or
 * HTTP-date): the retry delay is at least that long, and windows beyond
 * `maxRetryAfterMs` abort retrying so the UI can tell the user to wait.
 */

/** Shape that HTTP-error objects may carry (e.g. Axios, Fetch wrappers). */
interface HttpErrorLike {
  response?: {
    status?: number;
    headers?: Record<string, unknown> | HeadersLike;
  };
  status?: number;
  message?: string;
}

interface HeadersLike {
  get?: (name: string) => string | null;
  [key: string]: unknown;
}

/** Reads a header value from either an axios header object or fetch Headers. */
function readHeader(headers: HeadersLike | undefined, name: string): string | undefined {
  if (!headers) return undefined;

  // fetch Headers — case-insensitive get().
  const viaGet = headers.get?.(name);
  if (typeof viaGet === "string") return viaGet;

  // Plain objects (axios lower-cases header names).
  const record = headers as Record<string, unknown>;
  const value = record[name] ?? record[name.toLowerCase()];
  if (typeof value === "string") return value;
  if (value != null && typeof value.toString === "function") return String(value);
  return undefined;
}

/**
 * Extracts the server-requested delay from a `Retry-After` header on the error.
 *
 * Supports both RFC 9110 formats:
 *   - delta-seconds: `"120"` → 120 000 ms;
 *   - HTTP-date: `"Wed, 21 Oct 2026 07:28:00 GMT"` → `date - now`.
 *
 * @param error - The caught error (type unknown).
 * @param now    - Timestamp used to resolve HTTP-date values (injectable for tests).
 * @returns Delay in ms, or `undefined` when absent/unparsable/in the past.
 */
export function getRetryAfterMs(
  error: unknown,
  now: number = Date.now(),
): number | undefined {
  const err = error as HttpErrorLike | null;
  if (err == null) return undefined;

  const headers = err.response?.headers as HeadersLike | undefined;
  const raw = readHeader(headers, "Retry-After") ?? readHeader(headers, "retry-after");
  if (!raw) return undefined;

  const trimmed = raw.trim();

  // Delta-seconds.
  if (/^\d+$/.test(trimmed)) {
    const seconds = Number(trimmed);
    return seconds > 0 ? seconds * 1000 : 0;
  }

  // HTTP-date.
  const asDate = new Date(trimmed);
  if (!Number.isNaN(asDate.getTime())) {
    const delta = asDate.getTime() - now;
    return delta > 0 ? delta : 0;
  }

  return undefined;
}

/**
 * Seconds a user should be told to wait before retrying, or `undefined` when
 * the error carries no usable `Retry-After` value. UIs use this to render a
 * friendly wait message instead of a raw error string.
 */
export function getRetryAfterSeconds(error: unknown): number | undefined {
  const ms = getRetryAfterMs(error);
  if (ms === undefined) return undefined;
  return Math.max(1, Math.ceil(ms / 1000));
}

/**
 * Determines whether an error is transient and therefore worth retrying.
 *
 * @param error - The caught error (type unknown).
 * @returns `true` if the error is transient; `false` if it is definitive.
 */
export function isTransientError(error: unknown): boolean {
  if (error == null) return false;

  const err = error as HttpErrorLike;

  // ── HTTP status codes ───────────────────────────────────────────────────────
  const status = err.response?.status ?? err.status;
  if (typeof status === "number") {
    // Definitive client-error codes — do not retry.
    if (status === 400 || status === 401 || status === 403) return false;
    // Transient server-error / rate-limit codes.
    if (status === 429 || status === 503 || status === 504) return true;
  }

  // ── Message heuristics ──────────────────────────────────────────────────────
  const message =
    typeof err.message === "string" ? err.message.toLowerCase() : "";

  // Definitive: insufficient funds / balance, rejected transaction, bad signature.
  const definitivePatterns = [
    "insufficient",
    "balance",
    "rejected",
    "invalid signature",
    "bad auth",
    "unauthorized",
  ];
  if (definitivePatterns.some((p) => message.includes(p))) return false;

  // Transient: timeouts, network connectivity, Stellar sequence races, EAGAIN.
  const transientPatterns = [
    "timeout",
    "timed out",
    "network error",
    "network request failed",
    "econnreset",
    "econnrefused",
    "fetch failed",
    "503",
    "504",
    "429",
    "sequence",
    "eagain",
    "try again",
    "rate limit",
    "service unavailable",
  ];
  if (transientPatterns.some((p) => message.includes(p))) return true;

  // Unknown errors: treat as transient so we at least attempt a retry once.
  return true;
}

/** Delay helper — resolves after `ms` milliseconds. */
function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Retries an async function with exponential back-off.
 *
 * Strategy:
 * - Up to `maxAttempts` total attempts (attempt 0 = first try, no wait).
 * - Delay before each retry = `baseDelayMs * 2^(retryIndex)`:
 *   retry 1 → 1 000 ms, retry 2 → 2 000 ms (with default values).
 * - If the error is *not* transient, it is re-thrown immediately without
 *   consuming additional attempts.
 *
 * @param fn           - Async function to execute.
 * @param options.maxAttempts    - Total attempts including the first (default 3).
 * @param options.baseDelayMs    - Base back-off delay in ms (default 1 000).
 * @param options.maxRetryAfterMs - Upper bound on a honoured `Retry-After`
 *                                 delay; longer server windows abort retries
 *                                 instead of freezing the UI (default 60 000).
 * @param options.onRetry        - Called before each retry with
 *                                 (attemptNumber, error, delayMs). Existing
 *                                 two-argument callbacks keep working.
 */
export async function retryWithBackoff<T>(
  fn: () => Promise<T>,
  options?: {
    maxAttempts?: number;
    baseDelayMs?: number;
    maxRetryAfterMs?: number;
    onRetry?: (attempt: number, error: unknown, delayMs?: number) => void;
  }
): Promise<T> {
  const maxAttempts = options?.maxAttempts ?? 3;
  const baseDelayMs = options?.baseDelayMs ?? 1000;
  const maxRetryAfterMs = options?.maxRetryAfterMs ?? 60_000;
  const onRetry = options?.onRetry;

  let lastError: unknown;

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      return await fn();
    } catch (error) {
      lastError = error;

      // Never retry on definitive failures.
      if (!isTransientError(error)) {
        throw error;
      }

      const isLastAttempt = attempt === maxAttempts - 1;
      if (isLastAttempt) {
        // Exhausted all retries — surface the error.
        break;
      }

      // Calculate exponential back-off delay: baseDelayMs * 2^attempt
      // attempt=0 → 1 000 ms, attempt=1 → 2 000 ms, attempt=2 → 4 000 ms …
      let delayMs = baseDelayMs * Math.pow(2, attempt);

      // A 429 with `Retry-After` must never be retried sooner than the
      // server asked — otherwise the client just burns another request while
      // still rate-limited. Take the larger of the two delays.
      const retryAfterMs = getRetryAfterMs(error);
      if (retryAfterMs !== undefined) {
        // Windows longer than maxRetryAfterMs are treated as "give up": the
        // caller surfaces the wait to the user instead of freezing the UI.
        if (retryAfterMs > maxRetryAfterMs) {
          throw error;
        }
        delayMs = Math.max(retryAfterMs, delayMs);
      }

      // Notify caller about the upcoming retry (1-based retry count) and the
      // delay that will actually elapse, so the UI can show a wait message.
      onRetry?.(attempt + 1, error, delayMs);

      await sleep(delayMs);
    }
  }

  throw lastError;
}
