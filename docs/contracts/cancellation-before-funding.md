# Cancellation Path Before Funding

> Closes #825 — _contract: implement cancellation path before funding_

---

## Summary

There is currently **no implemented path** that cancels a Trustless Work escrow
while it is in the `pending` state (initialized on-chain but not yet funded).
The application records application-level transfer cancellations in Postgres,
and can receive a `cancelled` status via webhook if Trustless Work delivers one,
but no code path actively calls Trustless Work's cancel endpoint. This document
describes what exists, what is missing, and what a full implementation requires.

---

## 1. Escrow lifecycle — the pre-funding window

An escrow passes through these states on its way to being active:

```
initialized (local) → pending (on-chain, Trustless Work status: "created")
                                       ↓
                              funded (Trustless Work status: "funded")
                                       ↓
                      completed / disputed / cancelled / expired / released …
```

The **pre-funding window** is the period between escrow initialization (the
deployer call returns a `contractId`) and the buyer calling the fund endpoint.
During this window no funds are locked, so a cancellation is a low-risk
operation that only needs to update on-chain state and clean up the application
record.

---

## 2. What currently exists

### 2a. Application-layer ownership transfer cancellation

**File:** `apps/backend/src/services/ownership-transfer.service.ts`  
**Route:** `POST /api/transfers/:transferId/cancel`

The ownership transfer state machine has three states:

```
PENDING → ACCEPTED (buyer confirms)
        → CANCELLED (either party cancels)
```

Cancellation uses a Postgres `SELECT … FOR UPDATE` row lock so concurrent
`accept` / `cancel` calls serialize and only one outcome is applied. This is
the most complete cancellation implementation in the codebase.

This is an **application-layer record only** — it does not call Trustless Work's
API and does not change the on-chain escrow state.

### 2b. Dispute withdrawal

**File:** `apps/backend/src/services/dispute.service.ts`

`OPEN` and `ESCALATED` disputes can be `withdraw`n, reaching the final state
`WITHDRAWN`. This is a dispute-layer operation and also does not cancel the
underlying escrow on-chain.

### 2c. `ESCROW_CANCELLED` changelog event kind

**File:** `apps/frontend/src/lib/changelog/escrow-changelog.ts`

`ESCROW_CANCELLED` exists as a `ChangelogEventKind`, indicating the intent to
support this operation. No code path currently appends it.

### 2d. Inbound `cancelled` / `expired` webhook status

**File:** `apps/backend/src/routes/webhooks.ts`

The webhook handler maps both `cancelled` and `expired` from Trustless Work
into internal status values and writes them to `escrow_transactions.status`.
The backend can _receive_ a cancellation event passively, but cannot _initiate_
one.

### 2e. Frontend dispute state machine — `WITHDRAWN_BY_CLAIMANT`

**File:** `apps/frontend/src/lib/dispute/dispute-state-machine.ts`

The frontend state machine exposes `WITHDRAWN_BY_CLAIMANT` as a terminal state
reachable from `OPEN` via `withdrawDispute()`. This is an in-memory state
machine and does not call Trustless Work's API.

---

## 3. What is missing

The following pieces do not exist and are required for a complete pre-funding
cancellation path:

| Missing piece | Description |
|---------------|-------------|
| Backend cancel route | `POST /api/escrows/:contractId/cancel` — validates the escrow is `pending`, calls Trustless Work, updates status |
| Trustless Work cancel call | A call to the appropriate Trustless Work endpoint (`/escrow/{type}/cancel` or equivalent) with the signed XDR pattern |
| Caller authorization check | Verify the requesting user holds the `approver` role for this escrow (the buyer who initiated it) |
| Idempotency guard | An `ON CONFLICT DO NOTHING` check on `contractId` to prevent double-cancellation |
| Status pre-condition guard | Reject attempts to cancel an escrow that is already `funded`, `completed`, `disputed`, etc. |
| Changelog entry | Append an `ESCROW_CANCELLED` entry with the actor's address and optional `txHash` |
| Hasura status update | Write `cancelled` to `escrow_transactions.status` via `HasuraService` |
| Notification | Notify the relevant parties (seller and buyer) that the escrow was cancelled |
| Frontend cancel hook | A `cancelEscrow()` function in `apps/frontend/src/lib/trustless-work/hooks/useEscrow.ts` mirroring the existing `initialize`, `fund`, and `update` operations |

---

## 4. Recommended implementation

### 4a. Backend route

```
POST /api/escrows/:contractId/cancel
Authorization: Bearer <firebase-id-token>
```

Steps inside the handler:

1. **Authenticate** — `requireAuth`; derive `userId` from `res.locals.user.uid`.
2. **Fetch the escrow** from `escrow_transactions` via `HasuraService`.
3. **Authorize** — verify the authenticated user is the `approver` (buyer) for
   this escrow. Never read the role from the request body.
4. **Pre-condition check** — reject with HTTP 409 if `status` is anything other
   than `pending`. An already-funded escrow cannot be cancelled through this
   path; it must go through dispute resolution.
