import type { NextFunction, Request, Response } from "express";
import { firebaseAuth } from "../lib/firebase-admin";

const READ_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

async function authenticate(req: Request, res: Response): Promise<boolean> {
  const authHeader = req.headers.authorization;

  if (!authHeader?.startsWith("Bearer ")) {
    res.status(401).json({ error: "Authorization header is required" });
    return false;
  }

  try {
    res.locals.user = await firebaseAuth.verifyIdToken(authHeader.slice("Bearer ".length));
    return true;
  } catch {
    res.status(401).json({ error: "Invalid or expired token" });
    return false;
  }
}

/**
 * Rejects requests without a valid Firebase ID token (`Authorization: Bearer <token>`)
 * with 401. On success the decoded token is exposed as `res.locals.user`.
 *
 * OpenAPI: `firebaseBearer` security scheme (type: http, scheme: bearer, bearerFormat: JWT).
 * Error shape: `{ "error": string }` — 401 when the header is missing or the token is invalid/expired.
 */
export async function requireAuth(req: Request, res: Response, next: NextFunction) {
  if (!(await authenticate(req, res))) return;
  return next();
}

/**
 * Verifies a Firebase token and requires its server-issued admin role claim.
 *
 * The role is read only from the decoded token returned by `verifyIdToken`,
 * so it is covered by Firebase's signature. Those claims can only be written
 * with Admin SDK credentials; no backend endpoint sets them, and nothing in
 * the request body, query or headers is consulted (#530, see
 * auth.admin-claims.test.ts).
 *
 * OpenAPI: `firebaseBearer` security scheme plus the admin role claim.
 * Error shape: `{ "error": string }` — 401 for a missing/invalid token,
 * 403 when the token is valid but lacks the admin role.
 */
export async function requireAdmin(req: Request, res: Response, next: NextFunction) {
  if (!(await authenticate(req, res))) return;

  const user = res.locals.user as {
    role?: unknown;
    "https://hasura.io/jwt/claims"?: { "x-hasura-role"?: unknown };
  } | undefined;
  const role = user?.role ?? user?.["https://hasura.io/jwt/claims"]?.["x-hasura-role"];

  if (role !== "admin") {
    return res.status(403).json({ error: "Administrator access is required" });
  }

  return next();
}

/**
 * Like `requireAuth`, but lets read-only requests (GET/HEAD/OPTIONS) through.
 *
 * OpenAPI: `firebaseBearer` security scheme applied only to write methods
 * (POST/PUT/PATCH/DELETE); read methods are documented as public.
 */
export function requireAuthForWrites(req: Request, res: Response, next: NextFunction) {
  if (READ_METHODS.has(req.method)) return next();
  return requireAuth(req, res, next);
}

/**
 * Webhook endpoints are not authenticated with a Firebase token. Instead they
 * require a valid HMAC signature header (verified against the shared secret)
 * and a request originating from an allowlisted IP address.
 *
 * OpenAPI: `webhookSignature` security scheme (apiKey in header) plus the
 * documented IP allowlist; failures return 401/403 with `{ "error": string }`.
 */
