/**
 * Rate-limiting middleware for auth routes (#24).
 *
 * Scoped to /api/auth/* to protect password-reset, token-validation, and
 * any other auth endpoints from brute-force and enumeration attacks.
 *
 * Limits are fully configurable via env vars so they can be tuned per
 * environment (e.g. higher in development/test, tighter in production):
 *
 *   RATE_LIMIT_WINDOW_MS  — sliding window size in ms (default: 15 min)
 *   RATE_LIMIT_MAX        — max requests per window per IP (default: 20)
 */
import rateLimit from "express-rate-limit";
import type { Request, Response } from "express";
import { env } from "../config/env";

/**
 * Shared 429 handler for every rate-limited route (#789).
 *
 * express-rate-limit emits the RateLimit-* headers (draft-7) before invoking
 * this handler; we additionally set Retry-After so clients get a consistent
 * set of headers regardless of which limiter rejected the request.
 */
export function rateLimitHandler(req: Request, res: Response): void {
  const resetTime = (req as Request & { rateLimit?: { resetTime?: Date } })
    .rateLimit?.resetTime;
  const retryAfterSeconds = resetTime
    ? Math.max(1, Math.ceil((resetTime.getTime() - Date.now()) / 1000))
    : Math.ceil(env.RATE_LIMIT_WINDOW_MS / 1000);

  res.setHeader("Retry-After", String(retryAfterSeconds));
  res.status(429).json({
    error: {
      code: "RATE_LIMIT_EXCEEDED",
      message: "Too many requests. Please try again later.",
    },
  });
}

/** Shared options so every limiter emits identical headers. */
export const sharedRateLimitOptions = {
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: "draft-7" as const, // Return rate-limit info in RateLimit-* headers
  legacyHeaders: false,
  handler: rateLimitHandler,
};

export const authRateLimiter = rateLimit({
  ...sharedRateLimitOptions,

  // Skip rate limiting in test environments so tests aren't flaky.
  skip() {
    return env.NODE_ENV === "test";
  },
});

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

/**
 * Rate limiter for sensitive write routes (#263) — dispute creation, refund
 * requests, listing creation, transfers, etc. Reads are not throttled.
 */
export const writeRateLimiter = rateLimit({
  ...sharedRateLimitOptions,
  skip(req) {
    return env.NODE_ENV === "test" || READ_METHODS.has(req.method);
  },
});

/**
 * Rate limiter for the analytics read route (#622).
 *
 * `/api/analytics` is a GET-only endpoint that paginates the entire
 * escrow table on every cache miss — the most expensive query in the
 * backend. `writeRateLimiter` skips GETs, so analytics needs its own
 * limiter. It reuses `sharedRateLimitOptions` (same window/max as the
 * write routes) and fires only on safe read methods.
 */
export const analyticsRateLimiter = rateLimit({
  ...sharedRateLimitOptions,
  skip(req) {
    return env.NODE_ENV === "test" || !READ_METHODS.has(req.method);
  },
});

/**
 * Rate limiter for listings read routes (#771) — applies only to safe
 * read methods (GET/HEAD/OPTIONS). Uses a dedicated, configurable window
 * and max so listing browsing can be tuned independently of writes.
 */
export const listingsReadRateLimiter = rateLimit({
  windowMs: env.LISTINGS_RATE_LIMIT_WINDOW_MS,
  max: env.LISTINGS_RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler(_req, res) {
    res.status(429).json({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please try again later.",
      },
    });
  },
  skip(req) {
    return env.NODE_ENV === "test" || !READ_METHODS.has(req.method);
  },
});

/**
 * Rate limiter for listings write routes (#771) — applies only to mutating
 * methods (POST/PUT/PATCH/DELETE), reusing the standard write limits.
 */
export const listingsWriteRateLimiter = rateLimit({
  windowMs: env.RATE_LIMIT_WINDOW_MS,
  max: env.RATE_LIMIT_MAX,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  handler(_req, res) {
    res.status(429).json({
      error: {
        code: "RATE_LIMIT_EXCEEDED",
        message: "Too many requests. Please try again later.",
      },
    });
  },
  skip(req) {
    return env.NODE_ENV === "test" || READ_METHODS.has(req.method);
  },
});
