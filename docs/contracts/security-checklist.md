# Escrow Contract Security Checklist

> Closes #824 — _contract: add security checklist for escrow contract_

This checklist documents the security controls currently in place across the
escrow integration, the rationale behind each one, and known gaps. It is
intended as a living reference — update it whenever a control is added,
changed, or removed.

---

## 1. Authentication and authorization

### ✅ Firebase ID token verification

**File:** `apps/backend/src/middleware/auth.ts`

All escrow-mutating backend routes are protected by `requireAuth`, which
verifies a Firebase ID token from the `Authorization: Bearer <token>` header.
The decoded token is stored in `res.locals.user`; nothing else populates it.

`requireAdmin` additionally enforces `role === "admin"` from the token's
claims. Claims are set server-side by Firebase and cannot be forged by a
client-supplied field.

`requireAuthForWrites` passes `GET`, `HEAD`, and `OPTIONS` through unauthenticated
and applies `requireAuth` to everything else.

### ✅ Caller identity derived from token only

**Files:** `apps/backend/src/routes/transfers.ts`, `apps/backend/src/routes/refunds.ts`

`claimedBy`, `fromOwner`, and equivalent identity fields are derived
exclusively from `res.locals.user.uid` — never from the request body. Comments
in both route files explicitly note:

> _"Never trust a client-supplied userId for authorization (#380)."_

### ✅ Dispute routes protected at the router level

**File:** `apps/backend/src/routes/disputes.ts`

`disputesRouter.use(requireAuth)` applies authentication to every dispute
endpoint, preventing bypass via unknown sub-paths.

---

## 2. Webhook authentication

### ✅ HMAC-SHA256 signature verification

**File:** `apps/backend/src/routes/webhooks.ts`

Every Trustless Work webhook delivery must carry a valid HMAC-SHA256 signature
of the raw request body, keyed with `TRUSTLESS_WORK_WEBHOOK_SECRET`. The
signature is accepted from any of:

- `x-trustless-work-signature`
- `x-webhook-signature`
- `x-signature`

A `sha256=` prefix is stripped before comparison.

### ✅ Timing-safe comparison

Signature comparison uses `crypto.timingSafeEqual` to prevent timing-oracle
attacks. Buffer lengths are compared first; mismatched lengths return `false`
immediately rather than leaking length information through the equal-length check.

### ✅ Replay / dedup protection

**Migration:** `010_persistent_state_stores.sql`

Processed delivery IDs are recorded in the `processed_webhook_events` Postgres
table. The unique primary key makes the claim atomic across backend instances.
Rows are pruned after 24 hours by a scheduled cleanup job
(`startProcessedWebhookEventCleanup`, hourly interval).

A replay of a valid signed delivery is acknowledged with HTTP 200 and
`{ duplicate: true }` without re-applying the notification side effect.

### ✅ Optional IP allowlist

**File:** `apps/backend/src/routes/webhooks.ts`, `apps/backend/src/middleware/webhookIpAllowlist.ts`

`TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS` accepts a comma-separated CIDR list. When
set, source IPs outside the list are rejected before the HMAC check runs. This
is defense-in-depth — HMAC is always enforced regardless of IP.

---

## 3. Transaction signing

### ✅ Build / sign / submit separation

Trustless Work's escrow endpoints return an **unsigned** Soroban transaction
(XDR). Signing is always performed by the party named in the payload:

- **Frontend users** sign their own transactions via their connected wallet
  (Freighter or WalletConnect via `@creit.tech/stellar-wallets-kit`). The
  backend never touches user private keys.
- **Dispute resolution** is the only operation the backend signs. It uses the
  `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` keypair exclusively for this purpose.

The three-step flow for backend-signed operations is:

```
1. POST /escrow/{type}/resolve-dispute       → { unsignedTransaction }
2. Sign XDR with TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET
3. POST /helper/send-transaction { signedXdr } → submitted to Stellar
```

### ✅ Secret key format validation

**File:** `apps/backend/src/config/env.ts`

`TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` is validated against the Stellar secret
key format (`/^S[A-Z2-7]{55}$/`) at startup. A malformed value prevents the
backend from booting rather than failing silently at dispute resolution time.

---

## 4. Mainnet guard

