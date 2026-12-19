/**
 * Domain-level Hasura operations (the top layer of backend → Hasura access).
 *
 * This is the one place backend code should go to read or write Hasura data.
 * Each method builds its GraphQL document and delegates the HTTP call to the
 * low-level transport in `lib/hasura.ts`, which owns the admin secret and
 * error handling. See that file for the full layering note.
 */
import { hasuraClient, type HasuraRequestOptions } from "../lib/hasura";
import { queryWithTimeout } from "../lib/postgres";
import { AppError } from "../middleware/errorHandler";
import { getCorrelationId as getRequestId } from "../middleware/requestLogger";

interface EscrowMutationData {
  update_escrow_transactions?: { affected_rows?: number };
}

interface NotificationMutationData {
  insert_notifications_one?: { id?: string } | null;
}

interface EscrowTransaction {
  id: string;
  contract_id: string;
  buyer_id: string;
  seller_id: string;
  amount: number;
  status: string;
  created_at: string;
  updated_at: string;
}

interface EscrowByIdData {
  escrow_transactions_by_pk?: EscrowTransaction | null;
}

interface RefundRetryData {
  refunds?: Array<{ id: string; retry_count?: number | null }>;
}

interface RefundRetryMutationData {
  update_refunds?: { affected_rows?: number };
}

export interface EscrowStatusRow {
  id: string;
  contract_id: string;
  status: string;
  updated_at: string;
}

interface EscrowStatusQueryResult {
  escrow_transactions?: EscrowStatusRow[];
}

export const LOCKED_ESCROW_STATUSES = [
  "pending",
  "funded",
  "in_progress",
  "in-progress",
  "active",
  "released",
  "completed",
  "complete",
] as const;

export interface ListingEscrowLockRow {
  id: string;
  status: string;
}

interface ListingEscrowLockQueryResult {
  escrow_transactions?: ListingEscrowLockRow[];
}

interface ListingDeleteResult {
  delete_ticket_listings?: {
    affected_rows?: number;
    returning?: Array<{ id: number }>;
  };
}

export interface ListingRow {
  id: number;
  owner_id: string;
  title?: string | null;
  description?: string | null;
  price?: number | string | null;
  status?: string | null;
  created_at?: string | null;
  updated_at?: string | null;
  [key: string]: unknown;
}

export interface ListingPaginationParams {
  limit?: number;
  cursor?: string | null;
  page?: number | null;
}

export interface ListingPage {
  listings: ListingRow[];
  pagination: {
    limit: number;
    hasMore: boolean;
    nextCursor: string | null;
    page: number | null;
    total: number | null;
  };
}

interface ListingPageQueryResult {
  ticket_listings?: ListingRow[];
  ticket_listings_aggregate?: {
    aggregate?: { count?: number };
  };
}

export const LISTINGS_DEFAULT_LIMIT = 20;
export const LISTINGS_MAX_LIMIT = 100;
=======

export interface DisputeRow {
  dispute_id: string;
  escrow_id: string;
  raised_by: string;
  reason: string;
  state: string;
  opened_at: string;
  updated_at: string;
  escalated_at: string | null;
  resolved_at: string | null;
  resolution: string | null;
}

interface DisputeByIdData {
  disputes_by_pk?: DisputeRow | null;
}

interface DisputeListData {
  disputes?: DisputeRow[];
}

interface DisputeInsertData {
  insert_disputes?: { affected_rows?: number };
}

interface ProcessedWebhookEventInsertData {
  insert_processed_webhook_events?: { affected_rows?: number };
}

interface ProcessedWebhookEventDeleteData {
  delete_processed_webhook_events?: { affected_rows?: number };
}

