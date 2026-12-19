/**
 * Backend-only Trustless Work client (#252).
 *
 * Trustless Work's escrow endpoints never touch the chain themselves — they
 * return an unsigned Soroban transaction (XDR) that the role named in the
 * payload must sign. The backend holds the platform's dispute-resolver key, so
 * it can build → sign → submit a dispute resolution end to end:
 *
 *   1. POST /escrow/{type}/resolve-dispute        → { unsignedTransaction }
 *   2. sign the XDR with TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET
 *   3. POST /helper/send-transaction { signedXdr } → submitted to Stellar
 *
 * Endpoint paths and payload shapes mirror @trustless-work/escrow v2.0.8,
 * which the frontend uses for the same calls.
 */
import { Keypair, Networks, TransactionBuilder } from "@stellar/stellar-sdk";
import { env } from "../config/env";
import { getCorrelationId as getRequestId } from "../middleware/requestLogger";

export type EscrowType = "single-release" | "multi-release";

export interface Distribution {
  /** Stellar address receiving funds. */
  address: string;
  /** Amount in the escrow's token units (not stroops). */
  amount: number;
}

export interface ResolveDisputeInput {
  contractId: string;
  escrowType: EscrowType;
  distributions: Distribution[];
  /**
   * The escrow's funding asset (e.g. USDC, XLM, EURC). Trustless Work refunds
   * in the escrow's original token, so the caller must pass the escrow's actual
   * asset rather than relying on a single default left over from before
   * multi-asset support existed (#322).
   */
  asset: string;
  /** Required for multi-release escrows. */
  milestoneIndex?: string;
  /**
   * Correlation ID for the originating refund request (#425). Threaded through
   * every outbound Trustless Work call (as `x-request-id`) and included in
   * error context so a support investigation can trace one refund across
   * refunds.ts → Trustless Work → Hasura → changelog. Falls back to the
   * ambient request ID when omitted.
   */
  requestId?: string;
}

export interface SubmittedTransaction {
  txHash: string;
  status: string;
  message: string;
}

/**
 * Live escrow state as reported by Trustless Work. Only the fields the
 * reconciliation job (#325) needs to compare against Hasura are typed here.
 */
export interface EscrowLiveState {
  contractId: string;
  /** Trustless Work's authoritative status for the escrow. */
  status: string;
}

export interface TrustlessWorkClient {
  /** Resolves a dispute on-chain, moving escrowed funds per `distributions`. */
  resolveDispute(input: ResolveDisputeInput): Promise<SubmittedTransaction>;
  /**
   * Reads an escrow's live state from Trustless Work. Used by the
   * reconciliation job (#325) to detect drift between Hasura's
   * `escrow_transactions.status` and Trustless Work's authoritative state.
   *
   * `requestId` is the correlation ID for the originating request (#425); when
   * omitted the ambient request ID is used.
   */
  getEscrow(contractId: string, requestId?: string): Promise<EscrowLiveState>;
}

export class TrustlessWorkError extends Error {
  constructor(
    message: string,
    public readonly statusCode?: number,
    public readonly requestId?: string,
  ) {
    super(requestId ? `${message} [requestId=${requestId}]` : message);
    this.name = "TrustlessWorkError";
  }
}

/**
 * Thrown when a refund's `amount` does not match the escrow's actual disputed
 * balance. Callers should surface this as a 400 (client error) rather than a
 * 502, since the request is invalid before it ever reaches Trustless Work.
 */
export class RefundAmountMismatchError extends Error {
  constructor(
    public readonly requestedAmount: number,
    public readonly disputedBalance: number,
  ) {
    super(
      `Refund amount ${requestedAmount} does not match the escrow's disputed balance ${disputedBalance}`,
    );
    this.name = "RefundAmountMismatchError";
  }
}

export class TrustlessWorkNotConfiguredError extends Error {
  constructor() {
    super(
      "TRUSTLESS_WORK_API_KEY and TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET must be configured to execute refunds",
    );
    this.name = "TrustlessWorkNotConfiguredError";
  }
}

