import { Router, Request, Response } from "express";
import { createHmac, timingSafeEqual } from "crypto";
import { env } from "../config/env";
import { logger } from "../lib/logger";
import { Sentry } from "../lib/sentry";
import { NotificationService } from "../services/notification.service";
import { HasuraService } from "../services/hasura.service";
import { webhookIpAllowlist } from "../middleware/webhookIpAllowlist";
import { registerRoute } from "../lib/openapi";
import { webhookMetrics } from "../lib/metrics";

/**
 * Trustless Work escrow-status webhook — the single authoritative code path
 * for updating `escrow_transactions.status` (#233).
 *
 * Every request must carry a valid HMAC-SHA256 signature of the raw body,
 * keyed with TRUSTLESS_WORK_WEBHOOK_SECRET. apps/frontend's
 * `/webhooks/escrow-status` route is a pass-through that forwards the signed
 * payload here unchanged; nothing else writes escrow status.
 */
export const webhookRouter = Router();

/**
 * Out-of-app notification adapter. Kept as a narrow interface because
 * notification delivery is a best-effort side effect of the webhook; the
 * authoritative work is the Postgres status write above it.
 */
interface EscrowStatusNotifier {
  notifyEscrowStatusChange(payload: {
    escrowId: string;
    contractId: string;
    engagementId: string;
    status: string;
    amount?: unknown;
    currency?: unknown;
    recipientEmail?: unknown;
    recipientName?: unknown;
    recipientPushToken?: unknown;
    role?: unknown;
  }): Promise<unknown>;
}

const escrowStatusNotifier = NotificationService as unknown as EscrowStatusNotifier;

/**
 * Trustless Work status → stored status.
 *
 * Source: Trustless Work's escrow API documentation for the escrow `status`
 * field (https://docs.trustlesswork.com — "Escrow Status" / escrow lifecycle).
 * The documented lifecycle values are: created, funded, active, completed,
 * released, disputed, resolved, cancelled, expired, refunded. We also accept
 * the common aliases Trustless Work has used in webhook payloads (pending,
 * in_progress, in_review, failed) so a legitimate delivery is never rejected
 * merely because it uses a synonym for a documented state.
 *
 * Anything not listed here is an intentional rejection: it is not a status
 * Trustless Work documents, so a 400 is the correct response (and is alerted
 * on below, since it likely signals a new upstream status we must map).
 */
export const STATUS_MAP: Record<string, string> = {
  // Documented lifecycle values.
  created: "pending",
  funded: "funded",
  active: "funded",
  completed: "completed",
  released: "released",
  disputed: "disputed",
  resolved: "resolved",
  cancelled: "cancelled",
  expired: "expired",
  refunded: "refunded",
  // Documented aliases / historical payload variants.
  pending: "pending",
  complete: "completed",
  in_progress: "funded",
  in_review: "disputed",
  failed: "cancelled",
};

/**
 * Replay/dedup protection (#326).
 *
 * HMAC verification proves a payload was signed by Trustless Work, but a
 * legitimately signed payload can still be delivered more than once — either
 * because Trustless Work retries a delivery it believes failed, or because an
 * attacker captures and replays a valid signed request. The status write is
 * naturally idempotent (it sets a fixed value), but the notification side
 * effect is not: replaying the same event would send the recipient a duplicate
 * notification.
 *
 * We therefore record processed event IDs in Postgres (table
 * `processed_webhook_events`, migration 010) and short-circuit any delivery
 * whose event ID has already been claimed. The unique primary key makes the
 * check atomic across backend instances; old rows are pruned by the scheduled
 * cleanup job below instead of an in-process eviction loop.
 */
export const PROCESSED_EVENT_TTL_MS = 24 * 60 * 60 * 1000; // 24h

let cleanupRunning = false;

/**
 * Deletes dedup rows older than the TTL. Returns the number of rows removed.
 * Failures are logged and swallowed: cleanup must never break webhook
 * processing.
 */
export async function cleanupProcessedWebhookEvents(
  retentionMs: number = PROCESSED_EVENT_TTL_MS
): Promise<number> {
  if (cleanupRunning) return 0;
  cleanupRunning = true;
  try {
    const cutoff = new Date(Date.now() - retentionMs).toISOString();
    const deleted = await HasuraService.deleteProcessedWebhookEventsBefore(cutoff);
    if (deleted > 0) {
      logger.info(
        { deleted, cutoff },
        "[webhook:escrow-status] Pruned old delivery dedup rows"
      );
    }
    return deleted;
  } catch (err) {
    logger.error({ err }, "[webhook:escrow-status] Dedup cleanup failed");
    return 0;
  } finally {
    cleanupRunning = false;
  }
}

