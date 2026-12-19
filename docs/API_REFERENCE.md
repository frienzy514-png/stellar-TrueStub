# Backend API Reference

All routes are served by `apps/backend` and mounted in `src/index.ts`. The base URL for local development is `http://localhost:4000`.

---

## Authentication

Most routes require a Firebase ID token passed as a bearer token:

```
Authorization: Bearer <Firebase ID token>
```

The token is verified by `requireAuth` middleware, which decodes it and sets `res.locals.user`. Admin routes additionally require the token's `role` claim (or `x-hasura-role` Hasura JWT claim) to equal `"admin"`.

The webhook endpoint uses HMAC-SHA256 signature verification instead of tokens — see the [Webhook Setup Guide](WEBHOOK_SETUP.md).

---

## Health

No authentication required on any health route.

### `GET /health`

Liveness check.

**Response `200`:**
```json
{ "status": "ok", "service": "truestub-backend" }
```

---

### `GET /health/deep`

Dependency-aware readiness check (Hasura, Firebase, Trustless Work, etc.).

**Response:** `200` when all dependencies are healthy; `503` when any dependency is down.

---

### `GET /health/dispute-resolver-balance`

Reports the dispute-resolver wallet's current balance and whether it has fallen below the configured threshold.

**Response `200`:**
```json
{ "status": "ok" | "low", "balance": "...", "threshold": "..." }
```

---

### `GET /health/stores`

Returns current entry counts for every tracked in-process store (refund claims, changelog entries). Intended for monitoring agents.

**Response `200`:**
```json
{ "refundClaims": 142, "changelogEntries": 37 }
```

---

## Listings

Mount: `POST /api/listings`, `PATCH /api/listings/:id`, `DELETE /api/listings/:id` require a bearer token. `GET` requests pass through without one.

### `POST /api/listings/risk-check`

Runs fraud/risk assessment on a listing payload against a set of existing listings.

**Auth:** Bearer token required (POST).

**Request body:**
```json
{
  "listing": {
    "id": "string (optional)",
    "eventName": "string (required)",
    "eventDate": "string (optional)",
    "section": "string (optional)",
    "row": "string (optional)",
    "seat": "string (optional)",
    "sellerId": "string (required)",
    "status": "string (optional)"
  },
  "existingListings": []
}
```

**Response `200`:** Risk score object from `assessListingRisk()`.  
**Response `400`:** `{ "error": "...", "details": {...} }` — invalid payload.

---

### `POST /api/listings`

Creates a listing and fires alerts to any matching saved searches and watchlist watchers.

**Auth:** Bearer token required.

**Request body:**
```json
{
  "id": "string (required)",
  "eventName": "string (required)",
  "price": "number >= 0 (required)",
  "section": "string (optional)",
  "status": "string (optional)"
}
```

**Response `201`:** `{ "listing": {...}, "notifiedSearchIds": [...], "savedSearchMatches": {...} }`  
**Response `400`:** `{ "error": "...", "details": {...} }`

---

### `PATCH /api/listings/:id`

Updates a listing's price or details. Rejects the edit if an active or completed escrow exists on the listing.

**Auth:** Bearer token required.

**URL param:** `id` — listing ID.

**Request body:**
```json
{
  "eventName": "string (required)",
  "price": "number >= 0 (required)",
  "previousPrice": "number >= 0 (optional)",
  "section": "string (optional)",
  "status": "string (optional)"
}
```

**Response `200`:** `{ "listingId": "...", "notified": {...} }`  
**Response `409`:** `{ "error": "...", "code": "LISTING_ESCROW_LOCKED" }` — escrow is active or completed.

---

### `DELETE /api/listings/:id`

Deletes a listing. Rejected by a database trigger if any escrow or dispute references it.

**Auth:** Bearer token required.

**URL param:** `id` — listing ID (integer).

**Response `204`:** No body.  
**Response `404`:** Listing not found.

---

## Saved Searches

All routes require a bearer token.

### `POST /api/saved-searches`