5. **Idempotency** — if `status` is already `cancelled`, return HTTP 200
   immediately (no-op).
6. **Call Trustless Work** — POST to the Trustless Work cancel endpoint,
   receive the unsigned XDR, sign with the appropriate key, and submit.
7. **Update status** — write `cancelled` to `escrow_transactions.status` via
   `HasuraService`.
8. **Append changelog** — `ESCROW_CANCELLED` entry with the actor's wallet
   address and the transaction hash from step 6.
9. **Notify** — fire a cancellation notification to buyer and seller.
10. **Respond** — HTTP 200 `{ success: true, contractId, status: "cancelled" }`.

### 4b. Error handling

Follow the patterns in `apps/backend/src/services/refund.service.ts`:

- Wrap the on-chain call in `trackFinancialOperation()`.
- Use the mainnet guard (`assertMainnetSubmissionAllowed`) before submitting.
- Surface Trustless Work API errors as `TrustlessWorkError` with the
  `requestId` correlation header threaded through.
- Do **not** retry cancellations automatically — a double-cancel attempt should
  be an idempotent no-op at the status check level, not a retry of the on-chain
  call.

### 4c. Signing

Pre-funding cancellation should be signed by the **buyer** (approver), not by
the platform's dispute resolver key, since no dispute is involved. The frontend
should:

1. Call the backend cancel route to receive the unsigned XDR (or call Trustless
   Work's cancel endpoint directly via the SDK, if that is the intended pattern).
2. Sign the XDR with the buyer's connected wallet via `signTransaction`.
3. Submit via `/helper/send-transaction`.

If the backend initiates the cancel call on behalf of the user (as it does for
dispute resolution), it must hold a signing key with the `approver` role —
currently there is no such backend-held key. The simplest approach is to have
the frontend request the unsigned XDR and sign it client-side.

### 4d. Frontend hook

Add a `cancelEscrow(contractId: string)` method to
`apps/frontend/src/lib/trustless-work/hooks/useEscrow.ts`, following the
same pattern as `fundEscrow`:

```typescript
// Pseudocode
async function cancelEscrow(contractId: string) {
  const { address } = await kit.getAddress();
  const { unsignedTransaction } = await http.post(
    `/escrow/${escrowType}/cancel`,
    { contractId, signer: address }
  );
  const { signedTxXdr } = await signTransaction(unsignedTransaction, {
    address,
    networkPassphrase: activeNetwork,
  });
  return http.post('/helper/send-transaction', { signedXdr: signedTxXdr });
}
```

---

## 5. State machine diagram

```
                    ┌─────────────┐
     initialize     │             │
  ──────────────►   │   PENDING   │
                    │             │
                    └──────┬──────┘
                           │
              ┌────────────┴────────────┐
              │                         │
           fund()                   cancel()
              │                         │
              ▼                         ▼
        ┌──────────┐             ┌────────────┐
        │  FUNDED  │             │ CANCELLED  │ ◄── final
        └──────────┘             └────────────┘
              │
        (milestone lifecycle,
         dispute, release …)
```

The cancel path is only valid from `PENDING`. Any other starting state must be
handled by the dispute flow or a future post-funding cancellation mechanism.

---

## 6. Relationship to the ownership transfer cancel

The ownership transfer cancellation (`POST /api/transfers/:transferId/cancel`)
operates at a different layer:

| | Escrow cancellation | Transfer cancellation |
|---|---|---|
| **What it cancels** | The on-chain Trustless Work escrow | An application-level ownership transfer record |
| **On-chain effect** | Yes — calls Trustless Work, updates escrow state | No — Postgres only |
| **Valid from state** | `pending` | `PENDING` transfer state |
| **Who can cancel** | Approver (buyer) | Either party (buyer or seller) |
| **Implementation status** | ❌ Not implemented | ✅ Implemented |

A full ticket cancellation flow will likely need both: cancel the ownership
transfer record _and_ cancel the underlying escrow.

---

## 7. Related files

| File | Purpose |
|------|---------|
| `apps/backend/src/services/ownership-transfer.service.ts` | Reference implementation for application-layer cancellation with row locking |
| `apps/backend/src/routes/transfers.ts` | `POST /api/transfers/:transferId/cancel` route |
| `apps/backend/src/services/refund.service.ts` | Reference for on-chain operation pattern, `trackFinancialOperation`, mainnet guard |
| `apps/backend/src/lib/trustless-work.ts` | Trustless Work client pattern; `TrustlessWorkError`, request ID threading |
| `apps/frontend/src/services/escrow.service.ts` | `fundReservationEscrow` — the pattern a cancel function should mirror |
| `apps/frontend/src/lib/trustless-work/hooks/useEscrow.ts` | Frontend SDK hooks; where `cancelEscrow` should live |
| `apps/frontend/src/lib/changelog/escrow-changelog.ts` | `ESCROW_CANCELLED` event kind |
| `apps/backend/src/routes/webhooks.ts` | Inbound `cancelled` / `expired` webhook handling |
| `docs/contracts/security-checklist.md` | Auth, idempotency, and mainnet guard requirements |