export class HasuraService {
  /**
   * The single authoritative write path for `escrow_transactions.status`
   * (called only from the HMAC-verified `/webhooks/escrow-status` route).
   *
   * Failures are surfaced, not swallowed: the webhook must answer non-2xx so
   * Trustless Work retries the delivery instead of the update being lost. The
   * thrown error is generic so admin credentials and remote error payloads
   * stay out of logs and responses.
   *
   * Replay/dedup: the update is naturally idempotent — re-applying the same
   * `status` for the same `contract_id` converges to the same end state and
   * reports `affected_rows: 0` when the row already holds that status. Callers
   * use that signal to skip duplicate side effects (e.g. notifications) for a
   * replayed delivery.
   */
  static async updateEscrowStatus(
    contractId: string,
    status: string
  ): Promise<{ affected_rows: number }> {
    const requestId = getRequestId();
    const query = `
      mutation UpdateEscrowStatus($contractId: String!, $status: String!) {
        update_escrow_transactions(
          where: { contract_id: { _eq: $contractId }, status: { _neq: $status } }
          _set: { status: $status, updated_at: "now()" }
        ) {
          affected_rows
        }
      }
    `;

    let data: EscrowMutationData;
    try {
      // Retries for transient Hasura/network failures are handled by the
      // transport layer in `lib/hasura.ts` (bounded attempts + backoff, logged
      // there). This method only surfaces the final failure.
      data = await hasuraClient.request<EscrowMutationData>(
        query,
        {
          contractId,
          status,
        },
        { requestId }
      );
    } catch {
      throw new Error(
        `Failed to update escrow status in Hasura after retries (requestId=${requestId ?? "unknown"})`
      );
    }
    return { affected_rows: data.update_escrow_transactions?.affected_rows ?? 0 };
  }

  /**
   * Fetch a single escrow transaction by its ID.
   *
   * Returns `null` when no escrow matches the given ID so callers can answer
   * 404 without leaking whether the ID exists. Authorization (party check) is
   * enforced by the caller against `buyer_id`/`seller_id`.
   */
  static async getEscrowById(id: string, userId?: string): Promise<EscrowTransaction | null> {
    const query = `
      query GetEscrowById($id: uuid!) {
        escrow_transactions_by_pk(id: $id) {
          id
          contract_id
          buyer_id
          seller_id
          amount
          status
          created_at
          updated_at
        }
      }
    `;

    const requestId = getRequestId();
    let data: EscrowByIdData;
    try {
      // Transient failures are retried with backoff by the transport layer.
      data = await hasuraClient.request<EscrowByIdData>(query, { id }, { requestId });
    } catch {
      throw new Error(
        `Failed to fetch escrow from Hasura after retries (requestId=${requestId ?? "unknown"})`
      );
    }

    const escrow = data.escrow_transactions_by_pk ?? null;
    if (!escrow) {
      const err = new AppError(404, "ESCROW_NOT_FOUND", `Escrow ${id} not found`);
      (err as AppError & { status?: number }).status = 404;
      throw err;
    }

    if (userId && escrow.buyer_id !== userId && escrow.seller_id !== userId) {
      const err = new AppError(403, "ESCROW_FORBIDDEN", "You are not authorized to view this escrow");
      (err as AppError & { status?: number }).status = 403;
      throw err;
    }

    return escrow;
  }

  static async insertNotification(notification: {
    userId: string;
    type: string;
    title: string;
    message: string;
  }): Promise<boolean> {
    const mutation = `
      mutation InsertNotification($userId: String!, $type: String!, $title: String!, $message: String!) {
        insert_notifications_one(
          object: {
            user_id: $userId
            type: $type
            title: $title
            message: $message
            read: false
          }
          on_conflict: {
            constraint: notifications_user_id_type_title_message_key
            update_columns: []
          }
        ) {
          id
        }
      }
    `;

    const requestId = getRequestId();
    try {
      const data = await hasuraClient.request<NotificationMutationData>(
        mutation,
        notification,
        { requestId }
      );
      return Boolean(data.insert_notifications_one?.id);
    } catch {
      return false;
    }
  }

  /**
   * Reads the persisted retry counter for a refund so the retry-on-failure
   * path can enforce a bounded budget across requests. Returns `null` when the
   * refund row does not exist.
   */
  static async getRefundRetryCount(refundId: string): Promise<number | null> {
    const query = `
      query GetRefundRetryCount($refundId: String!) {
        refunds(where: { id: { _eq: $refundId } }, limit: 1) {
          id
          retry_count
        }
      }
    `;

    const requestId = getRequestId();
    let data: RefundRetryData;
    try {
      // Transient failures are retried with backoff by the transport layer.
      data = await hasuraClient.request<RefundRetryData>(query, { refundId }, { requestId });
    } catch {
      throw new Error(
        `Failed to read refund retry count from Hasura after retries (requestId=${requestId ?? "unknown"})`
      );
    }

    const refund = data.refunds?.[0];
    if (!refund) {
      return null;
    }
    return refund.retry_count ?? 0;
  }

