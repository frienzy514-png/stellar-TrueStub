/**
 * Shared request-ID helper (issues #867, #868).
 *
 * Extracts the correlation / request ID from an Express Request object set by
 * the requestLogger middleware (pino-http writes it to `req.id`).
 *
 * When called without a Request (e.g. from a service layer that has no access
 * to the HTTP request), a new UUID is generated so callers always receive a
 * usable string for structured logging.
 *
 * Usage in a route handler:
 *   import { getRequestId } from "../lib/request-id";
 *   const requestId = getRequestId(req);
 *
 * Usage in a service (no req available):
 *   const requestId = getRequestId();
 */
import { randomUUID } from "crypto";
import type { Request } from "express";

export function getRequestId(req?: Request): string {
  if (req) {
    const header = req.headers["x-request-id"];
    if (typeof header === "string" && header.length > 0) return header;
    if (Array.isArray(header) && header[0]) return header[0];
    if (req.id && typeof req.id === "string") return req.id;
  }
  return randomUUID();
}