Creates a saved search for the authenticated user.

**Request body:**
```json
{
  "eventName": "string (required)",
  "maxPrice": "number > 0 (optional)",
  "section": "string (optional)",
  "email": "email string (optional)",
  "pushToken": "string (optional)"
}
```

**Response `201`:** The created saved search object.

---

### `GET /api/saved-searches`

Returns the authenticated user's saved searches.

**Response `200`:** Array of saved search objects.

---

### `DELETE /api/saved-searches/:id`

Deletes a saved search by ID. The search must be owned by the caller.

**Response `204`:** No body.  
**Response `404`:** Not found.

---

## Watchlist

All routes require a bearer token.

### `POST /api/watchlist`

Adds a listing to the caller's watchlist. Returns the existing entry idempotently if the listing is already watched.

**Request body:**
```json
{
  "listingId": "string (required)",
  "eventName": "string (optional)",
  "price": "number >= 0 (optional)",
  "email": "email string (optional)",
  "pushToken": "string (optional)"
}
```

**Response `201`:** New watchlist entry.  
**Response `200`:** Existing entry (already watched).

---

### `GET /api/watchlist`

Returns the authenticated user's watched listings.

**Response `200`:** Array of watchlist entry objects.

---

### `DELETE /api/watchlist/:listingId`

Removes a listing from the caller's watchlist.

**Response `204`:** No body.  
**Response `404`:** Not found.

---

### `POST /api/watchlist/price-check`

Compares a listing's current price against each watcher's saved price and fires notifications for price changes. Intended for scheduler invocation.

**Request body:**
```json
{ "listingId": "string (required)", "currentPrice": "number >= 0 (required)" }
```

**Response `200`:** `{ "notifications": [...] }`

---

## Webhooks

Mount: `POST /webhooks` — no token auth. Security is HMAC-SHA256 signature verification.  
See [WEBHOOK_SETUP.md](WEBHOOK_SETUP.md) for the full setup and simulation guide.

### `POST /webhooks/escrow-status`

Receives Trustless Work escrow status change events. Verifies the HMAC-SHA256 signature, deduplicates deliveries, writes the normalized status to `escrow_transactions` via Hasura, and fires push/email notifications.

**Auth:** HMAC-SHA256 signature in one of these headers: `x-trustless-work-signature`, `x-webhook-signature`, or `x-signature`.

**Request body:**
```json
{
  "contractId": "string (required)",
  "engagementId": "string (optional — falls back to contractId)",
  "status": "string (required)",
  "amount": "any (optional)",
  "currency": "any (optional)",
  "recipientEmail": "any (optional)",
  "recipientName": "any (optional)",
  "recipientPushToken": "any (optional)",
  "role": "any (optional)",
  "eventId": "string (optional — dedup key)"
}
```

Accepted `status` values: `created`, `funded`, `active`, `completed`, `released`, `disputed`, `resolved`, `cancelled`, `expired`, `refunded`, `pending`, `complete`, `in_progress`, `in_review`, `failed`.

**Response `200`:** `{ "success": true, "contractId": "...", "status": "...", "rowsUpdated": 1, "notifications": {...} }`  
**Response `200`:** `{ "success": true, "duplicate": true, ... }` — replayed delivery, acknowledged without side effects.  
**Response `400`:** Missing or unmapped `contractId`/`status`.  
**Response `401`:** Missing or invalid HMAC signature.  
**Response `500`:** Secret not configured, DB write failed, or dedup claim failed (Trustless Work retries on 5xx).

---

## Refunds

All routes require a bearer token. Write requests are rate-limited.

### `POST /api/refunds/claim`

Idempotent refund claim that submits a refund on-chain via Trustless Work. A second call with the same `refundId` returns `409 REFUND_ALREADY_CLAIMED` with the existing claim record. The endpoint retries on-chain failures up to 5 times total; after that it returns `409 REFUND_NEEDS_MANUAL_INTERVENTION`.

**Auth:** Bearer token required. `claimedBy` is taken from the verified session, never from the request body.