  /**
   * Atomically increments the persisted retry counter for a refund. The
   * increment is guarded by `retry_count: { _lt: $maxRetries }` so concurrent
   * retry requests cannot push the counter past the cap; `affected_rows: 0`
   * signals the budget is exhausted and the caller must stop retrying.
   */
  static async incrementRefundRetryCount(
    refundId: string,
    maxRetries: number
  ): Promise<{ affected_rows: number }> {
    const mutation = `
      mutation IncrementRefundRetryCount($refundId: String!, $maxRetries: Int!) {
        update_refunds(
          where: { id: { _eq: $refundId }, retry_count: { _lt: $maxRetries } }
          _inc: { retry_count: 1 }
        ) {
          affected_rows
        }
      }
    `;

    const requestId = getRequestId();
    let data: RefundRetryMutationData;
    try {
      // Transient failures are retried with backoff by the transport layer.
      data = await hasuraClient.request<RefundRetryMutationData>(
        mutation,
        {
          refundId,
          maxRetries,
        },
        { requestId }
      );
    } catch {
      throw new Error(
        `Failed to increment refund retry count in Hasura after retries (requestId=${requestId ?? "unknown"})`
      );
    }
    return { affected_rows: data.update_refunds?.affected_rows ?? 0 };
  }

  /**
   * Fetches a sample of recent escrow transactions so their stored status can
   * be reconciled against Trustless Work's live state.
   *
   * Read-only: it does not touch the webhook write path
   * (`updateEscrowStatus`), which stays the single authoritative writer of
   * `escrow_transactions.status`.
   */
  static async fetchRecentEscrowStatuses(
    limit = 50,
    options: HasuraRequestOptions = {}
  ): Promise<EscrowStatusRow[]> {
    const query = `
      query RecentEscrowStatuses($limit: Int!) {
        escrow_transactions(order_by: { updated_at: desc }, limit: $limit) {
          id
          contract_id
          status
          updated_at
        }
      }
    `;

    const data = await hasuraClient.request<EscrowStatusQueryResult>(
      query,
      { limit },
      { requestId: options.requestId ?? getRequestId() }
    );
    return data.escrow_transactions ?? [];
  }

  /**
   * Returns the recorded escrow amount for a Trustless Work contract id, or
   * null if no escrow row exists. Used to validate refund amounts locally
   * before calling Trustless Work (#537).
   */
  /**
   * Returns the escrow status row for a Trustless Work contract id, or `null`
   * when no escrow row exists. Read-only lookup used by the support/debug
   * endpoint (#783); missing rows are not an error.
   */
  static async getEscrowStatusByContractId(
    contractId: string,
    options: HasuraRequestOptions = {}
  ): Promise<EscrowStatusRow | null> {
    const query = `
      query EscrowStatusByContractId($contractId: String!) {
        escrow_transactions(where: { contract_id: { _eq: $contractId } }, limit: 1) {
          id
          contract_id
          status
          updated_at
        }
      }
    `;

    const data = await hasuraClient.request<EscrowStatusQueryResult>(
      query,
      { contractId },
      { requestId: options.requestId ?? getRequestId() }
    );
    return data.escrow_transactions?.[0] ?? null;
  }

  static async getEscrowAmountByContractId(
    contractId: string,
    options: HasuraRequestOptions = {}
  ): Promise<number | null> {
    const query = `
      query EscrowAmountByContractId($contractId: String!) {
        escrow_transactions(where: { contract_id: { _eq: $contractId } }, limit: 1) {
          amount
        }
      }
    `;

    const data = await hasuraClient.request<{ escrow_transactions?: Array<{ amount: number | string }> }>(
      query,
      { contractId },
      { requestId: options.requestId ?? getRequestId() }
    );
    const row = data.escrow_transactions?.[0];
    return row ? Number(row.amount) : null;
  }

