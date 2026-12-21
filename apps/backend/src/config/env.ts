import { z } from "zod";
import { parseIpAllowlist } from "../lib/ipAllowlist";

/**
 * Environment validation schema for TrueStub backend.
 *
 * Defines and validates the environment configuration shape at startup.
 * As real routes land (see README roadmap), their variables are typed here
 * to prevent silent runtime failures and eliminate direct `process.env` access.
 */
export const envSchema = z.object({
  PORT: z
    .string()
    .optional()
    .transform((val) => (val ? Number(val) : 4000))
    .pipe(
      z
        .number()
        .int("PORT must be an integer")
        .min(1, "PORT must be at least 1")
        .max(65535, "PORT must be at most 65535")
    ),
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),

  // Firebase Admin SDK — required for auth and user management routes
  FIREBASE_ADMIN_PROJECT_ID: z.string().min(1, "FIREBASE_ADMIN_PROJECT_ID is required"),
  FIREBASE_ADMIN_CLIENT_EMAIL: z.string().email("FIREBASE_ADMIN_CLIENT_EMAIL must be a valid email"),
  FIREBASE_ADMIN_PRIVATE_KEY: z.string().min(1, "FIREBASE_ADMIN_PRIVATE_KEY is required"),

  // Roadmap variables for upcoming route migrations (optional until routes land)
  TRUSTLESS_WORK_WEBHOOK_SECRET: z.string().min(1).optional(),
  // Secondary secret accepted during zero-downtime webhook secret rotation.
  TRUSTLESS_WORK_WEBHOOK_SECRET_SECONDARY: z.string().min(1).optional(),
  // Optional comma-separated IPs/CIDRs allowed to call /webhooks/escrow-status
  // (#532). Defense-in-depth only — HMAC is always enforced. Unset = no IP check.
  TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS: z
    .string()
    .optional()
    .superRefine((val, ctx) => {
      if (val === undefined) return;
      try {
        parseIpAllowlist(val);
      } catch (err) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: err instanceof Error ? err.message : "Invalid IP allowlist",
        });
      }
    }),
  FIREBASE_PROJECT_ID: z.string().min(1).optional(),
  FIREBASE_CLIENT_EMAIL: z.string().email().optional(),
  FIREBASE_PRIVATE_KEY: z.string().min(1).optional(),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),
  CORS_ORIGINS: z.string().default("http://localhost:3000"),
  RATE_LIMIT_WINDOW_MS: z.coerce.number().int().positive().default(900000),
  RATE_LIMIT_MAX: z.coerce.number().int().positive().default(100),
  // Operations exceeding this duration emit a dedicated financial latency alert (#596).
  FINANCIAL_OPERATION_SLOW_MS: z.coerce.number().int().positive().default(5000),
  EMAIL_PROVIDER: z.string().optional(),
  SENDGRID_API_KEY: z.string().min(1).optional(),
  NOTIFICATION_FROM_EMAIL: z.string().email().default("noreply@truestub.local"),
  HASURA_GRAPHQL_URL: z.string().url("HASURA_GRAPHQL_URL must be a valid URL").optional(),
  HASURA_GRAPHQL_ADMIN_SECRET: z.string().min(1).optional(),

  // Postgres connection for node-pg-migrate (`yarn migrate:up`) — #250
  DATABASE_URL: z.string().url("DATABASE_URL must be a valid URL").optional(),

  // Postgres connection pool + timeout configuration (#412). Explicitly set
  // rather than relying on driver defaults so a long-idle connection or an
  // unbounded pool can't cause subtle production issues under load.
  //   PG_POOL_MAX             — max clients held in the pool
  //   PG_IDLE_TIMEOUT_MS      — how long an idle client is kept before closing
  //   PG_CONNECTION_TIMEOUT_MS— how long to wait for a new client before failing
  //   PG_QUERY_TIMEOUT_MS     — per-query statement timeout
  PG_POOL_MAX: z.coerce.number().int().positive().default(10),
  PG_IDLE_TIMEOUT_MS: z.coerce.number().int().nonnegative().default(30000),
  PG_CONNECTION_TIMEOUT_MS: z.coerce.number().int().positive().default(5000),
  PG_QUERY_TIMEOUT_MS: z.coerce.number().int().positive().default(30000),

  // Trustless Work escrow API + dispute-resolver signing key — required to
  // execute refunds on-chain (#252). Unset → refund execution fails with 503.
  TRUSTLESS_WORK_API_URL: z
    .string()
    .url("TRUSTLESS_WORK_API_URL must be a valid URL")
    .default("https://dev.api.trustlesswork.com"),
  TRUSTLESS_WORK_API_KEY: z.string().min(1).optional(),
  TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET: z
    .string()
    .regex(/^S[A-Z2-7]{55}$/, "TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET must be a Stellar secret key (S...)")
    .optional(),
  STELLAR_NETWORK: z.enum(["testnet", "mainnet"]).default("testnet"),

  // Dispute-resolver wallet balance monitoring (#420). These are the Stellar
  // public address of the platform's dispute-resolver wallet and the balance
  // below which the monitor raises a low-balance alert. Both were previously
  // read straight from `process.env`, so a typo or a malformed value was only
  // discovered by a silent `undefined` at runtime (#526). The address is
  // validated as a Stellar `G...` account id and the threshold is coerced to a
  // number; the monitor is skipped when the address is unset.
  DISPUTE_RESOLVER_WALLET_ADDRESS: z
    .string()
    .regex(/^G[A-Z2-7]{55}$/, "DISPUTE_RESOLVER_WALLET_ADDRESS must be a Stellar public key (G...)")
    .optional(),
  DISPUTE_RESOLVER_LOW_BALANCE_THRESHOLD: z.coerce
    .number()
    .nonnegative("DISPUTE_RESOLVER_LOW_BALANCE_THRESHOLD must be zero or greater")
    .optional(),

  // Frontend's independently-configured network (NEXT_PUBLIC_TRUSTLESS_NETWORK),
  // surfaced to the backend so the startup check (#414) can confirm both
  // services agree on testnet vs. mainnet. Optional: when unset the check is
  // skipped (e.g. local dev where the frontend isn't running).
  FRONTEND_TRUSTLESS_NETWORK: z.enum(["testnet", "mainnet"]).optional(),

  // Error tracking (#111) — unset in local dev, Sentry stays disabled
  SENTRY_DSN: z.string().url("SENTRY_DSN must be a valid URL").optional(),

  // Dedicated, higher-urgency alert channel for refund/transfer failures
  // (#328). Distinct from the general Sentry error stream so these events get
  // human attention faster. When unset, alerts fall back to the error log.
  CRITICAL_ALERT_WEBHOOK_URL: z.string().url("CRITICAL_ALERT_WEBHOOK_URL must be a valid URL").optional(),

  // Single-instance guard (#541). Disputes, the changelog and other services
  // still keep state in per-process memory, so running more than one backend
  // replica silently splits that state. BACKEND_REPLICAS is the replica count
  // the deployment intends to run (docker-compose.yml feeds it into
  // `deploy.replicas`); anything above 1 is refused at startup unless
  // ALLOW_UNSAFE_MULTI_INSTANCE=true acknowledges the risk. See
  // docs/DEPLOYMENT.md ("Replica count").
  BACKEND_REPLICAS: z.coerce
    .number()
    .int("BACKEND_REPLICAS must be an integer")
    .min(1, "BACKEND_REPLICAS must be at least 1")
    .default(1),
  ALLOW_UNSAFE_MULTI_INSTANCE: z
    .enum(["true", "false"])
    .default("false")
    .transform((val) => val === "true"),

  // Bearer token Prometheus uses to scrape `GET /metrics` (#880). When unset,
  // only authenticated admins can read the endpoint. See docs/RUNBOOKS.md.
  METRICS_TOKEN: z.string().min(16, "METRICS_TOKEN must be at least 16 characters").optional(),
});

