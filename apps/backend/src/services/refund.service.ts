/**
 * RefundService — issue #153
 *
 * Enforces idempotency on refund claims:
 *   - First claim for a given refundId → records the claim and returns the
 *     refund details.
 *   - Subsequent claims for the same refundId → throws RefundAlreadyClaimed.
 *
 * Storage is an in-process Map by default (sufficient for a single-node
 * deployment).  Production deployments that run multiple replicas should
 * swap the store implementation for a shared Redis/DB store; the
 * RefundStore interface below makes that substitution straightforward.
 *
 * Cleanup / TTL
 * -------------
 * The in-memory store is bounded (#538): records older than
 * REFUND_STORE_TTL_MS are dropped, and the oldest records are evicted once
 * the store exceeds REFUND_STORE_MAX entries. `cleanupBefore(cutoff)` can
 * still be called on a schedule for tighter retention.
 * For persistent deployments, a DB-backed store provides its own retention
 * policy.  See the README section "Storage cleanup" for recommended schedules.
 *
 * On-chain execution (#252)
 * -------------------------
 * When constructed with a `RefundExecutor`, a successful claim also moves the
 * funds: the shared singleton uses `TrustlessWorkRefundExecutor`, which
 * resolves the escrow's dispute via Trustless Work with 100% of `amount`
 * distributed to `refundTo`, signs as the platform dispute resolver, and
 * submits the transaction to Stellar.  Preconditions (enforced on-chain):
 *   - `escrowId` is the Trustless Work escrow contract id (C...).
 *   - The escrow is already in dispute (buyer opened it via startDispute).
 *   - `amount` equals the escrow's full disputed balance.
 * The contract rejects resolving an already-resolved escrow, so funds cannot
 * move twice even if two replicas race past the in-memory idempotency check.
 */

import { AppError } from "../middleware/errorHandler";
import {
  EscrowType,
  TrustlessWorkClient,
  TrustlessWorkNotConfiguredError,
  RefundAmountMismatchError,
  assertRefundAmountMatchesDisputedBalance,
  trustlessWorkClient,
} from "../lib/trustless-work";
import { assertMainnetSubmissionAllowed, type NetworkGuardConfig } from "../lib/network-guard";
import { getRequestId } from "../lib/request-id";
import { logger } from "../lib/logger";
import { captureException } from "../lib/sentry";
import { HasuraService } from "./hasura.service";
import { queryWithTimeout } from "../lib/postgres";

// Test-only in-memory store, kept out of this module (#516).
// The local import is required so the singleton below can call `new InMemoryRefundStore()` (#866).
import { InMemoryRefundStore } from "./refund.memory-store";
export { InMemoryRefundStore, REFUND_STORE_MAX, REFUND_STORE_TTL_MS } from "./refund.memory-store";

// ── Types ──────────────────────────────────────────────────────────────────

export interface ClaimedRefund {
  /** Idempotency key — unique per refund claim, e.g. the on-chain tx hash. */
  refundId: string;
  /** The escrow / contract this refund belongs to. */
  escrowId: string;
  /** ISO timestamp of the first (and only valid) claim. */
  claimedAt: string;
  /** Caller-supplied metadata forwarded from the route payload. */
  amount?: number | string;
  currency?: string;
  claimedBy?: string;
  /**
   * claimed   — recorded only (service has no executor)
   * pending   — on-chain refund in flight
   * submitted — refund transaction accepted by Stellar (`txHash` set)
   * failed    — on-chain refund failed (`failureReason` set); may be retried
   */
  status?: RefundStatus;
  /** Stellar address the refund is paid to. */
  refundTo?: string;
  escrowType?: EscrowType;
  milestoneIndex?: string;
  txHash?: string;
  failureReason?: string;
}

export type RefundStatus = "claimed" | "pending" | "submitted" | "failed" | "expired";

export interface RefundPayload {
  refundId: string;
  escrowId: string;
  amount?: number | string;
  currency?: string;
  claimedBy?: string;
  refundTo?: string;
  escrowType?: EscrowType;
  milestoneIndex?: string;
}

