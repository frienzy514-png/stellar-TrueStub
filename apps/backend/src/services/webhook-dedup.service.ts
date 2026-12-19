import { createHash } from 'crypto';
import { logger } from '../utils/logger';

/**
 * Structured outcome of a webhook deduplication claim attempt.
 */
export type WebhookDedupOutcome = 'accepted' | 'duplicate' | 'failed';

export interface WebhookDedupClaimResult {
  /** Whether this caller is the first to claim the event (true) or it was already seen (false). */
  claimed: boolean;
  /** Structured outcome for logging/route handling. */
  outcome: WebhookDedupOutcome;
  /** Non-sensitive identifier for the event (e.g. provider event id or a hash of the payload). */
  eventId: string;
  /** Correlation/request id propagated from the incoming request. */
  requestId?: string;
  /** Provider name, if known (non-sensitive). */
  provider?: string;
  /** Event type, if known (non-sensitive). */
  eventType?: string;
  /** Optional reason when outcome is 'failed'. */
  reason?: string;
}

export interface WebhookDedupClaimOptions {
  /** Provider name (e.g. 'stripe', 'github'). Non-sensitive. */
  provider?: string;
  /** Provider event id, if available. Non-sensitive. */
  eventId?: string;
  /** Event type, if available. Non-sensitive. */
  eventType?: string;
  /** Correlation/request id for structured logging. */
  requestId?: string;
  /** TTL in milliseconds for the dedup key. Defaults to 24h. */
  ttlMs?: number;
}

export interface WebhookDedupStore {
  /**
   * Atomically set the key if it does not exist.
   * Returns true if the key was newly set (claimed), false if it already existed.
   */
  setIfNotExists(key: string, value: string, ttlMs: number): Promise<boolean>;
  /** Optional cleanup for tests. */
  delete?(key: string): Promise<void>;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const KEY_PREFIX = 'webhook:dedup:';

/**
 * In-memory store used as a safe default when no external store is configured.
 * Suitable for single-instance deployments and tests.
 */
export class InMemoryWebhookDedupStore implements WebhookDedupStore {
  private readonly entries = new Map<string, { value: string; expiresAt: number }>();

  async setIfNotExists(key: string, value: string, ttlMs: number): Promise<boolean> {
    const now = Date.now();
    const existing = this.entries.get(key);
    if (existing && existing.expiresAt > now) {
      return false;
    }
    this.entries.set(key, { value, expiresAt: now + ttlMs });
    return true;
  }

  async delete(key: string): Promise<void> {
    this.entries.delete(key);
  }

  /** Test helper to clear all entries. */
  clear(): void {
    this.entries.clear();
  }
}

/**
 * Derives a stable, non-sensitive event identifier from the raw payload.
 * Uses a SHA-256 hash so no payload contents or secrets are exposed in logs.
 */
export function deriveEventIdFromPayload(rawPayload: string | Buffer): string {
  const hash = createHash('sha256')
    .update(typeof rawPayload === 'string' ? rawPayload : rawPayload)
    .digest('hex');
  return `sha256:${hash.slice(0, 32)}`;
}

/**
 * Builds the dedup key from provider and event identifier.
 */
export function buildDedupKey(provider: string | undefined, eventId: string): string {
  const normalizedProvider = (provider ?? 'unknown').toLowerCase();
  return `${KEY_PREFIX}${normalizedProvider}:${eventId}`;
}

/**
 * Service responsible for detecting duplicate webhook deliveries and emitting
 * structured outcome logs for observability.
 */
export class WebhookDedupService {
  private readonly store: WebhookDedupStore;

  constructor(store: WebhookDedupStore = new InMemoryWebhookDedupStore()) {
    this.store = store;
  }

  /**
   * Attempts to claim a webhook event for processing.
   *
   * Emits a structured log line describing the outcome (accepted, duplicate, or failed)
   * including correlation/request id and non-sensitive event identifiers. Secrets and
   * signatures are never logged.
   */
  async claim(
    rawPayload: string | Buffer,
    options: WebhookDedupClaimOptions = {},
  ): Promise<WebhookDedupClaimResult> {
    const requestId = options.requestId;
    const provider = options.provider;
    const eventType = options.eventType;
    const eventId = options.eventId ?? deriveEventIdFromPayload(rawPayload);
    const ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;

    const logContext = {
      requestId,
      provider,
      eventType,
      eventId,
    };

    try {
      const key = buildDedupKey(provider, eventId);
      const claimed = await this.store.setIfNotExists(key, eventId, ttlMs);

      if (claimed) {
        logger.info('webhook.dedup.claim', {
          ...logContext,
          outcome: 'accepted',
        });
        return {
          claimed: true,
          outcome: 'accepted',
          eventId,
          requestId,
          provider,
          eventType,
        };
      }

      logger.info('webhook.dedup.claim', {
        ...logContext,
        outcome: 'duplicate',
      });
      return {
        claimed: false,
        outcome: 'duplicate',
        eventId,
        requestId,
        provider,
        eventType,
      };
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown_error';
      logger.error('webhook.dedup.claim', {
        ...logContext,
        outcome: 'failed',
        reason,
      });
      return {
        claimed: false,
        outcome: 'failed',
        eventId,
        requestId,
        provider,
        eventType,
        reason,
      };
    }
  }

  /**
   * Convenience helper to release a claim (e.g. when processing fails and a retry
   * should be allowed). Emits a structured log for observability.
   */
  async release(
    eventId: string,
    options: Pick<WebhookDedupClaimOptions, 'provider' | 'requestId' | 'eventType'> = {},
  ): Promise<void> {
    const key = buildDedupKey(options.provider, eventId);
    try {
      if (this.store.delete) {
        await this.store.delete(key);
      }
      logger.info('webhook.dedup.release', {
        requestId: options.requestId,
        provider: options.provider,
        eventType: options.eventType,
        eventId,
        outcome: 'released',
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : 'unknown_error';
      logger.error('webhook.dedup.release', {
        requestId: options.requestId,
        provider: options.provider,
        eventType: options.eventType,
        eventId,
        outcome: 'failed',
        reason,
      });
    }
  }
}

export const webhookDedupService = new WebhookDedupService();