  static async findLockingEscrowForListing(
    listingId: string,
    options: HasuraRequestOptions = {}
  ): Promise<ListingEscrowLockRow | null> {
    const query = `
      query LockingEscrowForListing($listingId: uuid!, $statuses: [String!]!) {
        escrow_transactions(
          where: { listing_id: { _eq: $listingId }, status: { _in: $statuses } }
          limit: 1
        ) {
          id
          status
        }
      }
    `;

    const data = await hasuraClient.request<ListingEscrowLockQueryResult>(
      query,
      { listingId, statuses: [...LOCKED_ESCROW_STATUSES] },
      { requestId: options.requestId ?? getRequestId() }
    );
    return data.escrow_transactions?.[0] ?? null;
  }

  static async findLockingEscrowForListingFromPostgres(
    listingId: string
  ): Promise<ListingEscrowLockRow | null> {
    const result = await queryWithTimeout<ListingEscrowLockRow>(
      `SELECT id, status
         FROM escrow_transactions
        WHERE listing_id = $1
          AND status = ANY($2::text[])
        LIMIT 1`,
      [listingId, [...LOCKED_ESCROW_STATUSES]]
    );
    return result.rows?.[0] ?? null;
  }

  // ── Disputes (#515) ──────────────────────────────────────────────────────

  static async getDispute(disputeId: string): Promise<DisputeRow | null> {
    const query = `
      query GetDispute($disputeId: String!) {
        disputes_by_pk(dispute_id: $disputeId) {
          dispute_id
          escrow_id
          raised_by
          reason
          state
          opened_at
          updated_at
          escalated_at
          resolved_at
          resolution
        }
      }
    `;

    const data = await hasuraClient.request<DisputeByIdData>(query, { disputeId });
    return data.disputes_by_pk ?? null;
  }

  static async listDisputesByEscrow(escrowId: string): Promise<DisputeRow[]> {
    const query = `
      query ListDisputesByEscrow($escrowId: String!) {
        disputes(where: { escrow_id: { _eq: $escrowId } }, order_by: { opened_at: desc }) {
          dispute_id
          escrow_id
          raised_by
          reason
          state
          opened_at
          updated_at
          escalated_at
          resolved_at
          resolution
        }
      }
    `;

    const data = await hasuraClient.request<DisputeListData>(query, { escrowId });
    return data.disputes ?? [];
  }

  static async listDisputes(): Promise<DisputeRow[]> {
    const query = `
      query ListDisputes {
        disputes(order_by: { opened_at: desc }) {
          dispute_id
          escrow_id
          raised_by
          reason
          state
          opened_at
          updated_at
          escalated_at
          resolved_at
          resolution
        }
      }
    `;

    const data = await hasuraClient.request<DisputeListData>(query);
    return data.disputes ?? [];
  }

  static async upsertDispute(row: DisputeRow): Promise<void> {
    const mutation = `
      mutation UpsertDispute(
        $disputeId: String!
        $escrowId: String!
        $raisedBy: String!
        $reason: String!
        $state: String!
        $openedAt: timestamptz!
        $updatedAt: timestamptz!
        $escalatedAt: timestamptz
        $resolvedAt: timestamptz
        $resolution: String
      ) {
        insert_disputes_one(
          object: {
            dispute_id: $disputeId
            escrow_id: $escrowId
            raised_by: $raisedBy
            reason: $reason
            state: $state
            opened_at: $openedAt
            updated_at: $updatedAt
            escalated_at: $escalatedAt
            resolved_at: $resolvedAt
            resolution: $resolution
          }
          on_conflict: {
            constraint: disputes_pkey
            update_columns: [escrow_id, raised_by, reason, state, opened_at, updated_at, escalated_at, resolved_at, resolution]
          }
        ) {
          dispute_id
        }
      }
    `;

    await hasuraClient.request(mutation, {
      disputeId: row.dispute_id,
      escrowId: row.escrow_id,
      raisedBy: row.raised_by,
      reason: row.reason,
      state: row.state,
      openedAt: row.opened_at,
      updatedAt: row.updated_at,
      escalatedAt: row.escalated_at,
      resolvedAt: row.resolved_at,
      resolution: row.resolution,
    });
  }

