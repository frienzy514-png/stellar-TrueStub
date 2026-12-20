/**
 * Lightweight in-process metrics module for the backend.
 *
 * Exporter / endpoint approach
 * ----------------------------
 * Metrics are kept in memory as plain counters and histograms. They can be
 * rendered in Prometheus text exposition format via `renderMetrics()` and
 * served from a dedicated endpoint (e.g. `GET /metrics`) or scraped by a
 * Prometheus exporter. Because the registry is process-local, each backend
 * instance exposes its own metrics; aggregate them at scrape time (Prometheus
 * does this automatically when scraping multiple targets).
 *
 * Usage:
 *   import { metrics } from '../lib/metrics';
 *   metrics.webhookAccepted.inc();
 *   const end = metrics.webhookProcessingLatency.startTimer();
 *   // ... process webhook ...
 *   end();
 */

export interface Counter {
  inc(value?: number): void;
  get(): number;
  reset(): void;
}

export interface Histogram {
  observe(value: number): void;
  startTimer(): () => number;
  get(): HistogramSnapshot;
  reset(): void;
}

export interface HistogramSnapshot {
  count: number;
  sum: number;
  buckets: Array<{ le: number; count: number }>;
}

export interface MetricDefinition {
  name: string;
  help: string;
  type: 'counter' | 'histogram';
}

const DEFAULT_BUCKETS = [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5, 10];

class InMemoryCounter implements Counter {
  private value = 0;

  constructor(
    public readonly name: string,
    public readonly help: string,
  ) {}

  inc(value = 1): void {
    if (value < 0) {
      throw new Error(`Counter ${this.name} cannot be decremented`);
    }
    this.value += value;
  }

  get(): number {
    return this.value;
  }

  reset(): void {
    this.value = 0;
  }
}

class InMemoryHistogram implements Histogram {
  private count = 0;
  private sum = 0;
  private bucketCounts: number[];
  private readonly buckets: number[];

  constructor(
    public readonly name: string,
    public readonly help: string,
    buckets: number[] = DEFAULT_BUCKETS,
  ) {
    this.buckets = [...buckets].sort((a, b) => a - b);
    this.bucketCounts = new Array(this.buckets.length).fill(0);
  }

  observe(value: number): void {
    this.count += 1;
    this.sum += value;
    for (let i = 0; i < this.buckets.length; i += 1) {
      if (value <= this.buckets[i]) {
        this.bucketCounts[i] += 1;
      }
    }
  }

  startTimer(): () => number {
    const start = process.hrtime.bigint();
    return () => {
      const elapsedSeconds = Number(process.hrtime.bigint() - start) / 1e9;
      this.observe(elapsedSeconds);
      return elapsedSeconds;
    };
  }

  get(): HistogramSnapshot {
    return {
      count: this.count,
      sum: this.sum,
      buckets: this.buckets.map((le, i) => ({ le, count: this.bucketCounts[i] })),
    };
  }

  reset(): void {
    this.count = 0;
    this.sum = 0;
    this.bucketCounts = new Array(this.buckets.length).fill(0);
  }
}

export class MetricsRegistry {
  private readonly counters = new Map<string, InMemoryCounter>();
  private readonly histograms = new Map<string, InMemoryHistogram>();

  createCounter(name: string, help: string): Counter {
    const existing = this.counters.get(name);
    if (existing) {
      return existing;
    }
    const counter = new InMemoryCounter(name, help);
    this.counters.set(name, counter);
    return counter;
  }

  createHistogram(name: string, help: string, buckets?: number[]): Histogram {
    const existing = this.histograms.get(name);
    if (existing) {
      return existing;
    }
    const histogram = new InMemoryHistogram(name, help, buckets);
    this.histograms.set(name, histogram);
    return histogram;
  }

  definitions(): MetricDefinition[] {
    const defs: MetricDefinition[] = [];
    for (const c of this.counters.values()) {
      defs.push({ name: c.name, help: c.help, type: 'counter' });
    }
    for (const h of this.histograms.values()) {
      defs.push({ name: h.name, help: h.help, type: 'histogram' });
    }
    return defs;
  }

  /**
   * Render all registered metrics in Prometheus text exposition format.
   * Serve this from `GET /metrics` (or a dedicated exporter) to allow scraping.
   */
  render(): string {
    const lines: string[] = [];

    for (const c of this.counters.values()) {
      lines.push(`# HELP ${c.name} ${c.help}`);
      lines.push(`# TYPE ${c.name} counter`);
      lines.push(`${c.name} ${c.get()}`);
    }

    for (const h of this.histograms.values()) {
      const snapshot = h.get();
      lines.push(`# HELP ${h.name} ${h.help}`);
      lines.push(`# TYPE ${h.name} histogram`);
      for (const bucket of snapshot.buckets) {
        lines.push(`${h.name}_bucket{le="${bucket.le}"} ${bucket.count}`);
      }
      lines.push(`${h.name}_bucket{le="+Inf"} ${snapshot.count}`);
      lines.push(`${h.name}_sum ${snapshot.sum}`);
      lines.push(`${h.name}_count ${snapshot.count}`);
    }

    return `${lines.join('\n')}\n`;
  }

  reset(): void {
    for (const c of this.counters.values()) {
      c.reset();
    }
    for (const h of this.histograms.values()) {
      h.reset();
    }
  }
}

export const registry = new MetricsRegistry();

export const metrics = {
  webhookAccepted: registry.createCounter(
    'webhook_accepted_total',
    'Total number of webhooks accepted for processing',
  ),
  webhookDuplicate: registry.createCounter(
    'webhook_duplicate_total',
    'Total number of duplicate webhooks detected and skipped',
  ),
  webhookInvalid: registry.createCounter(
    'webhook_invalid_total',
    'Total number of invalid webhook requests rejected',
  ),
  webhookFailed: registry.createCounter(
    'webhook_failed_total',
    'Total number of webhooks that failed during processing',
  ),
  webhookProcessingLatency: registry.createHistogram(
    'webhook_processing_latency_seconds',
    'Latency of webhook processing in seconds',
  ),
};

export function renderMetrics(): string {
  return registry.render();
}
/**
 * Convenience wrapper around the webhook metrics, used by `routes/webhooks.ts`
 * (#879). Latency is accepted in milliseconds and recorded in seconds to match
 * the `webhook_processing_latency_seconds` histogram.
 */
export const webhookMetrics = {
  incAccepted(): void {
    metrics.webhookAccepted.inc();
  },
  incDuplicate(): void {
    metrics.webhookDuplicate.inc();
  },
  incInvalid(): void {
    metrics.webhookInvalid.inc();
  },
  incFailed(): void {
    metrics.webhookFailed.inc();
  },
  observeProcessingLatency(ms: number): void {
    metrics.webhookProcessingLatency.observe(Math.max(0, ms) / 1000);
  },
};