/**
 * Thrown when an outbound Trustless Work request exceeds the configured
 * timeout (#777). Callers should map this to a safe 504 (Gateway Timeout)
 * response rather than leaking transport details.
 */
export class TrustlessWorkTimeoutError extends TrustlessWorkError {
  constructor(
    public readonly path: string,
    public readonly timeoutMs: number,
    requestId?: string,
  ) {
    super(
      `Trustless Work ${path} timed out after ${timeoutMs}ms`,
      504,
      requestId,
    );
    this.name = "TrustlessWorkTimeoutError";
  }
}

/**
 * Default timeout (ms) for outbound Trustless Work requests when
 * TRUSTLESS_WORK_TIMEOUT_MS is not configured.
 */
export const DEFAULT_TRUSTLESS_WORK_TIMEOUT_MS = 15_000;

/**
 * Resolves the timeout (ms) applied to each outbound Trustless Work request.
 * Falls back to DEFAULT_TRUSTLESS_WORK_TIMEOUT_MS when unset or invalid.
 */
export function resolveTrustlessWorkTimeoutMs(): number {
  const raw = (env as { TRUSTLESS_WORK_TIMEOUT_MS?: number | string }).TRUSTLESS_WORK_TIMEOUT_MS;
  const parsed = typeof raw === "number" ? raw : Number(raw);
  if (Number.isFinite(parsed) && parsed > 0) {
    return parsed;
  }
  return DEFAULT_TRUSTLESS_WORK_TIMEOUT_MS;
}

/**
 * Raised when a refund has exhausted its bounded retry budget (#329). Callers
 * should surface this as a terminal "needs manual intervention" state instead
 * of attempting the on-chain call again.
 */
export class TrustlessWorkRetryExhaustedError extends Error {
  constructor(
    public readonly attempts: number,
    public readonly maxAttempts: number,
    public readonly lastError?: string,
  ) {
    super(
      `Refund retry budget exhausted after ${attempts}/${maxAttempts} attempts; manual intervention required` +
        (lastError ? `: ${lastError}` : ""),
    );
    this.name = "TrustlessWorkRetryExhaustedError";
  }
}

/**
 * Thrown when the Trustless Work circuit breaker is open and a request is
 * rejected without calling the API (#793). Callers should surface this as a
 * 503 (service unavailable) and may retry after `retryAfterMs`.
 */
export class TrustlessWorkCircuitOpenError extends Error {
  constructor(
    public readonly retryAfterMs: number,
    public readonly openedAt: number,
    public readonly requestId?: string,
  ) {
    super(
      `Trustless Work API circuit breaker is open; retry after ${Math.ceil(retryAfterMs / 1000)}s` +
        (requestId ? ` [requestId=${requestId}]` : ""),
    );
    this.name = "TrustlessWorkCircuitOpenError";
  }
}

export type CircuitBreakerState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  /** Number of consecutive failures required to open the breaker. */
  failureThreshold?: number;
  /** Cooldown period (ms) the breaker stays open before allowing a trial. */
  cooldownMs?: number;
  /** Optional name used in logs/metrics. */
  name?: string;
  /** Injectable clock for tests. */
  now?: () => number;
  /** Injectable logger for tests. */
  logger?: (event: Record<string, unknown>) => void;
  /** Injectable metrics sink for tests. */
  metrics?: (metric: Record<string, unknown>) => void;
}

/**
 * Minimal circuit breaker protecting the backend from cascading failures when
 * Trustless Work's API is degraded (#793).
 *
 * - closed: requests flow through; consecutive failures are counted.
 * - open: requests fail fast until the cooldown elapses.
 * - half-open: a single trial request is allowed; success closes the breaker,
 *   failure reopens it for another cooldown period.
 */
export class CircuitBreaker {
  private state: CircuitBreakerState = "closed";
  private consecutiveFailures = 0;
  private openedAt = 0;
  private halfOpenInFlight = false;

  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private readonly name: string;
  private readonly now: () => number;
  private readonly logger: (event: Record<string, unknown>) => void;
  private readonly metrics: (metric: Record<string, unknown>) => void;