  /**
   * Atomically inserts a dispute, relying on the primary key to reject a
   * duplicate. Returns `false` when the dispute already exists.
   */
  static async insertDisputeIfAbsent(row: DisputeRow): Promise<boolean> {
    const mutation = `
      mutation InsertDisputeIfAbsent(
        $disputeId: String!
        $escrowId: String!
        $raisedBy: String!
        $reason: String!
        $state: String!
        $openedAt: timestamptz!
        $updatedAt: timestamptz!
      ) {
        insert_disputes(
          objects: [{
            dispute_id: $disputeId
            escrow_id: $escrowId
            raised_by: $raisedBy
            reason: $reason
            state: $state
            opened_at: $openedAt
            updated_at: $updatedAt
          }]
          on_conflict: { constraint: disputes_pkey, update_columns: [] }
        ) {
          affected_rows
        }
      }
    `;

    const data = await hasuraClient.request<DisputeInsertData>(mutation, {
      disputeId: row.dispute_id,
      escrowId: row.escrow_id,
      raisedBy: row.raised_by,
      reason: row.reason,
      state: row.state,
      openedAt: row.opened_at,
      updatedAt: row.updated_at,
    });
    return (data.insert_disputes?.affected_rows ?? 0) > 0;
  }

  // ── Webhook delivery dedup (#518) ───────────────────────────────────────

  /**
   * Atomically records a webhook delivery. Returns `true` when this caller
   * inserted the dedup key (first delivery) and `false` when another delivery
   * already claimed it (replay), across every backend instance.
   */
  static async claimProcessedWebhookEvent(
    dedupKey: string,
    processedAt: string = new Date().toISOString()
  ): Promise<boolean> {
    const mutation = `
      mutation ClaimProcessedWebhookEvent($dedupKey: String!, $processedAt: timestamptz!) {
        insert_processed_webhook_events(
          objects: [{ dedup_key: $dedupKey, processed_at: $processedAt }]
          on_conflict: { constraint: processed_webhook_events_pkey, update_columns: [] }
        ) {
          affected_rows
        }
      }
    `;

    const data = await hasuraClient.request<ProcessedWebhookEventInsertData>(mutation, {
      dedupKey,
      processedAt,
    });
    return (data.insert_processed_webhook_events?.affected_rows ?? 0) > 0;
  }

  /** Deletes dedup rows processed before `cutoff` and returns the count. */
  static async deleteProcessedWebhookEventsBefore(cutoff: string): Promise<number> {
    const mutation = `
      mutation DeleteProcessedWebhookEvents($cutoff: timestamptz!) {
        delete_processed_webhook_events(where: { processed_at: { _lt: $cutoff } }) {
          affected_rows
        }
      }
    `;

    const data = await hasuraClient.request<ProcessedWebhookEventDeleteData>(mutation, {
      cutoff,
    });
    return data.delete_processed_webhook_events?.affected_rows ?? 0;
  }