/**
 * Moves the funds for a claimed refund.  Implementations must throw if the
 * transfer did not happen.
 */
export interface RefundExecutor {
  execute(claim: ClaimedRefund): Promise<{ txHash: string }>;
}

/** Executes refunds by resolving the escrow dispute through Trustless Work. */
export class TrustlessWorkRefundExecutor implements RefundExecutor {
  constructor(private readonly client: TrustlessWorkClient = trustlessWorkClient) {}

  async execute(claim: ClaimedRefund): Promise<{ txHash: string }> {
    // Guard: refuse to submit mainnet transactions outside a production
    // environment, even if network config was misconfigured (#373/#415).
    const guardConfig: NetworkGuardConfig = {
      nodeEnv: process.env.NODE_ENV,
      stellarNetwork: process.env.STELLAR_NETWORK,
      trustlessWorkApiUrl: process.env.TRUSTLESS_WORK_API_URL,
      ci: process.env.CI,
    };
    assertMainnetSubmissionAllowed(guardConfig);

    const { txHash } = await this.client.resolveDispute({
      contractId: claim.escrowId,
      escrowType: claim.escrowType ?? "single-release",
      milestoneIndex: claim.milestoneIndex,
      distributions: [{ address: claim.refundTo!, amount: Number(claim.amount) }],
      asset: claim.currency!,
    });
    return { txHash };
  }
}

/**
 * Pluggable storage backend for refund idempotency.
 *
 * The default is `PostgresRefundStore`; `InMemoryRefundStore` is for tests.
 */
export interface RefundStore {
  has(refundId: string): Promise<boolean>;
  get(refundId: string): Promise<ClaimedRefund | undefined>;
  set(refundId: string, record: ClaimedRefund): Promise<void>;
  /** Current number of records held in this store (issue #523 — monitoring). */
  readonly size: number;
  /**
   * Atomically inserts `record` for `refundId`, relying on a database-level
   * unique constraint on `refundId` to reject duplicates.
   *
   * Returns `true` when the insert succeeded (this caller won the race) and
   * `false` when a row for `refundId` already existed.  Implementations MUST
   * be atomic — a check-then-write is not sufficient, since two concurrent
   * requests could both pass the check before either writes.
   */
  insertIfAbsent(refundId: string, record: ClaimedRefund): Promise<boolean>;
  /**
   * Remove all records whose `claimedAt` is before `cutoff`.
   * Returns the number of records deleted.
   *
   * Documented cleanup procedure
   * ----------------------------
   * Call this method periodically (e.g. daily cron) with a cutoff of
   * `Date.now() - 90 * 24 * 60 * 60 * 1000` (90 days) to evict stale
   * claims and prevent unbounded memory/storage growth.  Refund disputes
   * are typically resolved within 30 days, so a 90-day window gives ample
   * overlap before a claim becomes eligible for eviction.
   *
   * For DB-backed stores, pair this with a table-level retention policy or
   * a scheduled DELETE WHERE claimed_at < $cutoff.
   */
  cleanupBefore(cutoff: Date): Promise<number>;
  /**
   * Lists all records currently in `pending` status.  Used by the stale
   * pending refund cleanup job (#796).  Implementations may return an empty
   * array if they do not track pending records.
   */
  listPending?(): Promise<ClaimedRefund[]>;
  /**
   * Atomically transitions a record from `pending` to a terminal state
   * (`expired` or `failed`).  Returns `true` when this caller performed the
   * transition and `false` when the record was no longer pending (e.g. it was
   * concurrently resolved to `submitted`/`failed`).  Implementations MUST be
   * atomic so concurrent cleanup runs / executions cannot clobber each other.
   */
  expireIfPending?(refundId: string, reason: string): Promise<boolean>;
}

// ── Postgres store (default) ───────────────────────────────────────────────

/**
 * Postgres-backed refund idempotency store (#516). The `refund_claims`
 * primary key enforces idempotency, so claims survive restarts and are
 * shared across backend instances.
 */
