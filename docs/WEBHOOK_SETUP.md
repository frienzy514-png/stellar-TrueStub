# Webhook Setup and Local Simulation Guide

This guide covers how the Trustless Work escrow-status webhook is wired, how to configure it, and how to simulate deliveries locally without a real testnet event.

---

## Overview

Trustless Work delivers escrow status updates as signed HTTP POST requests. TrueStub has two entry points for these:

| Entry point | File | Role |
|-------------|------|------|
| Backend | `apps/backend/src/routes/webhooks.ts` | Authoritative handler — verifies HMAC, writes status to Postgres, fires notifications |
| Frontend pass-through | `apps/frontend/src/app/webhooks/escrow-status/route.ts` | Forwards the raw body and signature header unchanged to the backend |

The backend handler is the only code that writes `escrow_transactions.status`. The frontend pass-through exists so webhook registrations that point at the frontend domain keep working. It relays the backend's HTTP status back to Trustless Work, so retries still fire on 5xx.

---

## Registration

Register the delivery URL in the Trustless Work dashboard (or via their API). Point it at either:

- **Direct backend:** `https://<your-backend-host>/webhooks/escrow-status`
- **Via frontend:** `https://<your-frontend-host>/webhooks/escrow-status`

For production registration steps, see [MAINNET_CHECKLIST.md](MAINNET_CHECKLIST.md).

---

## Environment variables

### Backend (`apps/backend/.env`)

| Variable | Required | Description |
|----------|----------|-------------|
| `TRUSTLESS_WORK_WEBHOOK_SECRET` | Yes | HMAC signing key. Every delivery is rejected without it. For local dev any string works; for production use `openssl rand -hex 32` and register the value with Trustless Work. |
| `TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS` | No | Defense-in-depth IP allowlist. Comma-separated IPv4/IPv6 addresses or CIDR ranges. Unset = only HMAC is enforced (the default). Trustless Work does not publish stable source IPs, so only set this for known fixed peers such as your load balancer or the frontend's egress address. |

### Frontend (`apps/frontend/.env`)

| Variable | Required | Description |
|----------|----------|-------------|
| `BACKEND_URL` | Yes (for pass-through) | Backend base URL the pass-through forwards to, e.g. `http://localhost:4000`. |

---

## Request format

Trustless Work signs every delivery with HMAC-SHA256 and sets one of these headers:

- `x-trustless-work-signature`
- `x-webhook-signature`
- `x-signature`

The value is either a bare hex digest or `sha256=<hex>`. The backend accepts both forms.

**Payload fields:**

| Field | Type | Required | Description |
|-------|------|----------|-------------|
| `contractId` | string | Yes | Stellar contract address used as the `escrow_transactions` lookup key |
| `status` | string | Yes | Escrow status from Trustless Work — see the status map below |
| `engagementId` | string | No | Engagement ID; falls back to `contractId` if omitted |
| `amount` | any | No | Escrow balance amount |
| `currency` | any | No | Currency code (e.g. `USDC`) |
| `recipientEmail` | any | No | Recipient email for notification |
| `recipientName` | any | No | Recipient display name |
| `recipientPushToken` | any | No | Push notification token |
| `role` | any | No | `"buyer"` or `"seller"` |
| `eventId` / `event_id` / `id` / `deliveryId` / `delivery_id` | string | No | Explicit dedup key; generated from a hash of the raw body if omitted |

---

## Status mapping

The backend normalizes Trustless Work status values before writing to Postgres:

| Received from Trustless Work | Stored as |
|------------------------------|-----------|
| `created`, `pending` | `pending` |
| `funded`, `active`, `in_progress` | `funded` |
| `completed`, `complete` | `completed` |
| `released` | `released` |
| `disputed`, `in_review` | `disputed` |
| `resolved` | `resolved` |
| `cancelled`, `failed` | `cancelled` |
| `expired` | `expired` |
| `refunded` | `refunded` |

Any status not in this table returns `400` and fires a Sentry alert tagged `webhook.unmapped_status`. This almost always means Trustless Work introduced a new status value that needs to be added to `STATUS_MAP` in `apps/backend/src/routes/webhooks.ts`.

---

## Security model

**HMAC-SHA256 (always enforced)**

The raw request body is captured before JSON parsing using `captureRawBody` middleware (`src/middleware/rawBody.ts`). The backend computes `HMAC-SHA256(body, TRUSTLESS_WORK_WEBHOOK_SECRET)` and compares it in constant time against the signature header. Any mismatch returns `401`.

> The raw body must not be re-serialized before verification. `express.json` is configured as `express.json({ verify: captureRawBody })` in `src/index.ts` — do not add middleware that reads or streams the body before this.

**IP allowlist (optional, defense-in-depth)**

When `TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS` is set, requests from IPs outside the list are rejected with `403` before HMAC is even checked. The list is parsed once and cached; it is re-parsed only if the value changes at runtime. IPv4-mapped IPv6 addresses (`::ffff:x.x.x.x`) are automatically normalized to plain IPv4.

---

## Duplicate delivery protection

Trustless Work may retry a delivery it believes failed. The backend guards against duplicate notifications by recording each processed delivery in the `processed_webhook_events` Postgres table (migration `010`). The dedup key is the payload's `eventId` (or a deterministic hash of the raw body if no ID is present). The database primary key makes the check atomic across multiple backend instances.

