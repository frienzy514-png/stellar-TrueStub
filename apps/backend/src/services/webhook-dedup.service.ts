import { createHash } from 'crypto';
import { metrics } from '../utils/metrics';

export interface DedupRecord {
  key: string;
  firstSeenAt: number;
  expiresAt: number;
}

export interface DedupResult {
  duplicate: boolean;
  key: string;
}

export interface WebhookDedupOptions {
  /** Time-to-live for dedup entries in milliseconds. Defaults to 24 hours. */
  ttlMs?: number;
  /** Maximum number of entries to retain before evicting oldest. Defaults to 10000. */
  maxEntries?: number;
  /** Injectable clock for testing. */
  now?: () => number;
}

const DEFAULT_TTL_MS = 24 * 60 * 60 * 1000;
const DEFAULT_MAX_ENTRIES = 10000;

/**
 * In-memory webhook deduplication service.
 *
 * Deduplicates webhook deliveries using a stable key derived from the
 * provider, event id (when available) and a hash of the payload. Entries
 * expire after a configurable TTL and the store is bounded to avoid
 * unbounded memory growth.
 */
export class WebhookDedupService {
  private readonly ttlMs: number;
  private readonly maxEntries: number;
  private readonly now: () => number;
  private readonly store = new Map<string, DedupRecord>();

  constructor(options: WebhookDedupOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_TTL_MS;
    this.maxEntries = options.maxEntries ?? DEFAULT_MAX_ENTRIES;
    this.now = options.now ?? (() => Date.now());
  }

  /**
   * Build a deterministic dedup key for a webhook delivery.
   */
  buildKey(provider: string, eventId: string | undefined, payload: unknown): string {
    const payloadHash = this.hashPayload(payload);
    const idPart = eventId && eventId.trim().length > 0 ? eventId.trim() : payloadHash;
    return `${provider}:${idPart}:${payloadHash}`;
  }

  /**
   * Check whether a delivery has already been seen. If not, record it.
   * Increments the duplicate counter metric when a duplicate is detected.
   */
  checkAndRecord(provider: string, eventId: string | undefined, payload: unknown): DedupResult {
    const key = this.buildKey(provider, eventId, payload);
    const timestamp = this.now();

    this.evictExpired(timestamp);

    const existing = this.store.get(key);
    if (existing && existing.expiresAt > timestamp) {
      metrics.webhookDuplicatesTotal.inc({ provider });
      metrics.webhookDedupChecksTotal.inc({ provider, result: 'duplicate' });
      return { duplicate: true, key };
    }

    metrics.webhookDedupChecksTotal.inc({ provider, result: 'unique' });

    if (this.store.size >= this.maxEntries) {
      this.evictOldest();
    }

    this.store.set(key, {
      key,
      firstSeenAt: timestamp,
      expiresAt: timestamp + this.ttlMs,
    });

    metrics.webhookDedupStoreSize.set(this.store.size);

    return { duplicate: false, key };
  }

  /**
   * Returns true if the key is currently recorded and unexpired.
   */
  isDuplicate(key: string): boolean {
    const timestamp = this.now();
    const existing = this.store.get(key);
    if (!existing) {
      return false;
    }
    if (existing.expiresAt <= timestamp) {
      this.store.delete(key);
      return false;
    }
    return true;
  }

  /**
   * Remove all expired entries. Returns the number of entries removed.
   */
  evictExpired(timestamp: number = this.now()): number {
    let removed = 0;
    for (const [key, record] of this.store.entries()) {
      if (record.expiresAt <= timestamp) {
        this.store.delete(key);
        removed += 1;
      }
    }
    if (removed > 0) {
      metrics.webhookDedupEvictionsTotal.inc({ reason: 'expired' }, removed);
      metrics.webhookDedupStoreSize.set(this.store.size);
    }
    return removed;
  }

  /**
   * Evict the oldest entry to make room for a new one.
   */
  private evictOldest(): void {
    let oldestKey: string | undefined;
    let oldestTime = Infinity;
    for (const [key, record] of this.store.entries()) {
      if (record.firstSeenAt < oldestTime) {
        oldestTime = record.firstSeenAt;
        oldestKey = key;
      }
    }
    if (oldestKey !== undefined) {
      this.store.delete(oldestKey);
      metrics.webhookDedupEvictionsTotal.inc({ reason: 'capacity' });
    }
  }

  /**
   * Clear all entries. Primarily useful for tests.
   */
  clear(): void {
    this.store.clear();
    metrics.webhookDedupStoreSize.set(0);
  }

  /**
   * Current number of stored entries.
   */
  size(): number {
    return this.store.size;
  }

  private hashPayload(payload: unknown): string {
    let serialized: string;
    if (typeof payload === 'string') {
      serialized = payload;
    } else {
      try {
        serialized = JSON.stringify(payload ?? null);
      } catch {
        serialized = String(payload);
      }
    }
    return createHash('sha256').update(serialized).digest('hex');
  }
}

export const webhookDedupService = new WebhookDedupService();