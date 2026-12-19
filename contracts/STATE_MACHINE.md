# Escrow state machine

Tracking issue: #812.

TrueStub has no custom escrow contract yet (see [`DESIGN.md`](./DESIGN.md)).
Escrows run on **Trustless Work's hosted Soroban escrow contracts**, so the
on-chain states below are Trustless Work's. This page documents how TrueStub
drives and records them, so that a future custom contract in
`contracts/contracts/` keeps the same transitions and error behavior.

## States

Trustless Work reports escrow status through the `/webhooks/escrow-status`
webhook. `STATUS_MAP` in `apps/backend/src/routes/webhooks.ts` normalizes it
before it is written to `escrow_transactions.status`:

| Trustless Work status (and aliases) | Stored status | Meaning |
|---|---|---|
| `created`, `pending` | `pending` | Escrow contract deployed, not funded yet |
| `funded`, `active`, `in_progress` | `funded` | Buyer's funds are locked in the escrow |
| `disputed`, `in_review` | `disputed` | A party opened a dispute; funds are frozen |
| `released` | `released` | Funds paid to the seller (receiver) |
| `completed`, `complete` | `completed` | Ticket transfer finished; terminal |
| `resolved` | `resolved` | Dispute resolver distributed the funds |
| `refunded` | `refunded` | Funds returned to the buyer |
| `cancelled`, `failed` | `cancelled` | Escrow abandoned before release |
| `expired` | `expired` | Escrow reached its deadline without release |

Any other status is rejected with HTTP 400 and raised as a Sentry alert, so a
new upstream state cannot be stored unmapped.

## Transitions

```mermaid
stateDiagram-v2
    [*] --> pending: create (initialize escrow)
    pending --> funded: fund
    pending --> cancelled: cancel
    funded --> released: approve milestone + release
    funded --> disputed: dispute
    funded --> expired: expire
    released --> completed: transfer confirmed
    disputed --> resolved: resolve dispute
    resolved --> refunded: distribution returns funds to buyer
    completed --> [*]
    refunded --> [*]
    cancelled --> [*]
    expired --> [*]
```

| Action | From | To | Who | Called through |
|---|---|---|---|---|
| Create | — | `pending` | Platform | `useEscrow` → Trustless Work initialize escrow |
| Fund | `pending` | `funded` | Buyer | `useEscrow().fundEscrow` |
| Release | `funded` | `released` → `completed` | Approver approves the milestone, then the release signer (platform) releases | `approveMilestone`, `changeMilestoneStatus`, `releaseFunds` in `useSingleRelease` / `useMultiRelease` |
| Dispute | `funded` | `disputed` | Approver (buyer) or service provider (seller) | `startDispute` |
| Resolve | `disputed` | `resolved` | Dispute resolver only; the backend holds this key | `TrustlessWorkClient.resolveDispute` (`resolve-dispute` or `resolve-milestone-dispute`) |
| Refund | `disputed` | `resolved` → `refunded` | Dispute resolver, on behalf of the buyer | `POST /refunds` → `RefundService.claimRefund` → resolve dispute with funds sent to the buyer |
| Expire | `funded` | `expired` | Trustless Work | Reported by webhook only; TrueStub has no expiry logic of its own |
| Cancel | `pending` | `cancelled` | Platform | Reported by webhook |

`completed`, `refunded`, `cancelled`, and `expired` are terminal. After
`released`, `resolved`, or a terminal state, no further dispute or refund is
allowed. Use `withdrawRemainingFunds` only to recover leftover balance.

## Refund and dispute rules

These rules live in the backend today. A custom contract must enforce the same
ones on-chain.

| Rule | Where | Error |
|---|---|---|
| One refund per `refundId`; a duplicate is rejected, and a `failed` refund may be retried with the same ID | `RefundService.claimRefund` (`refund_claims` primary key) | `409 REFUND_ALREADY_CLAIMED` |
| Refund amount must equal the escrow's disputed balance | `assertRefundAmountMatchesDisputedBalance` | `400 REFUND_AMOUNT_MISMATCH` |
| `refundTo` must be a Stellar address; `milestoneIndex` is required for multi-release | `RefundService.assertExecutable` | `400 REFUND_INVALID_PAYLOAD` |
| On-chain execution must be configured | `TrustlessWorkNotConfiguredError` | `503 REFUND_EXECUTION_UNAVAILABLE` |
| Failed on-chain submission is recorded as `failed` | `RefundService.claimRefund` | `502 REFUND_EXECUTION_FAILED` |
| Only the configured dispute resolver can resolve | Trustless Work `disputeResolver` role | Rejected on-chain |

Refund records move `pending` → `submitted` (or `failed`, which can be
retried). Without an executor configured, the record is only `claimed`.

The backend's own dispute record (`DisputeService`) moves:

| Event | From | To |
|---|---|---|
| open | — | `OPEN` |
| `escalate` | `OPEN` | `ESCALATED` |
| `resolve` | `OPEN`, `ESCALATED` | `RESOLVED` |
| `withdraw` | `OPEN`, `ESCALATED` | `WITHDRAWN` |

Opening a duplicate dispute returns `409 DISPUTE_ALREADY_EXISTS`. Any event on
a `RESOLVED` or `WITHDRAWN` dispute returns `409 DISPUTE_ALREADY_FINAL`. An
event that is not valid from the current state returns
`422 DISPUTE_INVALID_TRANSITION`.