/**
 * Starts the scheduled dedup cleanup (hourly by default). Returns the timer
 * so the caller can stop it during shutdown/tests.
 */
export function startProcessedWebhookEventCleanup(
  intervalMs: number = 60 * 60 * 1000
): NodeJS.Timeout {
  const timer = setInterval(() => {
    void cleanupProcessedWebhookEvents();
  }, intervalMs);
  // Never keep the process alive solely for cleanup.
  timer.unref();
  return timer;
}

/**
 * Derive a stable dedup key for a delivery. Prefer an explicit event ID from
 * the payload; fall back to a deterministic hash of the identifying fields so
 * identical replays still collapse to the same key.
 */
function getEventId(body: Record<string, unknown>, rawBody: Buffer): string {
  const explicit =
    body.eventId ?? body.event_id ?? body.id ?? body.deliveryId ?? body.delivery_id;
  if (typeof explicit === "string" && explicit) {
    return explicit;
  }
  return createHmac("sha256", "webhook-dedup").update(rawBody).digest("hex");
}

function getSignatureHeader(req: Request): string | undefined {
  const sig =
    req.headers["x-trustless-work-signature"] ||
    req.headers["x-webhook-signature"] ||
    req.headers["x-signature"];
  return typeof sig === "string" ? sig : Array.isArray(sig) ? sig[0] : undefined;
}

/**
 * Resolve a request/correlation ID for structured logging. Prefers an
 * upstream-provided correlation header, then the request ID attached by
 * request-context middleware, and finally a generated fallback.
 */
function getRequestId(req: Request): string {
  const header = req.headers["x-request-id"] || req.headers["x-correlation-id"];
  const fromHeader = Array.isArray(header) ? header[0] : header;
  if (typeof fromHeader === "string" && fromHeader) {
    return fromHeader;
  }
  const fromContext = (req as Request & { id?: unknown }).id;
  if (typeof fromContext === "string" && fromContext) {
    return fromContext;
  }
  return createHmac("sha256", "webhook-request-id")
    .update(`${Date.now()}-${Math.random()}`)
    .digest("hex")
    .slice(0, 16);
}

type WebhookOutcome =
  | "accepted"
  | "duplicate"
  | "invalid_signature"
  | "failed";

interface WebhookOutcomeContext {
  requestId: string;
  eventId?: string;
  deliveryId?: string;
  contractId?: string;
  engagementId?: string;
  status?: string;
  normalizedStatus?: string;
  reason?: string;
  step?: string;
}

/**
 * Emit a single, consistent structured log event for every webhook outcome.
 * Only non-sensitive identifiers are included — never signature headers,
 * secrets, or raw payloads (which may contain recipient PII).
 */
function logWebhookOutcome(outcome: WebhookOutcome, ctx: WebhookOutcomeContext): void {
  const fields = {
    webhook: "escrow-status",
    provider: "trustless-work",
    outcome,
    requestId: ctx.requestId,
    ...(ctx.eventId ? { eventId: ctx.eventId } : {}),
    ...(ctx.deliveryId ? { deliveryId: ctx.deliveryId } : {}),
    ...(ctx.contractId ? { contractId: ctx.contractId } : {}),
    ...(ctx.engagementId ? { engagementId: ctx.engagementId } : {}),
    ...(ctx.status ? { status: ctx.status } : {}),
    ...(ctx.normalizedStatus ? { normalizedStatus: ctx.normalizedStatus } : {}),
    ...(ctx.reason ? { reason: ctx.reason } : {}),
    ...(ctx.step ? { step: ctx.step } : {}),
  };
  if (outcome === "accepted" || outcome === "duplicate") {
    logger.info(fields, `[webhook:escrow-status] outcome=${outcome}`);
  } else {
    logger.warn(fields, `[webhook:escrow-status] outcome=${outcome}`);
  }
}

function getDeliveryId(body: Record<string, unknown>): string | undefined {
  const explicit = body.deliveryId ?? body.delivery_id;
  return typeof explicit === "string" && explicit ? explicit : undefined;
}

function normalizeSignature(sig: string): string {
  return sig.startsWith("sha256=") ? sig.slice(7) : sig;
}