  constructor(options: CircuitBreakerOptions = {}) {
    this.failureThreshold = options.failureThreshold ?? 5;
    this.cooldownMs = options.cooldownMs ?? 30_000;
    this.name = options.name ?? "trustless-work";
    this.now = options.now ?? (() => Date.now());
    this.logger =
      options.logger ??
      ((event) => {
        // eslint-disable-next-line no-console
        console.warn(JSON.stringify(event));
      });
    this.metrics =
      options.metrics ??
      ((metric) => {
        // eslint-disable-next-line no-console
        console.info(JSON.stringify(metric));
      });
  }

  getState(): CircuitBreakerState {
    return this.state;
  }

  /** Remaining cooldown (ms) while open; 0 otherwise. */
  retryAfterMs(): number {
    if (this.state !== "open") return 0;
    return Math.max(0, this.openedAt + this.cooldownMs - this.now());
  }

  private transition(next: CircuitBreakerState, reason: string): void {
    const previous = this.state;
    if (previous === next) return;
    this.state = next;
    const timestamp = this.now();
    this.logger({
      level: "warn",
      msg: "trustless_work_circuit_breaker_state_change",
      breaker: this.name,
      from: previous,
      to: next,
      reason,
      consecutiveFailures: this.consecutiveFailures,
      timestamp,
    });
    this.metrics({
      metric: "trustless_work_circuit_breaker_state_change",
      breaker: this.name,
      from: previous,
      to: next,
      reason,
      value: 1,
      timestamp,
    });
  }

  /**
   * Executes `fn` through the breaker. Throws TrustlessWorkCircuitOpenError
   * when the breaker is open (or a half-open trial is already in flight).
   */
  async execute<T>(fn: () => Promise<T>, requestId?: string): Promise<T> {
    if (this.state === "open") {
      const remaining = this.retryAfterMs();
      if (remaining > 0) {
        throw new TrustlessWorkCircuitOpenError(remaining, this.openedAt, requestId);
      }
      this.transition("half-open", "cooldown_elapsed");
    }

    if (this.state === "half-open") {
      if (this.halfOpenInFlight) {
        throw new TrustlessWorkCircuitOpenError(this.cooldownMs, this.openedAt, requestId);
      }
      this.halfOpenInFlight = true;
    }

    try {
      const result = await fn();
      this.onSuccess();
      return result;
    } catch (error) {
      this.onFailure(error);
      throw error;
    } finally {
      if (this.state === "half-open") {
        this.halfOpenInFlight = false;
      }
    }
  }

  private onSuccess(): void {
    this.consecutiveFailures = 0;
    if (this.state === "half-open") {
      this.transition("closed", "trial_succeeded");
    }
  }

  private onFailure(error: unknown): void {
    this.consecutiveFailures += 1;
    if (this.state === "half-open") {
      this.openedAt = this.now();
      this.transition("open", "trial_failed");
      return;
    }
    if (this.consecutiveFailures >= this.failureThreshold) {
      this.openedAt = this.now();
      this.transition("open", `failure_threshold_reached:${describeError(error)}`);
    }
  }
}

function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  return String(error);
}

/**
 * Returns true when an error should count toward opening the breaker:
 * network failures (no status code) and 5xx responses. 4xx client errors are
 * not counted since they indicate a bad request rather than API degradation.
 */
function isBreakerFailure(error: unknown): boolean {
  if (error instanceof TrustlessWorkError) {
    if (error.statusCode === undefined) return true;
    return error.statusCode >= 500;
  }
  // Network errors (fetch rejects with TypeError) and anything unexpected.
  return true;
}

/**
 * Maximum number of on-chain attempts (initial + retries) for a single refund
 * before the endpoint stops auto-retrying and reports a terminal state (#329).
 * Bounds the retry-on-failure path so a permanently-failing refund cannot
 * hammer Trustless Work's API indefinitely.
 */
export const MAX_REFUND_ATTEMPTS = 5;