**Request body:**
```json
{
  "refundId": "string (required) — unique idempotency key",
  "escrowId": "string (required) — Trustless Work contract ID (C...)",
  "refundTo": "string (required) — Stellar address (G.../C...)",
  "amount": "string | number (optional)",
  "escrowType": "\"single-release\" | \"multi-release\" (optional, default: single-release)",
  "milestoneIndex": "string (required for multi-release)",
  "currency": "string (optional, e.g. USDC)"
}
```

**Response `201`:** `{ "success": true, "claim": { "status": "submitted", "txHash": "...", ... } }`  
**Response `400`:** `REFUND_INVALID_PAYLOAD` or `REFUND_AMOUNT_MISMATCH`.  
**Response `401`:** `REFUND_UNAUTHENTICATED`.  
**Response `409`:** `REFUND_ALREADY_CLAIMED` (with `claim` body), `REFUND_ID_REUSED_ACROSS_ESCROWS`, or `REFUND_NEEDS_MANUAL_INTERVENTION`.  
**Response `502`:** `REFUND_EXECUTION_FAILED` — chain rejected the transaction.  
**Response `503`:** `REFUND_EXECUTION_UNAVAILABLE` — Trustless Work not configured; or `REFUND_MAINNET_SUBMISSION_BLOCKED` — non-production environment attempting mainnet.

---

### `GET /api/refunds/claim/:refundId`

Retrieves the status of an existing refund claim.

**URL param:** `refundId`.

**Response `200`:** `{ "claim": { "refundId": "...", "status": "...", "txHash": "...", ... } }`  
**Response `404`:** `REFUND_NOT_FOUND`.

---

## Transfers

All routes require a bearer token. Write requests are rate-limited.

### `POST /api/transfers/initiate`

Initiates an atomic ticket ownership transfer. `fromOwner` is always derived from the verified session.

**Request body:**
```json
{
  "transferId": "string (required) — idempotency key",
  "escrowId": "string (required)",
  "toOwner": "string (required) — recipient user ID"
}
```

**Response `201`:** `{ "transfer": { "transferId": "...", "escrowId": "...", "fromOwner": "...", "toOwner": "...", "status": "PENDING", ... } }`

---

### `POST /api/transfers/:transferId/accept`

Accepts a pending transfer. The caller must be the designated `toOwner`.

**URL param:** `transferId`.

**Response `200`:** `{ "transfer": {...} }`

---

### `POST /api/transfers/:transferId/cancel`

Cancels a pending transfer. The caller must be the initiator or an authorized party.

**URL param:** `transferId`.

**Response `200`:** `{ "transfer": {...} }`

---

### `GET /api/transfers/:transferId`

Retrieves a transfer record by ID.

**URL param:** `transferId`.

**Response `200`:** `{ "transfer": {...} }`  
**Response `404`:** `TRANSFER_NOT_FOUND`.

---

## Changelog

All routes require a bearer token. Changelog entries are write-once — `PUT` and `PATCH` always return `409`.

### `POST /api/changelog`

Appends a new immutable audit entry. `actorId` is derived from the verified session.

**Request body:**
```json
{
  "entryId": "string (required) — unique idempotency key",
  "action": "string (required) — must be a value from CHANGELOG_ENTRY_TYPES",
  "resourceId": "string (required)",
  "metadata": "object (optional)"
}
```

Valid `action` values are listed in [CHANGELOG_TAXONOMY.md](CHANGELOG_TAXONOMY.md).

**Response `201`:** `{ "entry": { "entryId": "...", "action": "...", "actorId": "...", "resourceId": "...", "metadata": {...}, "createdAt": "..." } }`  
**Response `400`:** `CHANGELOG_UNKNOWN_ENTRY_TYPE` or `CHANGELOG_INVALID_PAYLOAD`.  
**Response `409`:** `CHANGELOG_ENTRY_ALREADY_EXISTS` — duplicate `entryId`.

---

### `GET /api/changelog/resource/:resourceId`