  /**
   * Paginated read of ticket listings for GET /api/listings (#769).
   *
   * Supports keyset pagination via an opaque `cursor` (the last seen listing
   * id) or offset pagination via `page`. The limit is always bounded to
   * [1, LISTINGS_MAX_LIMIT] so callers can never request an unbounded set.
   * Results are ordered by `id` descending for stable keyset paging.
   */
  static async listListingsPaginated(
    params: ListingPaginationParams = {},
    options: HasuraRequestOptions = {}
  ): Promise<ListingPage> {
    const rawLimit = params.limit ?? LISTINGS_DEFAULT_LIMIT;
    const limit = Math.min(
      LISTINGS_MAX_LIMIT,
      Math.max(1, Number.isFinite(rawLimit) ? Math.trunc(rawLimit) : LISTINGS_DEFAULT_LIMIT)
    );

    const cursorId =
      params.cursor !== undefined && params.cursor !== null && params.cursor !== ""
        ? Number(params.cursor)
        : null;
    const useCursor = cursorId !== null && Number.isFinite(cursorId);

    const page =
      !useCursor && params.page !== undefined && params.page !== null && Number.isFinite(params.page)
        ? Math.max(1, Math.trunc(params.page))
        : null;

    const offset = page !== null ? (page - 1) * limit : 0;

    const query = `
      query ListListingsPaginated(
        $limit: Int!
        $offset: Int!
        $cursorId: Int
        $useCursor: Boolean!
      ) {
        ticket_listings(
          where: { id: { _lt: $cursorId } }
          order_by: { id: desc }
          limit: $limit
          offset: $offset
        ) @include(if: $useCursor) {
          id
          owner_id
          title
          description
          price
          status
          created_at
          updated_at
        }
        ticket_listings_aggregate {
          aggregate {
            count
          }
        }
      }
    `;

    // Hasura cannot conditionally apply `where`/`offset` per branch, so build
    // the document matching the chosen pagination mode.
    const cursorQuery = `
      query ListListingsByCursor($limit: Int!, $cursorId: Int!) {
        ticket_listings(
          where: { id: { _lt: $cursorId } }
          order_by: { id: desc }
          limit: $limit
        ) {
          id
          owner_id
          title
          description
          price
          status
          created_at
          updated_at
        }
        ticket_listings_aggregate {
          aggregate {
            count
          }
        }
      }
    `;

    const offsetQuery = `
      query ListListingsByOffset($limit: Int!, $offset: Int!) {
        ticket_listings(order_by: { id: desc }, limit: $limit, offset: $offset) {
          id
          owner_id
          title
          description
          price
          status
          created_at
          updated_at
        }
        ticket_listings_aggregate {
          aggregate {
            count
          }
        }
      }
    `;

    void query;

    const requestId = options.requestId ?? getRequestId();
    let data: ListingPageQueryResult;
    try {
      if (useCursor) {
        data = await hasuraClient.request<ListingPageQueryResult>(
          cursorQuery,
          { limit: limit + 1, cursorId },
          { requestId }
        );
      } else {
        data = await hasuraClient.request<ListingPageQueryResult>(
          offsetQuery,
          { limit: limit + 1, offset },
          { requestId }
        );
      }
    } catch {
      throw new Error(
        `Failed to fetch listings from Hasura (requestId=${requestId ?? "unknown"})`
      );
    }

    const rows = data.ticket_listings ?? [];
    const hasMore = rows.length > limit;
    const listings = hasMore ? rows.slice(0, limit) : rows;
    const last = listings[listings.length - 1];
    const nextCursor = hasMore && last ? String(last.id) : null;
    const total = data.ticket_listings_aggregate?.aggregate?.count ?? null;

    return {
      listings,
      pagination: {
        limit,
        hasMore,
        nextCursor,
        page,
        total,
      },
    };
  }

  /**
   * Delete only the caller's ticket listing. PostgreSQL's BEFORE DELETE trigger
   * is the authoritative guard, so direct Hasura mutations and concurrent
   * escrow/dispute inserts cannot bypass the history/dependent-record checks.
   */
  static async deleteTicketListing(id: number, ownerId: string): Promise<boolean> {
    const mutation = `
      mutation DeleteTicketListing($id: Int!, $ownerId: String!) {
        delete_ticket_listings(
          where: { id: { _eq: $id }, owner_id: { _eq: $ownerId } }
        ) {
          affected_rows
          returning { id }
        }
      }
    `;

    try {
      // Transient failures are retried with backoff by the transport layer;
      // business-rule rejections (LISTING_DELETE_BLOCKED) are not retried.
      const data = await hasuraClient.request<ListingDeleteResult>(mutation, { id, ownerId });
      return (data.delete_ticket_listings?.affected_rows ?? 0) > 0;
    } catch (error) {
      const detail = error instanceof Error ? error.message : "";
      if (detail.includes("LISTING_DELETE_BLOCKED")) {
        const message = detail.includes("dispute")
          ? "This listing cannot be deleted because a dispute references it. Resolve the dispute and retain its history."
          : "This listing cannot be deleted because an escrow references it. Complete or resolve the escrow and retain its history.";
        throw new AppError(409, "LISTING_DELETE_BLOCKED", message);
      }
      throw new Error("Failed to delete listing from Hasura after retries");
    }
  }
}