### ✅ Pre-submission network check

**File:** `apps/backend/src/lib/network-guard.ts`

`assertMainnetSubmissionAllowed()` is called immediately before every on-chain
refund submission. It refuses to submit to mainnet unless **both** conditions
hold:

- `NODE_ENV === "production"`
- The `CI` environment variable is falsy

A deployment is treated as mainnet when either `STELLAR_NETWORK=mainnet` **or**
`TRUSTLESS_WORK_API_URL` resolves to `api.trustlesswork.com`. This prevents a
misconfigured staging environment from moving real funds.

### ✅ Frontend / backend network consistency

**File:** `apps/frontend/src/lib/trustless-work/config.ts`

`assertNetworkMatchesBackend()` enforces that `NEXT_PUBLIC_TRUSTLESS_NETWORK`
(frontend) and `STELLAR_NETWORK` (backend) agree. A mismatch throws at startup
so a network misconfiguration is caught during deployment, not at the moment a
user submits a transaction (#414).

---

## 5. Idempotency and double-spend prevention

### ✅ Refund claims — unique constraint

**File:** `apps/backend/src/services/refund.service.ts`  
**Migration:** `013_refund_claims.sql`

`PostgresRefundStore.insertIfAbsent()` uses `ON CONFLICT DO NOTHING` on the
`refund_claims` primary key. Two concurrent requests for the same `refundId`
result in exactly one on-chain submission (#423, #516).

### ✅ Ownership transfers — unique constraint + row lock

**File:** `apps/backend/src/services/ownership-transfer.service.ts`

`PostgresOwnershipStore.insertIfAbsent()` uses `ON CONFLICT DO NOTHING` on
`transfer_id`. Finalization uses `SELECT … FOR UPDATE` so concurrent
`accept` / `cancel` calls for the same transfer serialize at the database level
and only one outcome is applied (#424, #517).

### ✅ Disputes — primary-key constraint + in-process mutex

**File:** `apps/backend/src/services/dispute.service.ts`

`insertIfAbsent` with a primary-key constraint prevents duplicate dispute
creation. All state transitions for a given `disputeId` additionally run under
`withDisputeLock`, a per-key async mutex (#540). The second concurrent caller
re-reads the state written by the first and receives `DISPUTE_ALREADY_FINAL` or
`DISPUTE_INVALID_TRANSITION` as appropriate.

> **Note:** The in-process mutex serializes within a single process only.
> Cross-instance safety still depends on the durable Postgres store. The
> backend enforces `BACKEND_REPLICAS=1` by default (see §6).

---

## 6. Single-instance guard

### ✅ Boot-time replica count check

**File:** `apps/backend/src/config/env.ts`

`BACKEND_REPLICAS` defaults to `1`. The backend refuses to start with
`BACKEND_REPLICAS > 1` unless `ALLOW_UNSAFE_MULTI_INSTANCE=true` is explicitly
set, acknowledging the risk of state divergence in dispute, changelog, and
idempotency stores (#541).

---

## 7. Input validation

### ✅ Zod schema validation on all routes

Every route handler validates the request body against a Zod schema before any
business logic runs. Validation errors return structured 400 responses.

### ✅ Stellar address format enforcement

**File:** `apps/backend/src/routes/refunds.ts`

Stellar addresses in request bodies are validated against
`/^[GC][A-Z2-7]{55}$/` at the schema level, so a malformed address is rejected
before it reaches the Trustless Work API.

### ✅ Refund amount vs. disputed balance check

**File:** `apps/backend/src/lib/trustless-work.ts`

`assertRefundAmountMatchesDisputedBalance()` compares the requested refund
amount against the escrow's actual disputed balance before any on-chain call,
with a small epsilon for floating-point noise. This catches mismatches locally
and avoids a wasted round-trip to Trustless Work (#322).

---

## 8. Financial operation monitoring

### ✅ Slow-operation alerts

**File:** `apps/backend/src/lib/financial-operation-monitor.ts`

All money-sensitive operations (`refund.claim`, `transfer.*`, `dispute.*`)
are wrapped in `trackFinancialOperation()`. Operations that exceed
`FINANCIAL_OPERATION_SLOW_MS` (default 5 000 ms) emit a Sentry warning tagged
`FINANCIAL_OPERATION_SLOW` and optionally fire `CRITICAL_ALERT_WEBHOOK_URL`.

### ✅ Dispute resolver wallet balance monitoring

**File:** `apps/backend/src/config/env.ts`

`DISPUTE_RESOLVER_WALLET_ADDRESS` (validated as a Stellar `G...` address) and
`DISPUTE_RESOLVER_LOW_BALANCE_THRESHOLD` (nonnegative number) configure a
balance monitor that alerts when the platform's dispute-resolver wallet falls
below threshold. This prevents silent failure of on-chain dispute resolution
due to insufficient XLM for transaction fees (#420, #526).

### ✅ Bounded retry with backoff

**File:** `apps/backend/src/lib/trustless-work.ts`

On-chain refund submissions retry up to `MAX_REFUND_ATTEMPTS = 5` times with
exponential backoff (`REFUND_RETRY_BASE_BACKOFF_MS = 1 000 ms`, capped at
`MAX_REFUND_BACKOFF_MS = 30 000 ms`). After the budget is exhausted,
`TrustlessWorkRetryExhaustedError` is thrown and the refund is marked as
requiring manual intervention (#329).

---

## 9. Price integrity

### ✅ Listing price lock trigger

**Migration:** `004_create_ticket_listings.sql`

The database trigger `trg_enforce_listing_price_lock` prevents a seller from
modifying an active listing's price, ticket quantity, or bundle price once a
`funded`, `active`, or `completed` escrow exists against it. This guards
against a seller changing terms after a buyer has committed funds (#406).

---

## 10. Known gaps

| Gap | Detail | Reference |
|-----|--------|-----------|
| No on-chain ticket transfer proof | Funds are released on milestone approval; there is no on-chain verification that the ticket itself changed hands. | `contracts/DESIGN.md` |
| Single dispute resolver key | The `disputeResolver` role is a single hardcoded wallet. No multi-party arbitration or key rotation flow exists beyond `docs/dispute-resolver-key-rotation.md`. | `contracts/DESIGN.md` |
| No anti-scalping enforcement | No price cap or single-resale limit is enforced at the contract or application layer. | `contracts/DESIGN.md` |
| No event-issuer royalties | Secondary sales produce no on-chain cut for the original issuer. | `contracts/DESIGN.md`, `docs/contracts/fee-royalty-handling.md` |
| Cross-instance dispute serialization | The in-process mutex in `DisputeService` does not protect against concurrent transitions on separate backend instances. Mitigated by `BACKEND_REPLICAS=1` default but not enforced at the infrastructure level. | `dispute.service.ts` §concurrency |
| No pre-funding cancellation | There is no backend route that calls Trustless Work's cancel endpoint while an escrow is in the `pending` state. See `docs/contracts/cancellation-before-funding.md`. | Issue #825 |

---

## 11. Related files

| File | Purpose |
|------|---------|
| `apps/backend/src/middleware/auth.ts` | `requireAuth`, `requireAdmin`, `requireAuthForWrites` |
| `apps/backend/src/routes/webhooks.ts` | HMAC verification, IP allowlist, replay dedup |
| `apps/backend/src/lib/network-guard.ts` | Mainnet submission guard |
| `apps/frontend/src/lib/trustless-work/config.ts` | Frontend/backend network consistency check |
| `apps/backend/src/services/refund.service.ts` | Refund idempotency |
| `apps/backend/src/services/ownership-transfer.service.ts` | Transfer idempotency and row locking |
| `apps/backend/src/services/dispute.service.ts` | Dispute state machine, concurrency mutex |
| `apps/backend/src/lib/trustless-work.ts` | Amount validation, retry budget, backoff |
| `apps/backend/src/lib/financial-operation-monitor.ts` | Slow-operation and balance alerting |
| `apps/backend/src/config/env.ts` | Env validation, single-instance guard |
| `docs/MAINNET_CHECKLIST.md` | Pre-launch verification steps |
| `docs/dispute-resolver-key-rotation.md` | Dispute resolver key rotation runbook |
| `docs/contracts/fee-royalty-handling.md` | Fee structure and royalty gap |
| `docs/contracts/cancellation-before-funding.md` | Pre-funding cancellation gap and design |