Lists all changelog entries for a resource (e.g. an escrow ID). Supports pagination.

**URL param:** `resourceId`.  
**Query params:** `limit` (1–100, default 50), `offset` (default 0).

**Response `200`:**
```json
{
  "entries": [...],
  "pagination": { "limit": 50, "offset": 0, "total": 100, "hasMore": true }
}
```

---

### `GET /api/changelog/:entryId`

Fetches a single changelog entry.

**Response `200`:** `{ "entry": {...} }`  
**Response `404`:** `CHANGELOG_ENTRY_NOT_FOUND`.

---

### `DELETE /api/changelog/:entryId`

Removes a changelog entry. An audit event is still emitted. Use this to correct a wrong entry before reposting.

**Response `200`:** `{ "removed": true, "entry": {...} }`

---

### `PUT /api/changelog/:entryId` / `PATCH /api/changelog/:entryId`

Always returns `409 CHANGELOG_UPDATE_FORBIDDEN`. Entries are immutable. To correct one: `DELETE` it, then `POST` a new entry.

---

## Disputes

All routes require a bearer token. Write requests are rate-limited.  
See [ESCROW_LIFECYCLE.md](ESCROW_LIFECYCLE.md) for the dispute state machine diagram and transition rules.

### `POST /api/disputes`

Opens a new dispute in `OPEN` state.

**Request body:**
```json
{
  "disputeId": "string (required) — idempotency key",
  "escrowId": "string (required)",
  "raisedBy": "string (required) — user ID",
  "reason": "string (required)"
}
```

**Response `201`:** `{ "dispute": { "disputeId": "...", "state": "OPEN", ... } }`  
**Response `409`:** `DISPUTE_ALREADY_EXISTS`.

---

### `GET /api/disputes/escrow/:escrowId`

Lists all disputes for an escrow.

**Response `200`:** `{ "disputes": [...] }`

---

### `GET /api/disputes/mine`

Paginated dispute history for the authenticated caller. Identity comes from the verified session only.

**Query params:** `limit` (optional), `offset` (optional).

**Response `200`:**
```json
{
  "disputes": [...],
  "pagination": { "limit": 10, "offset": 0, "total": 42, "hasMore": true }
}
```

---

### `GET /api/disputes/sla/breaches`

Lists all `ESCALATED` disputes that have exceeded the 30-day SLA window. For each breach a `DISPUTE_SLA_BREACH` changelog entry is also appended (best-effort).

**Response `200`:**
```json
{
  "slaMs": 2592000000,
  "policy": "manual_intervention",
  "count": 2,
  "breaches": [{ "dispute": {...}, "elapsedMs": 1234567 }]
}
```

---

### `GET /api/disputes/metrics`

Aggregate dispute metrics for a time range. Used by the operator analytics dashboard.

**Query params:** `from` (ISO date, optional), `to` (ISO date, optional).

**Response `200`:**
```json
{
  "metrics": {
    "total": 100,
    "byState": { "OPEN": 20, "ESCALATED": 5, "RESOLVED": 60, "WITHDRAWN": 15 },
    "active": 25,
    "closed": 75,
    "escalatedCount": 30,
    "escalationRate": 0.3,
    "resolutionRate": 0.6,
    "avgResolutionHours": 48.5,
    "overdueEscalated": 2
  }
}
```

---

### `GET /api/disputes/:disputeId`

Fetches a single dispute by ID.

**Response `200`:** `{ "dispute": {...} }`  
**Response `404`:** `DISPUTE_NOT_FOUND`.

---

### `POST /api/disputes/:disputeId/escalate`

Transitions a dispute: `OPEN` → `ESCALATED`.

**Response `200`:** `{ "dispute": {...} }`  
**Response `409`:** `DISPUTE_ALREADY_FINAL`.  
**Response `422`:** `DISPUTE_INVALID_TRANSITION`.

---

### `POST /api/disputes/:disputeId/resolve`

Transitions a dispute: `OPEN` or `ESCALATED` → `RESOLVED`.