function verifySignature(rawBody: Buffer, signature: string, secret: string): boolean {
  try {
    const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
    const actual = normalizeSignature(signature);
    const expectedBuf = Buffer.from(expected, "utf8");
    const actualBuf = Buffer.from(actual, "utf8");
    if (expectedBuf.length !== actualBuf.length) {
      return false;
    }
    return timingSafeEqual(expectedBuf, actualBuf);
  } catch {
    return false;
  }
}

/**
 * Returns the list of currently active signing secrets (primary first, then
 * the optional secondary used during zero-downtime rotation). Empty entries
 * are filtered out.
 */
export function getActiveWebhookSecrets(): string[] {
  const secrets = [
    env.TRUSTLESS_WORK_WEBHOOK_SECRET,
    env.TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY,
  ].filter((s): s is string => typeof s === "string" && s.length > 0);
  return secrets;
}

/**
 * Verifies a signature against any of the active secrets. Succeeds if at
 * least one secret produces a matching HMAC-SHA256 digest.
 */
export function verifySignatureAgainstSecrets(
  rawBody: Buffer,
  signature: string,
  secrets: string[]
): boolean {
  for (const secret of secrets) {
    if (verifySignature(rawBody, signature, secret)) {
      return true;
    }
  }
  return false;
}

/**
 * Surface a retryable delivery failure to the on-call channel immediately.
 *
 * Trustless Work retries a 5xx response, but this integration does not receive
 * a separate "retries exhausted" callback. Capturing each retryable failure
 * gives the on-call alert time to repair the write path before that happens.
 * Do not attach the request body: it can contain recipient PII.
 */
function captureDeliveryFailure(
  err: unknown,
  contractId?: string,
  step?: string,
  engagementId?: string
): void {
  Sentry.captureException(err, {
    tags: {
      alert: "webhook.delivery_failure",
      webhook: "escrow-status",
      retryable: "true",
      ...(step ? { step } : {}),
      ...(contractId ? { contractId } : {}),
      ...(engagementId ? { engagementId } : {}),
    },
    ...(contractId || engagementId
      ? { extra: { ...(contractId ? { contractId } : {}), ...(engagementId ? { engagementId } : {}) } }
      : {}),
  });
}

// Optional defense-in-depth source-IP allowlist (#532). No-op unless
// TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS is set; HMAC below is always enforced.
const escrowStatusIpAllowlist = webhookIpAllowlist(
  () => env.TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS,
  "escrow-status"
);

registerRoute({
  method: "post",
  path: "/webhooks/escrow-status",
  tags: ["Webhooks"],
  summary: "Trustless Work escrow-status webhook",
  description:
    "Authoritative code path for updating escrow_transactions.status. " +
    "Every request must carry a valid HMAC-SHA256 signature of the raw request body, " +
    "keyed with TRUSTLESS_WORK_WEBHOOK_SECRET. When TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS " +
    "is configured, the source IP must also be in that allowlist. Deliveries are " +
    "deduplicated by event ID so replays are acknowledged without repeating side effects.",
  security: [{ webhookSignature: [] }],
  parameters: [
    {
      name: "x-trustless-work-signature",
      in: "header",
      required: true,
      description:
        "Hex-encoded HMAC-SHA256 of the raw request body (an optional `sha256=` prefix is accepted). " +
        "`x-webhook-signature` and `x-signature` are accepted as aliases.",
      schema: { type: "string" },
    },
  ],
  requestBody: {
    required: true,
    content: {
      "application/json": {
        schema: {
          type: "object",
          required: ["contractId", "status"],
          properties: {
            eventId: { type: "string", description: "Optional explicit delivery/event ID used for dedup." },
            contractId: { type: "string", description: "Escrow contract identifier." },
            engagementId: { type: "string", description: "Engagement identifier (defaults to contractId)." },
            status: {
              type: "string",
              description: "Trustless Work escrow status (e.g. created, funded, active, completed, released, disputed, resolved, cancelled, expired, refunded).",
            },
            amount: {},
            currency: {},
            recipientEmail: { type: "string" },
            recipientName: { type: "string" },
            recipientPushToken: { type: "string" },
            role: { type: "string" },
          },
        },
      },
    },
  },
  responses: {
    "200": {
      description: "Escrow status synced (or duplicate delivery acknowledged).",
      content: {
        "application/json": {
          schema: {
            type: "object",
            properties: {
              success: { type: "boolean" },
              duplicate: { type: "boolean" },
              contractId: { type: "string" },
              engagementId: { type: "string" },
              status: { type: "string" },
              rowsUpdated: { type: "integer" },
              notifications: {},
            },
          },
        },
      },
    },
    "400": {
      description: "Malformed request: missing JSON body, missing contractId/status, or unmapped status value.",
      content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
    },
    "401": {
      description: "Missing or invalid webhook signature.",
      content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
    },
    "500": {
      description: "Webhook secret not configured, or a retryable failure while syncing escrow status / recording dedup.",
      content: { "application/json": { schema: { $ref: "#/components/schemas/ErrorResponse" } } },
    },
  },
});

