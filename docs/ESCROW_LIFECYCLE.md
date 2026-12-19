# Escrow Lifecycle and Status Mapping

This document describes the full lifecycle of a TrueStub escrow from listing creation through funding, release, dispute, and refund. It covers how Trustless Work status values are normalized, how the dispute state machine works, and how escrow funds move at each stage.

---

## Overview

TrueStub escrows run on [Trustless Work](https://docs.trustlesswork.com)'s hosted smart contracts on the Stellar network. The backend does not deploy or manage contracts directly — it integrates with Trustless Work's API to fund, release, and cancel escrows, and receives status updates via signed webhook deliveries.

The authoritative escrow status lives in the `escrow_transactions` Hasura table, keyed by `contract_id` (the Stellar contract address). Every status write goes through `POST /webhooks/escrow-status`.

---

## Lifecycle stages

```
Ticket listed
      │
      ▼
Escrow created  ──────────────────────────────► cancelled / expired
      │
      ▼
Escrow funded (buyer deposits USDC)
      │
      ├──► Escrow completed (seller delivers)
      │          │
      │          ▼
      │    Escrow released (funds disbursed to seller)
      │
      └──► Dispute opened
                 │
                 ├──► Dispute escalated
                 │          │
                 │          └──► Dispute resolved ──► Refund claimed (buyer)
                 │                                 └──► Release (seller)
                 │
                 ├──► Dispute resolved (directly)
                 │          │
                 │          └──► Refund claimed (buyer)
                 │          └──► Release (seller)
                 │
                 └──► Dispute withdrawn ──► Escrow continues
```

---

## Escrow status values

### Trustless Work → stored status mapping

The webhook handler (`apps/backend/src/routes/webhooks.ts`) normalizes incoming status values before writing to Postgres. The mapping is case-insensitive.

| Trustless Work value | Stored status | Description |
|----------------------|---------------|-------------|
| `created`, `pending` | `pending` | Escrow contract exists but no funds deposited |
| `funded`, `active`, `in_progress` | `funded` | Buyer has deposited funds; escrow is active |
| `completed`, `complete` | `completed` | Seller has delivered; awaiting fund release |
| `released` | `released` | Funds disbursed to seller; transaction complete |
| `disputed`, `in_review` | `disputed` | A dispute has been raised against this escrow |
| `resolved` | `resolved` | Dispute resolved; outcome pending execution |
| `cancelled`, `failed` | `cancelled` | Escrow cancelled before funding, or failed |
| `expired` | `expired` | Escrow reached its expiry without completion |
| `refunded` | `refunded` | Funds returned to buyer |

Any status not in this table is rejected with `400` and fires a Sentry alert (`webhook.unmapped_status`). This signals that Trustless Work has introduced a new status value that needs to be added to `STATUS_MAP` in `src/routes/webhooks.ts`.

---

## Listing price lock

Once a buyer has committed funds to an escrow, the associated listing is locked. A database trigger (`trg_enforce_listing_price_lock` in migration `004`) prevents any `UPDATE` that changes `price`, `bundle_price`, `ticket_quantity`, `allow_partial_purchase`, or `promotion_percent` on a listing that has an active or completed escrow. The error code returned is `check_violation`. Sellers must create a new listing instead of editing a locked one.

---

## Dispute state machine

Disputes are opened against an escrow and progress through a state machine enforced by `DisputeService` (`apps/backend/src/services/dispute.service.ts`).

### States

| State | Description |
|-------|-------------|
| `OPEN` | Dispute has been raised; pending review |
| `ESCALATED` | Arbitrator has elevated the case for further review |
| `RESOLVED` | Dispute resolved; outcome recorded (final) |
| `WITHDRAWN` | Disputant withdrew the case (final) |

`RESOLVED` and `WITHDRAWN` are final states — no further transitions are possible.

### Transitions

```
         ┌─────────────────────────────────────────────────────────┐
         │                  DISPUTE STATE MACHINE                  │
         │                                                         │
         │   (open dispute)                                        │
         │        │                                                │
         │        ▼                                                │
         │     [OPEN] ─────── escalate ──────► [ESCALATED]        │
         │        │                                │               │
         │        │ resolve                        │ resolve       │
         │        │                                │               │
         │        ▼                                ▼               │
         │     [RESOLVED] ◄──────────────── [RESOLVED]            │
         │                                                         │
         │     [OPEN]      ─── withdraw ──► [WITHDRAWN]  (final)  │
         │     [ESCALATED] ─── withdraw ──► [WITHDRAWN]  (final)  │
         │                                                         │
         └─────────────────────────────────────────────────────────┘
```

| From | Event | To | Notes |
|------|-------|----|-------|
| `OPEN` | `escalate` | `ESCALATED` | Arbitrator elevates the case |
| `OPEN` | `resolve` | `RESOLVED` | Arbitrator resolves directly |
| `OPEN` | `withdraw` | `WITHDRAWN` | Disputant withdraws |
| `ESCALATED` | `resolve` | `RESOLVED` | Arbitrator resolves after escalation |
| `ESCALATED` | `withdraw` | `WITHDRAWN` | Disputant withdraws after escalation |

Invalid transitions return `422 DISPUTE_INVALID_TRANSITION`. Attempts to transition from a final state return `409 DISPUTE_ALREADY_FINAL`.

### Concurrency

Each `disputeId` is processed under a per-key async lock inside `DisputeService`. Two concurrent requests for the same dispute execute sequentially — the second reads the state written by the first and is rejected with the appropriate error code. This serializes calls within a single process; cross-instance safety depends on Postgres as the durable store (migration `010`).

---

## Escalated dispute SLA

A dispute that sits in `ESCALATED` with no arbitrator action is an operational risk — the escrow funds cannot move until the dispute is resolved or withdrawn. The SLA policy is:

- **SLA threshold:** 30 days in `ESCALATED` state.
- **Detection:** `GET /api/disputes/sla/breaches` lists all ESCALATED disputes past the SLA window and appends a `DISPUTE_SLA_BREACH` changelog entry for each.
- **Policy:** Manual intervention. The backend surfaces the breached disputes and fires alerts; it does not auto-resolve or auto-withdraw. Funds are never moved automatically.
- **SLA clock:** Anchored on `escalatedAt` (set when the dispute enters `ESCALATED`).
- **Alert severity:** `warning` for disputes between 30 and 59 days; `critical` at 60 days or more.

Breached disputes remain in `ESCALATED` and can still be resolved or withdrawn by either party — the SLA breach flag does not freeze the dispute state machine.

---

## Dispute-to-refund flow

When a dispute resolves in the buyer's favor, the full flow is:

1. `POST /api/disputes` — open dispute (`OPEN`)
2. `POST /api/disputes/:id/escalate` — optional escalation (`ESCALATED`)
3. `POST /api/disputes/:id/resolve` — resolve dispute (`RESOLVED`)
4. `POST /api/refunds/claim` — claim refund on-chain via Trustless Work API
5. Trustless Work delivers a `refunded` webhook → stored status becomes `refunded`

Every state transition in steps 1–3 is recorded in the write-once changelog audit log.

The refund endpoint is idempotent: a second call with the same `refundId` returns the existing claim record rather than attempting a second on-chain transaction. On-chain failures are retried up to 5 times total; after that the refund moves to `REFUND_NEEDS_MANUAL_INTERVENTION` and an operator must intervene.

---

## Audit trail

Every dispute transition is recorded in the `changelog` table (migration `012`) via `ChangelogService`. Each entry is immutable after creation. The `resourceId` for dispute entries is the `disputeId`; the `resourceId` for escrow-level entries is the `escrowId`.

Retrieve the full audit history for an escrow:

```
GET /api/changelog/resource/:escrowId
```

Retrieve entries for a specific dispute:

```
GET /api/changelog/resource/:disputeId
```

---

## Database tables

| Table | Migration | Description |
|-------|-----------|-------------|
| `escrow_transactions` | Hasura-managed | Escrow records including `contract_id` and `status` |
| `ticket_listings` | `004` | Ticket listings; subject to escrow price lock |
| `disputes` | `010` | Dispute records with state, timestamps, and resolution |
| `ownership_transfers` | `010` | Ticket ownership transfer records |
| `processed_webhook_events` | `010` | Webhook delivery dedup keys (pruned after 24 h) |
| `refund_claims` | `013` | Idempotent refund claim records |

---

## Status flow diagram (combined)

```
ticket_listings.status
  available ──► (escrow created) ──► unavailable

escrow_transactions.status
  pending
    └──► funded
           ├──► completed
           │      └──► released            ← seller paid; flow complete
           ├──► disputed
           │      └──► resolved
           │             ├──► refunded     ← buyer refunded via /api/refunds/claim
           │             └──► released     ← seller paid after dispute resolved
           ├──► cancelled                  ← cancelled before/during funding
           ├──► expired                    ← passed expiry without completion
           └──► refunded                   ← funds returned to buyer

disputes.state (overlaid on a funded/disputed escrow)
  OPEN ──► ESCALATED ──► RESOLVED
       └──────────────► WITHDRAWN
       └──────────────────────────► (from ESCALATED) WITHDRAWN
```

---

## Related documentation

- [WEBHOOK_SETUP.md](WEBHOOK_SETUP.md) — how status updates arrive via webhook
- [API_REFERENCE.md](API_REFERENCE.md) — full endpoint reference for disputes, refunds, and changelog
- [RUNBOOKS.md](RUNBOOKS.md) — operator runbooks for stuck escrows and manual refund intervention
- [CHANGELOG_TAXONOMY.md](CHANGELOG_TAXONOMY.md) — full list of changelog entry types used in the audit trail
- [dispute-resolver-key-rotation.md](dispute-resolver-key-rotation.md) — rotating the dispute-resolver Stellar signing key