**Request body:** `{ "resolution": "string (optional)" }`

**Response `200`:** `{ "dispute": {...} }`  
**Response `409`:** `DISPUTE_ALREADY_FINAL`.  
**Response `422`:** `DISPUTE_INVALID_TRANSITION`.

---

### `POST /api/disputes/:disputeId/withdraw`

Transitions a dispute: `OPEN` or `ESCALATED` → `WITHDRAWN`.

**Response `200`:** `{ "dispute": {...} }`  
**Response `409`:** `DISPUTE_ALREADY_FINAL`.  
**Response `422`:** `DISPUTE_INVALID_TRANSITION`.

---

## Users

All routes require a bearer token. Write requests are rate-limited.

### `DELETE /api/users/me`

Anonymizes the caller's PII in Hasura (nulls email, name, phone, photo, summary, location, country code; sets `deleted_at`) and hard-deletes the Firebase Auth account. The database row is kept for foreign key integrity; all data attached to it is anonymized. Appends an `account.deleted` changelog entry keyed by the caller's uid.

**Response `200`:** `{ "success": true, "deleted": true }`  
**Response `502`:** Hasura anonymization failed.

---

### `POST /api/users/reviews`

Creates a review from the authenticated user (reviewer) for another user (reviewee). Self-reviews are rejected.

**Request body:**
```json
{
  "revieweeId": "string (UUID)",
  "rating": "integer 1–5",
  "comment": "string (optional)"
}
```

**Response `201`:** `{ "success": true, "reviewId": "uuid" }`  
**Response `400`:** Invalid payload or self-review attempt.

---

## Sync User

### `POST /api/sync-user`

Upserts the authenticated caller's profile into the Hasura `users` table. Called on login — inserts a new row or updates `first_name`/`last_name` on email conflict.

**Auth:** Bearer token required.

**Request body (optional):**
```json
{ "first_name": "string", "last_name": "string" }
```

**Response `200`:** `{ "success": true, "synced": true, "user": { "id": "...", "email": "...", ... } }`  
**Response `502`:** Hasura upsert failed.

---

## Recovery Codes

### `POST /api/auth/recovery-codes`

Generates a fresh set of 10 one-time MFA recovery codes for the authenticated user, replacing any existing codes. Only SHA-256 hashes are stored; the plaintext codes are returned once and never again.

**Auth:** Bearer token required.

**Response `201`:** `{ "codes": ["a1b2c-3d4e5", ...] }` (10 codes).

---

### `POST /api/auth/recovery-codes/redeem`

Intentionally unauthenticated — used when the user is locked out at the 2FA challenge. Consumes a matching unused recovery code (marks it used) and removes the user's enrolled MFA factors so they can re-enroll.

**Auth:** None.

**Request body:**
```json
{ "email": "string (email)", "code": "string (1–64 chars)" }
```

**Response `200`:** `{ "success": true }`  
**Response `400`:** Invalid payload or bad/used recovery code.

---

## Admin — Users

Requires a bearer token with `role === "admin"` (or Hasura JWT claim `x-hasura-role === "admin"`).

### `GET /api/admin/users`

Returns the full user directory from Hasura (id, email, first/last name, join date, updated date), ordered by most recently joined.

**Response `200`:** `{ "users": [{ "id": "...", "email": "...", "firstName": "...", "lastName": "...", "joinedDate": "...", "updatedAt": "..." }, ...] }`

---

## Analytics

Requires admin role. See [ANALYTICS_ACCESS_MODEL.md](ANALYTICS_ACCESS_MODEL.md).

### `GET /api/analytics`

Platform-wide operator analytics. Aggregates all escrow transactions with no per-user filter. Results are cached in-process for 2 minutes per unique date range (`X-Cache: HIT/MISS`).

**Query params:** `start` (ISO date, optional — default 30 days before `end`), `end` (ISO date, optional — default now). Max range: 366 days.