export type Env = z.infer<typeof envSchema>;

/**
 * Non-secret summary of webhook verification configuration (#774).
 * Reports only whether the webhook HMAC secret is present — never the value.
 */
export interface WebhookConfigStatus {
  verificationConfigured: boolean;
}

/**
 * Derives the webhook verification status from validated env config.
 * Never returns or logs the secret itself.
 */
export function getWebhookConfigStatus(
  config: Pick<Env, "TRUSTLESS_WORK_WEBHOOK_SECRET">
): WebhookConfigStatus {
  return {
    verificationConfigured:
      typeof config.TRUSTLESS_WORK_WEBHOOK_SECRET === "string" &&
      config.TRUSTLESS_WORK_WEBHOOK_SECRET.trim().length > 0,
  };
}

/**
 * Validates raw environment variables against the schema.
 * Fails fast with a clear, formatted error message if required variables are missing or malformed.
 *
 * Empty strings are treated as unset, so `SENTRY_DSN=` in a .env file or a
 * `${VAR:-}` passthrough in docker-compose.yml falls back to the optional/
 * default behaviour instead of failing URL/min-length validation.
 */
export function validateEnv(rawEnv: NodeJS.ProcessEnv = process.env): Env {
  const nonEmpty: Record<string, string | undefined> = Object.fromEntries(
    Object.entries(rawEnv).filter(([, value]) => value !== undefined && value.trim() !== "")
  );

  // Legacy alias (#534): CONTRIBUTING.md, docs/DATABASE.md and the mainnet
  // checklist historically told contributors to set `HASURA_ADMIN_SECRET`,
  // but the Hasura client only reads `HASURA_GRAPHQL_ADMIN_SECRET` (the name
  // Hasura and docker-compose use). Without this, a backend configured from
  // those docs boots fine and then fails every Hasura request. The canonical
  // name always wins when both are set.
  if (!nonEmpty.HASURA_GRAPHQL_ADMIN_SECRET && nonEmpty.HASURA_ADMIN_SECRET) {
    nonEmpty.HASURA_GRAPHQL_ADMIN_SECRET = nonEmpty.HASURA_ADMIN_SECRET;
  }

  const result = envSchema.safeParse(nonEmpty);

  if (!result.success) {
    // Zod 4 exposes validated failures on `.issues` (`.errors` was removed).
    // Reading `.errors` here threw a TypeError that masked every validation
    // problem — including a bad Hasura admin secret — behind
    // "Cannot read properties of undefined (reading 'map')".
    const errorMessages = result.error.issues
      .map((err) => `  - ${err.path.join(".")}: ${err.message}`)
      .join("\n");

    const fullMessage = `❌ Invalid environment variables:\n${errorMessages}`;
    console.error(fullMessage);
    throw new Error(fullMessage);
  }

  // #558 — the CORS schema default is the local dev origin. In production that
  // default must never apply silently, so refuse to boot unless CORS_ORIGINS is
  // set explicitly.
  if (result.data.NODE_ENV === "production" && nonEmpty.CORS_ORIGINS === undefined) {
    const fullMessage =
      "❌ Invalid environment variables:\n" +
      "  - CORS_ORIGINS: must be set explicitly when NODE_ENV=production (the localhost default is not allowed in production)";
    console.error(fullMessage);
    throw new Error(fullMessage);
  }

  assertSingleInstanceUnlessAcknowledged(result.data);

  return result.data;
}

