import { Router } from "express";
import { registerRoute } from "../lib/openapi";
import { env } from "../config/env";
import { checkDisputeResolverBalance } from "../services/dispute-resolver-balance.service";
import { checkDeepHealth } from "../services/deep-health.service";
import { sampleInMemoryStoreSizes } from "../services/in-memory-store-monitor";
import { renderWebhookMetrics } from "../services/webhook-metrics.service";

export const healthRouter = Router();

registerRoute({
  method: "get",
  path: "/health",
  tags: ["Health"],
  summary: "Liveness check",
  description:
    "Unauthenticated liveness probe. Returns 200 when the process is running.",
  security: [],
  responses: {
    200: {
      description: "Service is alive",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["status", "service"],
            properties: {
              status: { type: "string", example: "ok" },
              service: { type: "string", example: "truestub-backend" },
            },
          },
        },
      },
    },
  },
});

healthRouter.get("/", (_req, res) => {
  res.json({ status: "ok", service: "truestub-backend" });
});

registerRoute({
  method: "get",
  path: "/health/deep",
  tags: ["Health"],
  summary: "Readiness check",
  description:
    "Unauthenticated dependency-aware readiness probe. Returns 200 when all dependencies are healthy and 503 when any dependency is down.",
  security: [],
  responses: {
    200: {
      description: "All dependencies healthy",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["status"],
            properties: {
              status: { type: "string", example: "ok" },
              checks: {
                type: "object",
                additionalProperties: true,
              },
            },
            additionalProperties: true,
          },
        },
      },
    },
    503: {
      description: "One or more dependencies are down",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["status"],
            properties: {
              status: { type: "string", example: "down" },
              checks: {
                type: "object",
                additionalProperties: true,
              },
            },
            additionalProperties: true,
          },
        },
      },
    },
  },
});

/** Dependency-aware readiness check for monitoring; / remains liveness-only. */
healthRouter.get("/deep", async (_req, res) => {
  const result = await checkDeepHealth();
  const webhookVerificationConfigured = Boolean(
    env.TRUSTLESS_WORK_WEBHOOK_SECRET &&
      env.TRUSTLESS_WORK_WEBHOOK_SECRET.trim().length > 0
  );
  res.status(result.status === "down" ? 503 : 200).json({
    ...result,
    webhookVerification: {
      configured: webhookVerificationConfigured,
      status: webhookVerificationConfigured ? "configured" : "unconfigured",
    },
  });
});

registerRoute({
  method: "get",
  path: "/health/dispute-resolver-balance",
  tags: ["Health"],
  summary: "Dispute resolver balance check",
  description:
    "Unauthenticated check of the dispute resolver account balance against a configured threshold.",
  security: [],
  responses: {
    200: {
      description: "Current balance and threshold",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["status", "balance", "threshold"],
            properties: {
              status: { type: "string", enum: ["ok", "low"] },
              balance: { type: "string" },
              threshold: { type: "string" },
            },
          },
        },
      },
    },
    500: {
      description: "Balance could not be determined",
      content: {
        "application/json": {
          schema: {
            type: "object",
            required: ["status", "message"],
            properties: {
              status: { type: "string", example: "error" },
              message: { type: "string" },
            },
          },
        },
      },
    },
  },
});

healthRouter.get("/dispute-resolver-balance", async (_req, res) => {
  try {
    const result = await checkDisputeResolverBalance();
    res.json({
      status: result.low ? "low" : "ok",
      balance: result.balance,
      threshold: result.threshold,
    });
  } catch (err) {
    res.status(500).json({
      status: "error",
      message: err instanceof Error ? err.message : "unknown error",
    });
  }
});

registerRoute({
  method: "get",
  path: "/health/stores",
  tags: ["Health"],
  summary: "In-memory store size report",
  description:
    "Unauthenticated report of current entry counts for every tracked in-process store.",
  security: [],
  responses: {
    200: {
      description: "Map of store name to entry count",
      content: {
        "application/json": {
          schema: {
            type: "object",
            additionalProperties: { type: "integer" },
            example: { refundClaims: 142, changelogEntries: 37 },
          },
        },
      },
    },
  },
});

/**
 * GET /health/stores — in-memory store size report (issue #523).
 *
 * Returns the current entry counts for every tracked in-process store so
 * operators can observe store growth without reading process memory directly.
 * This endpoint is intentionally unauthenticated (like /health) so monitoring
 * agents can poll it without credentials.
 *
 * Example response:
 *   { "refundClaims": 142, "changelogEntries": 37 }
 */
healthRouter.get("/stores", (_req, res) => {
  res.json(sampleInMemoryStoreSizes());
});

/**
 * GET /health/metrics — Prometheus text exposition of webhook metrics (issue #797).
 *
 * Exporter approach: metrics are held in-process (see webhook-metrics.service)
 * and rendered on demand in Prometheus text format (version 0.0.4). Scrape this
 * endpoint directly with a Prometheus `scrape_configs` job, or scrape it via
 * any Prometheus-compatible agent. Like the other /health endpoints it is
 * intentionally unauthenticated so monitoring agents can poll it without
 * credentials; restrict access at the network/ingress layer if required.
 *
 * Exposed series:
 *   truestub_webhook_events_total{outcome="accepted|duplicate|invalid|failed"}
 *   truestub_webhook_processing_latency_seconds_{sum,count}
 */
healthRouter.get("/metrics", (_req, res) => {
  res.set("Content-Type", "text/plain; version=0.0.4; charset=utf-8");
  res.send(renderWebhookMetrics());
});