**Response `200`:**
```json
{
  "escrowChartData": [
    {
      "date": "2024-01-01",
      "volume": 50000,
      "escrowsCreated": 20,
      "escrowsCompleted": 15,
      "disputes": 1,
      "disputeRate": 5.0,
      "avgReleaseHours": 48.3
    }
  ],
  "assetBreakdown": [
    {
      "currency": "USDC",
      "volume": 1000000,
      "completedVolume": 850000,
      "escrowsCreated": 500,
      "escrowsCompleted": 400
    }
  ],
  "platformHealth": {
    "totalVolumeUsd": 1000000,
    "activeEscrows": 42,
    "totalCreated": 500,
    "totalCompleted": 400,
    "totalDisputes": 15,
    "completionRate": 80.0,
    "avgReleaseHours": 36.7,
    "totalValueLockedUsd": 500000
  },
  "hasData": true
}
```

**Response `400`:** Invalid date range.  
**Response `502`:** Hasura query failed.

---

## Error format

All error responses use a consistent envelope:

```json
{
  "error": {
    "code": "MACHINE_READABLE_CODE",
    "message": "Human-readable description"
  }
}
```

Some responses include an additional `details` field for validation errors (from Zod `.flatten()`).

---

## Route × auth quick reference

| Method | Path | Auth |
|--------|------|------|
| GET | `/health` | None |
| GET | `/health/deep` | None |
| GET | `/health/dispute-resolver-balance` | None |
| GET | `/health/stores` | None |
| POST | `/api/listings/risk-check` | Bearer token |
| POST | `/api/listings` | Bearer token |
| PATCH | `/api/listings/:id` | Bearer token |
| DELETE | `/api/listings/:id` | Bearer token |
| POST | `/api/saved-searches` | Bearer token |
| GET | `/api/saved-searches` | Bearer token |
| DELETE | `/api/saved-searches/:id` | Bearer token |
| POST | `/api/watchlist` | Bearer token |
| GET | `/api/watchlist` | Bearer token |
| DELETE | `/api/watchlist/:listingId` | Bearer token |
| POST | `/api/watchlist/price-check` | Bearer token |
| POST | `/webhooks/escrow-status` | HMAC-SHA256 signature |
| POST | `/api/refunds/claim` | Bearer token |
| GET | `/api/refunds/claim/:refundId` | Bearer token |
| POST | `/api/transfers/initiate` | Bearer token |
| POST | `/api/transfers/:transferId/accept` | Bearer token |
| POST | `/api/transfers/:transferId/cancel` | Bearer token |
| GET | `/api/transfers/:transferId` | Bearer token |
| POST | `/api/changelog` | Bearer token |
| GET | `/api/changelog/resource/:resourceId` | Bearer token |
| GET | `/api/changelog/:entryId` | Bearer token |
| DELETE | `/api/changelog/:entryId` | Bearer token |
| PUT | `/api/changelog/:entryId` | Bearer token (always 409) |
| PATCH | `/api/changelog/:entryId` | Bearer token (always 409) |
| POST | `/api/disputes` | Bearer token |
| GET | `/api/disputes/escrow/:escrowId` | Bearer token |
| GET | `/api/disputes/mine` | Bearer token |
| GET | `/api/disputes/sla/breaches` | Bearer token |
| GET | `/api/disputes/metrics` | Bearer token |
| GET | `/api/disputes/:disputeId` | Bearer token |
| POST | `/api/disputes/:disputeId/escalate` | Bearer token |
| POST | `/api/disputes/:disputeId/resolve` | Bearer token |
| POST | `/api/disputes/:disputeId/withdraw` | Bearer token |
| DELETE | `/api/users/me` | Bearer token |
| POST | `/api/users/reviews` | Bearer token |
| POST | `/api/sync-user` | Bearer token |
| POST | `/api/auth/recovery-codes` | Bearer token |
| POST | `/api/auth/recovery-codes/redeem` | None (intentional) |
| GET | `/api/admin/users` | Bearer token + admin role |
| GET | `/api/analytics` | Bearer token + admin role |
