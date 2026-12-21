import { createHash, timingSafeEqual } from "crypto";
import type { NextFunction, Request, Response } from "express";
import { env } from "../config/env";
import { requireAdmin } from "./auth";

function tokensMatch(provided: string, expected: string): boolean {
  // Hash both sides so timingSafeEqual always compares equal-length buffers.
  const a = createHash("sha256").update(provided).digest();
  const b = createHash("sha256").update(expected).digest();
  return timingSafeEqual(a, b);
}

/**
 * Guards `GET /metrics` (#880). A Prometheus scraper authenticates with
 * `Authorization: Bearer <METRICS_TOKEN>`. Any other caller must be an
 * authenticated admin (Firebase ID token with the admin role). Unauthenticated
 * requests get 401, non-admin users get 403 — metrics are never public.
 */
export function requireMetricsAuth(req: Request, res: Response, next: NextFunction): void {
  const expected = env.METRICS_TOKEN;
  const header = req.headers.authorization;
  if (expected && header?.startsWith("Bearer ")) {
    const provided = header.slice("Bearer ".length).trim();
    if (provided && tokensMatch(provided, expected)) {
      next();
      return;
    }
  }
  void requireAdmin(req, res, next);
}