Rows older than 24 hours are pruned hourly by a background job started in `startServer()`.

A replayed delivery returns `200 { success: true, duplicate: true }` without re-applying the notification side effect.

---

## Simulating webhooks locally

The backend ships a simulator script that builds a correctly signed payload and POSTs it to a local backend instance. No real Trustless Work testnet event is needed.

**Prerequisites:** A running backend (`yarn dev` in `apps/backend`) with `TRUSTLESS_WORK_WEBHOOK_SECRET` set to any string.

**Run from the workspace root:**

```bash
# Default: one "completed" event to http://localhost:4000/webhooks/escrow-status
yarn workspace @truestub/backend simulate:webhook

# Or from apps/backend directly:
yarn simulate:webhook
```

**Common invocations:**

```bash
# Simulate a funded event for a specific contract
yarn simulate:webhook --status funded --contractId CAABC123XYZ

# Full field override
yarn simulate:webhook \
  --status completed \
  --contractId CAABC123XYZ \
  --engagementId eng-001 \
  --amount 250.00 \
  --currency USDC \
  --recipientEmail seller@example.com \
  --recipientName "Bob Seller" \
  --role seller

# Test the duplicate-delivery dedup guard (sends the same payload twice)
# The second delivery should return { duplicate: true }
yarn simulate:webhook --status disputed --duplicate

# Point at a different URL (e.g. via the frontend pass-through)
yarn simulate:webhook --url http://localhost:3000/webhooks/escrow-status

# Use a custom signing secret
yarn simulate:webhook --secret my-local-secret
```

**All available flags:**

| Flag | Default | Description |
|------|---------|-------------|
| `--status` | `completed` | Escrow status to send (any value in the status map) |
| `--contractId` | random hex | Stellar contract address or stub |
| `--engagementId` | `""` | Engagement ID |
| `--amount` | `150.00` | Amount string |
| `--currency` | `USDC` | Currency code |
| `--recipientEmail` | `buyer@example.com` | For notification side-effect path |
| `--recipientName` | `Alice Buyer` | Display name |
| `--role` | `buyer` | `"buyer"` or `"seller"` |
| `--url` | `http://localhost:${PORT}/webhooks/escrow-status` | Full endpoint URL |
| `--secret` | `TRUSTLESS_WORK_WEBHOOK_SECRET` env or `"dev-secret"` | HMAC signing secret |
| `--duplicate` | `false` | Send the same payload twice to test the dedup guard |
| `--pretty` | `true` | Pretty-print the response body |

The script exits `0` on HTTP 200 and `1` on any other status or network error, so it doubles as a quick post-setup smoke check.

**Environment variable overrides (all optional):**

| Variable | Description |
|----------|-------------|
| `TRUSTLESS_WORK_WEBHOOK_SECRET` | HMAC key (overridden by `--secret`) |
| `PORT` | Backend port (default 4000) |
| `SIMULATE_WEBHOOK_URL` | Full URL override (overridden by `--url`) |

---

## Expected behavior to verify

After a successful delivery:

| Scenario | Expected result |
|----------|-----------------|
| Unsigned delivery (no signature header) | `401 { "error": "Missing webhook signature header" }` |
| Wrong signature | `401 { "error": "Invalid webhook signature" }` |
| Valid delivery | `200 { "success": true, "rowsUpdated": 1, ... }` |
| Replayed delivery (same `eventId`) | `200 { "success": true, "duplicate": true }` — no duplicate notification |
| Unknown status value | `400 { "error": "Unknown status: <value>" }` |
| Missing `contractId` or `status` | `400 { "error": "Missing contractId or status" }` |

Check that valid deliveries write the mapped status to `escrow_transactions` using the Hasura console or the frontend's escrow views.

---

## Troubleshooting

**Every delivery returns 401**

`TRUSTLESS_WORK_WEBHOOK_SECRET` is not set or does not match what was registered with Trustless Work. Set it in `apps/backend/.env` and restart the backend. When using the simulator locally, pass the same value with `--secret`.

**Every delivery returns 500 with "Webhook secret is not configured"**

`TRUSTLESS_WORK_WEBHOOK_SECRET` is missing from the backend's environment. The backend started without it.

**Frontend pass-through returns 502**

`BACKEND_URL` is not set in the frontend's environment, or the backend is not reachable at that address.

**Duplicate deliveries are not being deduplicated**

The `processed_webhook_events` table may not exist. Run migrations: `yarn migrate:up` from `apps/backend`. Check that the payload contains an `eventId` field (or one of the alias field names). The simulator uses a fixed `eventId` with `--duplicate`, so the second delivery should always be caught.

**Status write succeeds but no notification is sent**

Notification failures do not affect the HTTP response — they are logged and captured in Sentry but the route still returns `200`. Check Sentry or backend logs for a notification error tagged to the delivery's `contractId`.

---

## Related documentation

- [ESCROW_LIFECYCLE.md](ESCROW_LIFECYCLE.md) — how escrow statuses map to lifecycle stages
- [API_REFERENCE.md](API_REFERENCE.md) — full `POST /webhooks/escrow-status` request/response reference
- [MAINNET_CHECKLIST.md](MAINNET_CHECKLIST.md) — production webhook registration and secret rotation
- [SECURITY.md](../SECURITY.md) — HMAC design rationale and IP allowlist decision