webhookRouter.post("/escrow-status", escrowStatusIpAllowlist, async (req: Request, res: Response) => {
  const startedAt = Date.now();
  const recordLatency = (): void => {
    webhookMetrics.observeProcessingLatency(Date.now() - startedAt);
  };
  const requestId = getRequestId(req);
  const activeSecrets = getActiveWebhookSecrets();
  if (activeSecrets.length === 0) {
    logger.error(
      { webhook: "escrow-status", provider: "trustless-work", requestId },
      "[webhook:escrow-status] TRUSTLESS_WORK_WEBHOOK_SECRET is not configured"
    );
    logWebhookOutcome("failed", {
      requestId,
      reason: "secret_not_configured",
      step: "config.secret_missing",
    });
    captureDeliveryFailure(
      new Error("TRUSTLESS_WORK_WEBHOOK_SECRET is not configured"),
      undefined,
      "config.secret_missing"
    );
    webhookMetrics.incFailed();
    recordLatency();
    return res.status(500).json({ error: "Webhook secret is not configured" });
  }

  const signature = getSignatureHeader(req);
  if (!signature) {
    logWebhookOutcome("invalid_signature", {
      requestId,
      reason: "missing_signature_header",
    });
    webhookMetrics.incInvalid();
    recordLatency();
    return res.status(401).json({ error: "Missing webhook signature header" });
  }

  if (!req.rawBody) {
    logWebhookOutcome("failed", {
      requestId,
      reason: "missing_raw_body",
    });
    webhookMetrics.incInvalid();
    recordLatency();
    return res.status(400).json({ error: "Expected a JSON request body" });
  }

  if (!verifySignatureAgainstSecrets(req.rawBody, signature, activeSecrets)) {
    logWebhookOutcome("invalid_signature", {
      requestId,
      reason: "signature_mismatch",
    });
    webhookMetrics.incInvalid();
    recordLatency();
    return res.status(401).json({ error: "Invalid webhook signature" });
  }

  const body = (req.body || {}) as Record<string, unknown>;
  const deliveryId = getDeliveryId(body);
  const {
    contractId,
    engagementId,
    status,
    amount,
    currency,
    recipientEmail,
    recipientName,
    recipientPushToken,
    role,
  } = body as {
    contractId?: unknown;
    engagementId?: unknown;
    status?: unknown;
    amount?: unknown;
    currency?: unknown;
    recipientEmail?: unknown;
    recipientName?: unknown;
    recipientPushToken?: unknown;
    role?: unknown;
  };

  // escrow_transactions is keyed by contract_id — engagementId alone can't
  // identify the row to update.
  if (typeof contractId !== "string" || !contractId || typeof status !== "string" || !status) {
    logWebhookOutcome("failed", {
      requestId,
      deliveryId,
      reason: "missing_contract_or_status",
    });
    webhookMetrics.incInvalid();
    recordLatency();
    return res.status(400).json({ error: "Missing contractId or status" });
  }

  const normalizedStatus = STATUS_MAP[status.toLowerCase()];
  if (!normalizedStatus) {
    logger.warn(
      { webhook: "escrow-status", provider: "trustless-work", requestId, status },
      "[webhook:escrow-status] Unknown status received"
    );
    logWebhookOutcome("failed", {
      requestId,
      deliveryId,
      contractId,
      status,
      reason: "unknown_status",
    });
    // A 400 here almost always means Trustless Work introduced a status value
    // we do not map yet — an integration gap, not a malformed request. Alert
    // on it distinctly from generic delivery failures so it is visible rather
    // than buried in logs (#410).
    Sentry.captureMessage("[webhook:escrow-status] Unmapped escrow status received", {
      level: "warning",
      tags: {
        alert: "webhook.unmapped_status",
        webhook: "escrow-status",
      },
      extra: { status },
    });
    webhookMetrics.incInvalid();
    recordLatency();
    return res.status(400).json({ error: `Unknown status: ${status}` });
  }

  // Stable dedup key for this delivery. Claimed atomically in Postgres after
  // the status write below, so a replay is acknowledged without repeating the
  // notification side effect.
  const eventId = getEventId(body, req.rawBody);

  const resolvedEngagementId =
    typeof engagementId === "string" && engagementId ? engagementId : contractId;

  // Enrich every Sentry event from this request with the business identifiers
  // so a failure is traceable to the specific escrow/contract (#323).
  Sentry.setTag("webhook", "escrow-status");
  Sentry.setTag("contractId", contractId);
  Sentry.setTag("engagementId", resolvedEngagementId);
  Sentry.setContext("escrow", {
    contractId,
    engagementId: resolvedEngagementId,
    status,
    normalizedStatus,
  });

  let rowsUpdated: number;
  try {
    ({ affected_rows: rowsUpdated } = await HasuraService.updateEscrowStatus(
      contractId,
      normalizedStatus
    ));
  } catch (err) {
    // Non-2xx so Trustless Work retries the delivery.
    logger.error(
      { err, contractId, eventId, deliveryId, requestId },
      "[webhook:escrow-status] Failed to update escrow status"
    );
    logWebhookOutcome("failed", {
      requestId,
      eventId,
      deliveryId,
      contractId,
      engagementId: resolvedEngagementId,
      status,
      normalizedStatus,
      reason: "escrow_status_update_failed",
      step: "escrow_status.update",
    });
    captureDeliveryFailure(err, contractId, "escrow_status.update", resolvedEngagementId);
    webhookMetrics.incFailed();
    recordLatency();
    return res.status(500).json({ error: "Failed to sync escrow status" });
  }

  // Claim the event before the notification side effect so a concurrent or
  // replayed delivery cannot send a duplicate notification. The unique key in
  // `processed_webhook_events` is the cross-instance guard (#518).
  let firstDelivery: boolean;
  try {
    firstDelivery = await HasuraService.claimProcessedWebhookEvent(
      eventId,
      new Date().toISOString()
    );
  } catch (err) {
    // Non-2xx so Trustless Work retries; the status write is idempotent.
    logger.error(
      { err, contractId, eventId, deliveryId, requestId },
      "[webhook:escrow-status] Failed to record delivery dedup key"
    );
    logWebhookOutcome("failed", {
      requestId,
      eventId,
      deliveryId,
      contractId,
      engagementId: resolvedEngagementId,
      status,
      normalizedStatus,
      reason: "dedup_claim_failed",
      step: "escrow_status.dedup",
    });
    captureDeliveryFailure(err, contractId, "escrow_status.dedup", resolvedEngagementId);
    webhookMetrics.incFailed();
    recordLatency();
    return res.status(500).json({ error: "Failed to process webhook delivery" });
  }

  if (!firstDelivery) {
    logger.info(
      { contractId, eventId, deliveryId, requestId },
      "[webhook:escrow-status] Duplicate delivery ignored"
    );
    logWebhookOutcome("duplicate", {
      requestId,
      eventId,
      deliveryId,
      contractId,
      engagementId: resolvedEngagementId,
      status,
      normalizedStatus,
    });
    webhookMetrics.incDuplicate();
    recordLatency();
    return res.status(200).json({
      success: true,
      duplicate: true,
      contractId,
      status: normalizedStatus,
      rowsUpdated,
    });
  }

  // The status write is what matters; a notification failure must not make
  // Trustless Work retry (and re-apply) an update that already landed.
  let notifications: unknown = null;
  try {
    notifications = await escrowStatusNotifier.notifyEscrowStatusChange({
      escrowId: resolvedEngagementId,
      contractId,
      engagementId: resolvedEngagementId,
      status: normalizedStatus,
      amount,
      currency,
      recipientEmail,
      recipientName,
      recipientPushToken,
      role,
    });
  } catch (err) {
    logger.error(
      { err, contractId, eventId, deliveryId, requestId },
      "[webhook:escrow-status] Escrow status notification failed"
    );
    captureDeliveryFailure(err, contractId, "escrow_status.notify", resolvedEngagementId);
  }

  logger.info(
    {
      contractId,
      engagementId: resolvedEngagementId,
      status,
      normalizedStatus,
      rowsUpdated,
      eventId,
      deliveryId,
      requestId,
    },
    "[webhook:escrow-status] Escrow status synced"
  );
  logWebhookOutcome("accepted", {
    requestId,
    eventId,
    deliveryId,
    contractId,
    engagementId: resolvedEngagementId,
    status,
    normalizedStatus,
  });

  webhookMetrics.incAccepted();
  recordLatency();

  return res.status(200).json({
    success: true,
    contractId,
    engagementId: resolvedEngagementId,
    status: normalizedStatus,
    rowsUpdated,
    notifications,
  });
});