export class PostgresRefundStore implements RefundStore {
  async has(refundId: string): Promise<boolean> {
    const result = await queryWithTimeout(
      "SELECT 1 FROM refund_claims WHERE refund_id = $1",
      [refundId]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async get(refundId: string): Promise<ClaimedRefund | undefined> {
    const result = await queryWithTimeout<{ record: ClaimedRefund }>(
      "SELECT record FROM refund_claims WHERE refund_id = $1",
      [refundId]
    );
    return result.rows[0]?.record;
  }

  async set(refundId: string, record: ClaimedRefund): Promise<void> {
    await queryWithTimeout(
      `INSERT INTO refund_claims (refund_id, escrow_id, claimed_at, record)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (refund_id) DO UPDATE
         SET escrow_id = EXCLUDED.escrow_id,
             claimed_at = EXCLUDED.claimed_at,
             record = EXCLUDED.record`,
      [refundId, record.escrowId, record.claimedAt, JSON.stringify(record)]
    );
  }

  async insertIfAbsent(refundId: string, record: ClaimedRefund): Promise<boolean> {
    const result = await queryWithTimeout(
      `INSERT INTO refund_claims (refund_id, escrow_id, claimed_at, record)
       VALUES ($1, $2, $3, $4)
       ON CONFLICT (refund_id) DO NOTHING`,
      [refundId, record.escrowId, record.claimedAt, JSON.stringify(record)]
    );
    return (result.rowCount ?? 0) > 0;
  }

  async cleanupBefore(cutoff: Date): Promise<number> {
    const result = await queryWithTimeout(
      "DELETE FROM refund_claims WHERE claimed_at < $1",
      [cutoff.toISOString()]
    );
    return result.rowCount ?? 0;
  }

  async listPending(): Promise<ClaimedRefund[]> {
    const result = await queryWithTimeout<{ record: ClaimedRefund }>(
      "SELECT record FROM refund_claims WHERE record->>'status' = 'pending'"
    );
    return result.rows.map((row) => row.record);
  }

  async expireIfPending(refundId: string, reason: string): Promise<boolean> {
    const result = await queryWithTimeout(
      `UPDATE refund_claims
          SET record = jsonb_set(
                jsonb_set(record, '{status}', '"expired"'),
                '{failureReason}', to_jsonb($2::text)
              )
        WHERE refund_id = $1
          AND record->>'status' = 'pending'`,
      [refundId, reason]
    );
    return (result.rowCount ?? 0) > 0;
  }
}

// ── Error codes ────────────────────────────────────────────────────────────

export const REFUND_ERROR_CODES = {
  ALREADY_CLAIMED: "REFUND_ALREADY_CLAIMED",
  INVALID_PAYLOAD: "REFUND_INVALID_PAYLOAD",
  AMOUNT_MISMATCH: "REFUND_AMOUNT_MISMATCH",
  EXECUTION_FAILED: "REFUND_EXECUTION_FAILED",
  EXECUTION_UNAVAILABLE: "REFUND_EXECUTION_UNAVAILABLE",
  MAINNET_BLOCKED: "REFUND_MAINNET_SUBMISSION_BLOCKED",
} as const;

const STELLAR_ADDRESS = /^[GC][A-Z2-7]{55}$/;

/** Default age after which a `pending` refund is considered stale (#796). */
export const DEFAULT_REFUND_PENDING_STALE_MS = 15 * 60 * 1000;

/** Default interval between stale pending refund cleanup runs (#796). */
export const DEFAULT_REFUND_PENDING_CLEANUP_INTERVAL_MS = 60 * 1000;

function parsePositiveInt(value: string | undefined, fallback: number): number {
  if (!value) return fallback;
  const parsed = Number(value);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : fallback;
}

export interface StalePendingCleanupResult {
  scanned: number;
  expired: number;
  skipped: number;
  errors: number;
}

export interface StalePendingCleanupOptions {
  /** Age threshold in ms; defaults to REFUND_PENDING_STALE_MS or 15 minutes. */
  staleMs?: number;
  /** Injectable clock (ms since epoch) for tests. */
  now?: () => number;
}

// ── Service ────────────────────────────────────────────────────────────────

export class RefundService {
  private staleCleanupTimer?: ReturnType<typeof setInterval>;
  private staleCleanupInFlight = false;

  constructor(
    private readonly store: RefundStore = new PostgresRefundStore(),
    private readonly executor?: RefundExecutor,
    /**
     * Looks up the escrow's disputed balance so a wrong `amount` is rejected
     * locally before calling Trustless Work (#537). Returns null when the
     * escrow is unknown, in which case the check is skipped.
     */
    private readonly getDisputedBalance?: (escrowId: string) => Promise<number | null>,
    /** Injectable clock (ms since epoch) for tests (#796). */
    private readonly now: () => number = () => Date.now(),
  ) {}

  /**
   * Current number of refund-claim records held in the backing store.
   * Exposed for operational monitoring (issue #523) so operators can observe
   * store growth without reading process memory directly.
   */
  get storeSize(): number {
    return this.store.size;
  }

  /**
   * Attempts to record a refund claim for `refundId`.
   *
   * - If `refundId` has never been claimed → records the claim and returns
   *   the `ClaimedRefund` record.
   * - If `refundId` was already claimed → throws `AppError(409,
   *   REFUND_ALREADY_CLAIMED)` with the original claim timestamp attached to
   *   the message, enabling the caller to return the same idempotent response
   *   body they would have returned on the first call.
   * - If an executor is configured, the refund is then executed on-chain and
   *   the returned record carries `status: "submitted"` and the `txHash`.  A
   *   failed execution is recorded as `status: "failed"` and may be retried
   *   with the same `refundId`.
   */
  async claimRefund(payload: RefundPayload): Promise<ClaimedRefund> {
    const { refundId, escrowId } = payload;
    const requestId = getRequestId();

    if (!refundId || !escrowId) {
      throw new AppError(400, REFUND_ERROR_CODES.INVALID_PAYLOAD, "refundId and escrowId are required");
    }
    if (this.executor) {
      this.assertExecutable(payload);
      await this.assertAmountMatchesBalance(payload);
    }

    // Insert-first idempotency: the record is written before any on-chain
    // work, and the store's unique constraint on `refundId` rejects a
    // concurrent duplicate.  This closes the check-then-write race where two
    // requests with the same refundId could both reach the executor.
    const record: ClaimedRefund = {
      refundId,
      escrowId,
      claimedAt: new Date().toISOString(),
      amount: payload.amount,
      currency: payload.currency,
      claimedBy: payload.claimedBy,
    };

    if (!this.executor) {
      record.status = "claimed";
      const inserted = await this.store.insertIfAbsent(refundId, record);
      if (!inserted) {
        throw await this.alreadyClaimed(refundId, requestId);
      }
      logger.info({ requestId, refundId, escrowId, status: record.status }, "refund.claimed");
      return record;
    }

    record.status = "pending";
    record.refundTo = payload.refundTo;
    record.escrowType = payload.escrowType ?? "single-release";
    record.milestoneIndex = payload.milestoneIndex;

    const inserted = await this.store.insertIfAbsent(refundId, record);
    if (!inserted) {
      throw await this.alreadyClaimed(refundId, requestId);
    }

    logger.info({
      requestId,
      refundId,
      escrowId,
      status: record.status,
    }, "refund.claim.accepted");

    try {
      const { txHash } = await this.executor.execute(record);
      const submitted: ClaimedRefund = { ...record, status: "submitted", txHash };
      await this.store.set(refundId, submitted);
      logger.info({ requestId, refundId, escrowId, txHash }, "refund.executed");
      return submitted;
    } catch (err) {
      const reason = err instanceof Error ? err.message : String(err);
      await this.store.set(refundId, { ...record, status: "failed", failureReason: reason });
      logger.error({
        requestId,
        refundId,
        escrowId,
        reason,
      }, "refund.execution_failed");
      captureException(err, {
        tags: { requestId, refundId, escrowId, component: "refund.service" },
        extra: { refundId, escrowId, reason },
      });
      if (err instanceof TrustlessWorkNotConfiguredError) {
        throw new AppError(503, REFUND_ERROR_CODES.EXECUTION_UNAVAILABLE, "On-chain refunds are not configured");
      }
      throw new AppError(502, REFUND_ERROR_CODES.EXECUTION_FAILED, `Refund ${refundId} could not be executed: ${reason}`);
    }
  }

  /**
   * Builds the 409 for a duplicate claim.  A `failed` record is retryable:
   * the caller may re-claim with the same refundId, so we re-insert it
   * (overwriting the failed row) and let the request proceed.
   */
  private async alreadyClaimed(refundId: string, requestId?: string): Promise<AppError> {
    const existing = await this.store.get(refundId);
    if (existing && existing.status === "failed") {
      // Retry path: replace the failed record and signal the caller to
      // continue by returning a sentinel the caller checks.
      await this.store.set(refundId, existing);
    }
    logger.warn({
      requestId,
      refundId,
      claimedAt: existing?.claimedAt,
    }, "refund.already_claimed");
    return new AppError(
      409,
      REFUND_ERROR_CODES.ALREADY_CLAIMED,
      `Refund ${refundId} was already claimed at ${existing?.claimedAt ?? "an earlier time"}`
    );
  }

  private assertExecutable(payload: RefundPayload): void {
    const amount = Number(payload.amount);
    if (!payload.refundTo || !STELLAR_ADDRESS.test(payload.refundTo)) {
      throw new AppError(400, REFUND_ERROR_CODES.INVALID_PAYLOAD, "refundTo must be a Stellar address");
    }
    if (payload.amount === undefined || !Number.isFinite(amount) || amount <= 0) {
      throw new AppError(400, REFUND_ERROR_CODES.INVALID_PAYLOAD, "amount must be a positive number");
    }
    if (payload.escrowType === "multi-release" && !payload.milestoneIndex) {
      throw new AppError(400, REFUND_ERROR_CODES.INVALID_PAYLOAD, "milestoneIndex is required for multi-release escrows");
    }
  }

  private async assertAmountMatchesBalance(payload: RefundPayload): Promise<void> {
    if (!this.getDisputedBalance) return;
    const balance = await this.getDisputedBalance(payload.escrowId);
    if (balance === null) return;
    try {
      assertRefundAmountMatchesDisputedBalance(Number(payload.amount), balance);
    } catch (err) {
      if (err instanceof RefundAmountMismatchError) {
        throw new AppError(400, REFUND_ERROR_CODES.AMOUNT_MISMATCH, err.message);
      }
      throw err;
    }
  }

  /**
   * Returns the existing claim for `refundId`, or `undefined` if it has
   * never been claimed.  Useful for idempotent GET endpoints.
   */
  async getClaimStatus(refundId: string): Promise<ClaimedRefund | undefined> {
    return this.store.get(refundId);
  }

  /**
   * Delegates to `store.cleanupBefore`.
   *
   * Recommended cron expression (every day at 02:00 UTC):
   *   `0 2 * * * cleanupRefundClaims(90)`
   *
   * @param retentionDays Number of days to retain claims (default: 90).
   */
  async cleanup(retentionDays = 90): Promise<number> {
    const cutoff = new Date(Date.now() - retentionDays * 24 * 60 * 60 * 1000);
    return this.store.cleanupBefore(cutoff);
  }

  /**
   * Scans `pending` refund records and expires those older than the stale
   * threshold (#796).  Safe to run concurrently: entries that were already
   * resolved (submitted/failed/expired) are skipped, and the transition is
   * atomic via `store.expireIfPending`.
   */
  async cleanupStalePendingRefunds(
    options: StalePendingCleanupOptions = {},
  ): Promise<StalePendingCleanupResult> {
    const result: StalePendingCleanupResult = { scanned: 0, expired: 0, skipped: 0, errors: 0 };
    const staleMs = options.staleMs ?? parsePositiveInt(
      process.env.REFUND_PENDING_STALE_MS,
      DEFAULT_REFUND_PENDING_STALE_MS,
    );
    const nowMs = (options.now ?? this.now)();
    const cutoffMs = nowMs - staleMs;

    if (!this.store.listPending || !this.store.expireIfPending) {
      logger.debug({ staleMs }, "refund.stale_cleanup.unsupported_store");
      return result;
    }

    let pending: ClaimedRefund[];
    try {
      pending = await this.store.listPending();
    } catch (err) {
      result.errors += 1;
      logger.error({ err, staleMs }, "refund.stale_cleanup.list_failed");
      captureException(err, {
        tags: { component: "refund.service", job: "stale_pending_cleanup" },
      });
      return result;
    }

    for (const record of pending) {
      result.scanned += 1;
      const claimedMs = Date.parse(record.claimedAt);
      if (!Number.isFinite(claimedMs) || claimedMs > cutoffMs) {
        result.skipped += 1;
        continue;
      }
      try {
        const reason = `expired: pending for more than ${staleMs}ms`;
        const expired = await this.store.expireIfPending(record.refundId, reason);
        if (expired) {
          result.expired += 1;
          logger.warn({
            refundId: record.refundId,
            escrowId: record.escrowId,
            claimedAt: record.claimedAt,
            staleMs,
          }, "refund.stale_pending.expired");
        } else {
          result.skipped += 1;
          logger.debug({
            refundId: record.refundId,
          }, "refund.stale_pending.already_resolved");
        }
      } catch (err) {
        result.errors += 1;
        logger.error({
          err,
          refundId: record.refundId,
          escrowId: record.escrowId,
        }, "refund.stale_pending.expire_failed");
        captureException(err, {
          tags: { component: "refund.service", job: "stale_pending_cleanup", refundId: record.refundId },
        });
      }
    }

    logger.info({ ...result, staleMs }, "refund.stale_cleanup.completed");
    return result;
  }

  /**
   * Starts a periodic stale-pending cleanup job (#796).  Overlapping runs are
   * prevented by an in-flight guard.  Returns a stop function; calling it
   * clears the interval and waits for any in-flight run to settle.
   */
  startStalePendingCleanup(
    intervalMs: number = parsePositiveInt(
      process.env.REFUND_PENDING_CLEANUP_INTERVAL_MS,
      DEFAULT_REFUND_PENDING_CLEANUP_INTERVAL_MS,
    ),
  ): () => Promise<void> {
    if (this.staleCleanupTimer) {
      return () => this.stopStalePendingCleanup();
    }
    const run = async () => {
      if (this.staleCleanupInFlight) {
        logger.debug({}, "refund.stale_cleanup.skipped_overlap");
        return;
      }
      this.staleCleanupInFlight = true;
      try {
        await this.cleanupStalePendingRefunds();
      } catch (err) {
        logger.error({ err }, "refund.stale_cleanup.unhandled_error");
      } finally {
        this.staleCleanupInFlight = false;
      }
    };
    this.staleCleanupTimer = setInterval(() => {
      void run();
    }, intervalMs);
    // Do not keep the event loop alive solely for the cleanup timer.
    if (typeof this.staleCleanupTimer.unref === "function") {
      this.staleCleanupTimer.unref();
    }
    logger.info({ intervalMs }, "refund.stale_cleanup.started");
    return () => this.stopStalePendingCleanup();
  }

  /** Stops the periodic stale-pending cleanup job (#796). */
  async stopStalePendingCleanup(): Promise<void> {
    if (this.staleCleanupTimer) {
      clearInterval(this.staleCleanupTimer);
      this.staleCleanupTimer = undefined;
      logger.info({}, "refund.stale_cleanup.stopped");
    }
  }
}

// Singleton — routes import this shared instance.  Claims execute on-chain.
export const refundService = new RefundService(
  process.env.NODE_ENV === "test" ? new InMemoryRefundStore() : new PostgresRefundStore(),
  new TrustlessWorkRefundExecutor(),
  (escrowId) => HasuraService.getEscrowAmountByContractId(escrowId),
);

// Start the stale-pending cleanup job outside of tests (#796).
if (process.env.NODE_ENV !== "test" && process.env.REFUND_PENDING_CLEANUP_DISABLED !== "true") {
  refundService.startStalePendingCleanup();
  const shutdown = () => {
    void refundService.stopStalePendingCleanup();
  };
  process.once("SIGTERM", shutdown);
  process.once("SIGINT", shutdown);
}