/**
 * Base delay (ms) for exponential backoff between refund retries. The delay
 * grows as `base * 2^(attempt-1)` and is capped at MAX_REFUND_BACKOFF_MS.
 */
export const REFUND_RETRY_BASE_BACKOFF_MS = 1_000;
export const MAX_REFUND_BACKOFF_MS = 30_000;

/**
 * Returns the backoff delay (ms) to wait before the given attempt number
 * (1-based). Attempt 1 is the initial call and has no delay.
 */
export function refundRetryBackoffMs(attempt: number): number {
  if (attempt <= 1) return 0;
  return Math.min(REFUND_RETRY_BASE_BACKOFF_MS * 2 ** (attempt - 2), MAX_REFUND_BACKOFF_MS);
}

/**
 * Returns true when the refund has consumed its retry budget and must stop
 * auto-retrying. `attempts` is the number of on-chain attempts already made.
 */
export function isRefundRetryExhausted(attempts: number): boolean {
  return attempts >= MAX_REFUND_ATTEMPTS;
}

function requireTrustlessWorkConfig(): { apiUrl: string; apiKey: string; signer: Keypair; networkPassphrase: string } {
  const apiKey = env.TRUSTLESS_WORK_API_KEY;
  const secret = env.TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET;
  if (!apiKey || !secret) {
    throw new TrustlessWorkNotConfiguredError();
  }

  return {
    apiUrl: env.TRUSTLESS_WORK_API_URL.replace(/\/+$/, ""),
    apiKey,
    signer: Keypair.fromSecret(secret),
    networkPassphrase: env.STELLAR_NETWORK === "mainnet" ? Networks.PUBLIC : Networks.TESTNET,
  };
}

/**
 * Compares a requested refund amount against the escrow's actual disputed
 * balance, failing fast locally before any on-chain call is attempted. This is
 * a defensive guard: Trustless Work and the contract also reject mismatched
 * amounts, but catching it here avoids a wasted round-trip and keeps the
 * backend from depending solely on an external API's validation.
 *
 * Amounts are compared with a small epsilon to tolerate floating-point noise
 * from token-unit arithmetic.
 */
export function assertRefundAmountMatchesDisputedBalance(
  requestedAmount: number,
  disputedBalance: number,
): void {
  if (!Number.isFinite(requestedAmount) || !Number.isFinite(disputedBalance)) {
    throw new RefundAmountMismatchError(requestedAmount, disputedBalance);
  }
  if (Math.abs(requestedAmount - disputedBalance) > 1e-7) {
    throw new RefundAmountMismatchError(requestedAmount, disputedBalance);
  }
}

/**
 * Creates the Trustless Work client. Config is resolved per call so the app
 * boots without Trustless Work credentials; only refund execution requires them.
 * The API key and signing secret are never included in logs or errors.
 */
