# Contract-Level Event Schema

> Closes #822 — _contract: add contract-level event schema documentation for backend/indexer_

TrueStub does not operate a custom on-chain Soroban contract. All escrow logic
runs through **Trustless Work's hosted escrow contracts** via the
`@trustless-work/escrow` SDK. The `contracts/contracts/hello-world/` directory
contains a placeholder that nothing in the application calls; see
`contracts/DESIGN.md` for the rationale.

Events therefore originate in two ways:

1. **Webhook deliveries** — Trustless Work pushes escrow lifecycle status
   changes to the backend via signed HTTP POST.
2. **Indexer queries** — the frontend reads escrow state directly from Trustless
   Work's indexer API via SDK hooks.

An **application-level changelog** (write-once) also records every lifecycle
event as an auditable entry in `apps/frontend/src/lib/changelog/escrow-changelog.ts`
and mirrored on the backend via `apps/backend/src/services/changelog.service.ts`.

---

## 1. Webhook event payload

**Route:** `POST /webhooks/escrow-status`  
**Source:** `apps/backend/src/routes/webhooks.ts`

Every delivery from Trustless Work must include a valid HMAC-SHA256 signature
(see [Security Checklist](./security-checklist.md#webhook-authentication)).

### Schema

| Field               | Type     | Required | Description |
|---------------------|----------|----------|-------------|
| `contractId`        | `string` | ✅        | The Trustless Work escrow contract ID (`C...`). Primary key used to update `escrow_transactions`. |
| `engagementId`      | `string` | ❌        | Application-level engagement/listing ID. Falls back to `contractId` when absent. |
| `status`            | `string` | ✅        | New lifecycle status (see [Status normalization](#2-status-normalization) below). |
| `amount`            | any      | ❌        | Escrow amount in the token's natural units. |
| `currency`          | any      | ❌        | Token symbol, e.g. `"USDC"`, `"EURC"`, `"XLM"`. |
| `recipientEmail`    | any      | ❌        | Notification target — email address. |
| `recipientName`     | any      | ❌        | Notification target — display name. |
| `recipientPushToken`| any      | ❌        | Push notification token. |
| `role`              | any      | ❌        | Escrow role of the notification target. |

**Deduplication fields** — the backend also inspects these optional fields to
derive a stable delivery ID for replay protection:

| Field        | Type     | Description |
|--------------|----------|-------------|
| `eventId`    | `string` | Preferred explicit event ID. |
| `event_id`   | `string` | Alias for `eventId`. |
| `id`         | `string` | Fallback if neither of the above is present. |
| `deliveryId` | `string` | Secondary fallback. |
| `delivery_id`| `string` | Alias for `deliveryId`. |

When none of these fields are present, the backend derives a stable dedup key
by HMAC-hashing the raw request body. Processed IDs are stored in the
`processed_webhook_events` table (created in migration `010`) with a 24-hour
TTL.

---

## 2. Status normalization

The backend normalizes Trustless Work status strings to internal values via
`STATUS_MAP` before writing to `escrow_transactions.status`.

| Incoming status (Trustless Work) | Stored internally | Notes |
|----------------------------------|-------------------|-------|
| `created`                        | `pending`         | Escrow initialized; not yet funded. |
| `funded`                         | `funded`          | Escrow funded on-chain. |
| `active`                         | `funded`          | Alias used in some TW payload variants. |
| `completed`                      | `completed`       | All milestones approved. |
| `released`                       | `released`        | Funds released to service provider. |
| `disputed`                       | `disputed`        | Dispute opened on-chain. |
| `resolved`                       | `resolved`        | Dispute resolved; funds distributed. |
| `cancelled`                      | `cancelled`       | Escrow cancelled. |
| `expired`                        | `expired`         | Escrow expired without activity. |
| `refunded`                       | `refunded`        | Funds returned to buyer. |
| `pending` _(alias)_              | `pending`         | Webhook variant. |
| `complete` _(alias)_             | `completed`       | Webhook variant. |
| `in_progress` _(alias)_          | `funded`          | Webhook variant. |
| `in_review` _(alias)_            | `disputed`        | Webhook variant. |
| `failed` _(alias)_               | `cancelled`       | Webhook variant. |

Any value **not in this table** returns HTTP 400 and fires a Sentry alert tagged
`webhook.unmapped_status`. This almost always signals a new Trustless Work
status value that requires a mapping addition rather than a malformed request.

---

## 3. Indexer query API

The frontend queries Trustless Work's hosted indexer directly through SDK hooks
defined in `apps/frontend/src/lib/trustless-work/hooks/useEscrow.ts`.

| Hook method       | SDK function                             | Description |
|-------------------|------------------------------------------|-------------|
| `getBySigner`     | `useGetEscrowsFromIndexerBySigner`       | All escrows where the connected wallet is a signer. |
| `getByRole`       | `useGetEscrowsFromIndexerByRole`         | All escrows for a specific role (e.g. `approver`, `serviceProvider`). |
| `getByContractIds`| `useGetEscrowFromIndexerByContractIds`   | Batch fetch by contract ID array. |

Response type: `GetEscrowsFromIndexerResponse` from `@trustless-work/escrow/types`,
re-exported from `apps/frontend/src/lib/trustless-work/types.ts`.

Supported indexer query parameter types (re-exported from
`apps/frontend/src/lib/trustless-work/types.ts`):

- `GetEscrowsFromIndexerBySignerParams`
- `GetEscrowsFromIndexerByRoleParams`
- `GetEscrowFromIndexerByContractIdsParams`

---

## 4. Application-level changelog event schema

Every escrow lifecycle event is additionally recorded as a write-once entry in
the application changelog. The canonical type is defined in
`apps/frontend/src/lib/changelog/escrow-changelog.ts`.

### `ChangelogEntry` interface

```typescript
interface ChangelogEntry {
  readonly id: string;          // UUID or caller-supplied opaque string — must be globally unique
  readonly contractId: string;  // Trustless Work escrow contract ID (C...)
  readonly kind: ChangelogEventKind;
  readonly description: string; // Human-readable summary
  readonly createdAt: string;   // ISO-8601, set at creation, never updated
  readonly actor: string;       // Wallet address of the triggering party
  readonly txHash?: string;     // Optional on-chain transaction hash
  readonly metadata?: Readonly<Record<string, unknown>>;
}
```

### `ChangelogEventKind` values

| Kind                       | Trigger |
|----------------------------|---------|
| `ESCROW_CREATED`           | Escrow deployed on-chain. |
| `ESCROW_FUNDED`            | Buyer funds the escrow. |
| `MILESTONE_APPROVED`       | Approver marks a milestone complete. |
| `MILESTONE_STATUS_CHANGED` | Milestone status updated (any change). |
| `FUNDS_RELEASED`           | Platform releases funds to service provider. |
| `DISPUTE_STARTED`          | Dispute opened by a party. |
| `DISPUTE_RESOLVED`         | Arbitrator resolves a dispute. |
| `TRANSFER_INITIATED`       | Ownership transfer requested by seller. |
| `TRANSFER_COMPLETED`       | Buyer accepts the ownership transfer. |
| `TRANSFER_CANCELLED`       | Either party cancels the transfer. |
| `REFUND_CLAIMED`           | Buyer initiates a refund claim. |
| `ESCROW_CANCELLED`         | Escrow cancelled before or after funding. |
| `CUSTOM`                   | Arbitrary operational event. |

**Immutability contract:** entries are append-only. Calling
`updateChangelogEntry()` always throws `ChangelogImmutabilityError`. To correct
an entry, remove it and append a new one (remove-and-recreate pattern).

The backend changelog (`apps/backend/src/services/changelog.service.ts`) shares
the same event taxonomy, sourced from
`apps/backend/src/services/changelog-taxonomy.ts`. Dispute transition events
(`DISPUTE_EVENT_ENTRY_TYPES`) feed into it on every state change.

### Audit store events

The changelog store also emits a `ChangelogStoreEvent` on every mutation:

| Type               | Emitted when |
|--------------------|--------------|
| `ENTRY_APPENDED`   | A new entry is successfully written. |
| `ENTRY_REMOVED`    | An entry is removed (prior to a corrective re-append). |
| `CHANGELOG_CLEARED`| The store is fully reset (admin/test only). |

---

## 5. Related files

| File | Purpose |
|------|---------|
| `apps/backend/src/routes/webhooks.ts` | Webhook handler, `STATUS_MAP`, HMAC verification, dedup logic |
| `apps/frontend/src/lib/changelog/escrow-changelog.ts` | Frontend changelog types and store |
| `apps/backend/src/services/changelog.service.ts` | Backend write-once changelog |
| `apps/backend/src/services/changelog-taxonomy.ts` | Shared event taxonomy |
| `apps/frontend/src/lib/trustless-work/hooks/useEscrow.ts` | Indexer query hooks |
| `apps/frontend/src/lib/trustless-work/types.ts` | SDK type re-exports |
| `apps/backend/src/db/migrations/010_persistent_state_stores.sql` | `processed_webhook_events` table |