/**
 * Refuses to boot a multi-replica deployment until persistence lands (#541),
 * unless the operator explicitly sets ALLOW_UNSAFE_MULTI_INSTANCE=true.
 */
export function assertSingleInstanceUnlessAcknowledged(
  config: Pick<Env, "BACKEND_REPLICAS" | "ALLOW_UNSAFE_MULTI_INSTANCE">
): void {
  if (config.BACKEND_REPLICAS <= 1) return;

  if (!config.ALLOW_UNSAFE_MULTI_INSTANCE) {
    const message =
      `❌ BACKEND_REPLICAS=${config.BACKEND_REPLICAS} but the backend still keeps dispute, ` +
      `changelog and idempotency state in per-process memory, so replicas would diverge. ` +
      `Run a single replica, or set ALLOW_UNSAFE_MULTI_INSTANCE=true to override ` +
      `(see docs/DEPLOYMENT.md, "Replica count").`;
    console.error(message);
    throw new Error(message);
  }

  console.warn(
    `⚠️  Running with BACKEND_REPLICAS=${config.BACKEND_REPLICAS} under ` +
      `ALLOW_UNSAFE_MULTI_INSTANCE=true. In-memory state is NOT shared between replicas.`
  );
}

/**
 * Validated and typed environment configuration.
 */
export const env: Env = validateEnv(process.env);
