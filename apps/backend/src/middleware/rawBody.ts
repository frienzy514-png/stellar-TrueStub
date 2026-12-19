import type { IncomingMessage } from "http";
import type { Request } from "express";

/**
 * Maximum accepted JSON/body payload size for API write endpoints, in bytes.
 *
 * This is the single source of truth for request body limits: `express.json()`
 * is configured with this value (see `apps/backend/src/index.ts`), and the
 * raw-body capture hook below refuses to buffer anything larger so that
 * signature verification can never be used to bypass the parser's limit.
 *
 * Oversized payloads are rejected with HTTP 413 (Payload Too Large).
 */
export const MAX_BODY_SIZE_BYTES = 1 * 1024 * 1024; // 1 MiB

/**
 * `verify` hook for `express.json()` that keeps the unparsed body bytes on
 * `req.rawBody`, so signature checks (e.g. the Trustless Work webhook HMAC)
 * run against exactly what the sender signed.
 *
 * The hook runs *after* the body has been read by the parser, so it cannot
 * widen the configured limit; the explicit guard below is defense in depth
 * for any caller that invokes this hook with a body larger than
 * `MAX_BODY_SIZE_BYTES` (e.g. a differently configured parser).
 */
export function captureRawBody(req: IncomingMessage, _res: unknown, buf: Buffer): void {
  if (buf.length > MAX_BODY_SIZE_BYTES) {
    const error = new Error(
      `Request body exceeds the maximum allowed size of ${MAX_BODY_SIZE_BYTES} bytes`,
    ) as Error & { status?: number; statusCode?: number; type?: string };
    error.status = 413;
    error.statusCode = 413;
    error.type = "entity.too.large";
    throw error;
  }

  (req as Request).rawBody = buf;
}