export function createTrustlessWorkClient(
  breaker: CircuitBreaker = new CircuitBreaker({ name: "trustless-work" }),
): TrustlessWorkClient {
  /**
   * Resolves the correlation ID for an outbound call: prefer the caller-supplied
   * ID (threaded from the originating refund request), falling back to the
   * ambient request ID from requestLogger so every outbound call is traceable
   * even when the caller does not pass one explicitly (#425).
   */
  function resolveRequestId(explicit?: string): string | undefined {
    return explicit ?? getRequestId() ?? undefined;
  }

  /**
   * Executes a fetch with a bounded timeout (#777). Aborts the request via
   * AbortController when the timeout elapses and maps the abort to a typed
   * TrustlessWorkTimeoutError so callers can return a safe 504 response.
   */
  async function fetchWithTimeout(
    url: string,
    init: RequestInit,
    path: string,
    requestId?: string,
  ): Promise<Response> {
    const timeoutMs = resolveTrustlessWorkTimeoutMs();
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      return await fetch(url, { ...init, signal: controller.signal });
    } catch (err) {
      if (controller.signal.aborted) {
        throw new TrustlessWorkTimeoutError(path, timeoutMs, requestId);
      }
      throw err;
    } finally {
      clearTimeout(timer);
    }
  }

  async function post<T>(
    apiUrl: string,
    apiKey: string,
    path: string,
    body: unknown,
    requestId?: string,
  ): Promise<T> {
    return breaker.execute(async () => {
      const response = await fetchWithTimeout(
        `${apiUrl}${path}`,
        {
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-api-key": apiKey,
            ...(requestId ? { "x-request-id": requestId } : {}),
          },
          body: JSON.stringify(body),
        },
        path,
        requestId,
      );

      const json = (await response.json().catch(() => ({}))) as { message?: string } & T;
      if (!response.ok) {
        throw new TrustlessWorkError(
          `Trustless Work ${path} failed: ${json.message ?? response.statusText}`,
          response.status,
          requestId,
        );
      }
      return json;
    }, requestId);
  }

  async function get<T>(apiUrl: string, apiKey: string, path: string, requestId?: string): Promise<T> {
    return breaker.execute(async () => {
      const response = await fetchWithTimeout(
        `${apiUrl}${path}`,
        {
          method: "GET",
          headers: {
            "x-api-key": apiKey,
            ...(requestId ? { "x-request-id": requestId } : {}),
          },
        },
        path,
        requestId,
      );

      const json = (await response.json().catch(() => ({}))) as { message?: string } & T;
      if (!response.ok) {
        throw new TrustlessWorkError(
          `Trustless Work ${path} failed: ${json.message ?? response.statusText}`,
          response.status,
          requestId,
        );
      }
      return json;
    }, requestId);
  }

  return {
    async resolveDispute({ contractId, escrowType, distributions, asset, milestoneIndex, requestId }) {
      const { apiUrl, apiKey, signer, networkPassphrase } = requireTrustlessWorkConfig();
      const correlationId = resolveRequestId(requestId);

      const endpoint = escrowType === "single-release" ? "resolve-dispute" : "resolve-milestone-dispute";
      const payload = {
        contractId,
        disputeResolver: signer.publicKey(),
        distributions,
        asset,
        ...(escrowType === "multi-release" ? { milestoneIndex } : {}),
      };

      const { unsignedTransaction } = await post<{ unsignedTransaction?: string }>(
        apiUrl,
        apiKey,
        `/escrow/${escrowType}/${endpoint}`,
        payload,
        correlationId,
      );
      if (!unsignedTransaction) {
        throw new TrustlessWorkError(
          `Trustless Work /escrow/${escrowType}/${endpoint} returned no unsignedTransaction`,
          undefined,
          correlationId,
        );
      }

      const tx = TransactionBuilder.fromXDR(unsignedTransaction, networkPassphrase);
      tx.sign(signer);
      const txHash = tx.hash().toString("hex");

      const result = await post<{ status?: string; message?: string }>(
        apiUrl,
        apiKey,
        "/helper/send-transaction",
        { signedXdr: tx.toXDR() },
        correlationId,
      );
      if (result.status !== "SUCCESS") {
        throw new TrustlessWorkError(
          `Stellar transaction ${txHash} was not accepted: ${result.message ?? result.status ?? "unknown status"}`,
          undefined,
          correlationId,
        );
      }

      return { txHash, status: result.status, message: result.message ?? "" };
    },

    async getEscrow(contractId, requestId) {
      const { apiUrl, apiKey } = requireTrustlessWorkConfig();
      const correlationId = resolveRequestId(requestId);

      const json = await get<{ status?: string; escrow?: { status?: string } }>(
        apiUrl,
        apiKey,
        `/escrow/${encodeURIComponent(contractId)}`,
        correlationId,
      );
      const status = json.status ?? json.escrow?.status;
      if (!status) {
        throw new TrustlessWorkError(
          `Trustless Work /escrow/${contractId} returned no status`,
          undefined,
          correlationId,
        );
      }

      return { contractId, status };
    },
  };
}

export const trustlessWorkCircuitBreaker = new CircuitBreaker({ name: "trustless-work" });
export const trustlessWorkClient = createTrustlessWorkClient(trustlessWorkCircuitBreaker);
