# Mapping Trustless Work Escrow Semantics to Custom Contract Requirements

> Closes #828 — _contract: map Trustless Work escrow semantics to custom contract requirements_

---

## Summary

TrueStub's escrow today runs entirely on Trustless Work's hosted contracts,
called from `apps/frontend` via the `@trustless-work/escrow` SDK and from
`apps/backend` for dispute resolution and refunds (see
`docs/ARCHITECTURE.md`). Before any custom Soroban contract can replace
that integration — the scenario scoped in `contracts/DESIGN.md` — the exact
semantics TrueStub depends on must be enumerated so the custom contract
reproduces, or deliberately changes, each one.

This document is that enumeration. It lists every Trustless Work escrow
concept TrueStub's frontend and backend currently rely on, where each is
used in this codebase, and what the equivalent requirement is for a custom
Soroban contract. It is the input contract for
`docs/contracts/re-initialization-guard.md` (#826) and
`docs/contracts/operation-cost-notes.md` (#827), and it defines the API
surface a custom contract must cover to be a drop-in replacement.

---

## 1. Escrow types: single-release vs. multi-release

### Trustless Work semantics

Trustless Work offers two escrow flavors, selected at initialization:

- **Single-release**: one milestone; approving it releases the entire escrow
  amount.
- **Multi-release**: N milestones, each with its own amount; each milestone
  is approved and released independently.

### Where TrueStub uses it

| Usage | File | Flavor |
|---|---|---|
| Ticket purchase escrow creation | `apps/frontend/src/hooks/useTicketPurchaseEscrow.ts` | Single-release (one "ticket delivered" milestone) |
| Legacy reservation escrow | `apps/frontend/src/services/escrow.service.ts` | Single-release |
| Dispute resolution call shape | `apps/backend/src/lib/trustless-work.ts` (`ResolveDisputeInput.escrowType`) | Both flavors parameterized |

### Custom contract requirement

The custom contract needs a milestone model that supports at least a
single-milestone escrow, with the milestone amount equal to the total escrow
amount. A multi-milestone generalization is optional; TrueStub's ticket
domain currently only needs "funds released when the buyer confirms the
ticket transferred". Model this as:

```rust
pub struct Escrow {
    pub amount: i128,          // total, in token stroops
    pub platform_fee: i128,    // deducted on release
    pub milestones_completed: u32, // 0 or 1 in the single-release case
    // roles, deadlines, state — see following sections
}
```

Keeping the struct milestone-capable from the start avoids a storage
migration later, but do **not** implement per-milestone approval entry
points until a feature requires them (YAGNI).

---

## 2. Roles

### Trustless Work semantics

Every escrow carries five fixed roles, set at initialization:

| Role | Trustless Work responsibility |
|---|---|
| `approver` | Signs off that the milestone was delivered; triggers release |
| `serviceProvider` | Receives funds on release |
| `platformAddress` | Receives `platformFee` at release |
| `releaseSigner` | Co-signs the release action |
| `disputeResolver` | Arbitrates disputes; can redirect funds on resolution |
| `receiver` | Payee for milestone releases in some flows |

### Where TrueStub uses each role

From `docs/contracts/fee-royalty-handling.md` §4 and
`apps/frontend/src/services/escrow.service.ts`:

| Role | TrueStub value source | Notes |
|---|---|---|
| `approver` | The buyer's connected wallet address | Buyer confirms ticket receipt |
| `serviceProvider` | The seller's wallet address | Receives funds on release |
| `platformAddress` | `NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS` | Receives `platformFee` |
| `releaseSigner` | `NEXT_PUBLIC_PLATFORM_WALLET_ADDRESS` | Same wallet as platformAddress |
| `disputeResolver` | `NEXT_PUBLIC_DISPUTE_RESOLVER_ADDRESS` (falls back to platform wallet); backend also holds `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET` for signing resolutions | Single hardcoded resolver |
| `receiver` | Not used distinctly from serviceProvider in TrueStub's flows | Can be merged in the custom contract |

### Custom contract requirement

Store the roles as `Address` values in the escrow record. Collapse the
distinctions TrueStub does not use:

- `receiver` and `serviceProvider` can be a single `seller` field — TrueStub
  never sets them differently.
- `approver` maps to `buyer`.
- Keep `releaseSigner` distinct from `platformAddress` only if TrueStub
  intends to split the co-signing wallet from the fee-collection wallet; today
  they are identical, so a single `platform` address suffices, but store both
  fields to avoid foreclosing the split.
- `disputeResolver` must be a distinct stored field because the backend signs
  resolution transactions with a dedicated key (`TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET`,
  validated at startup in `apps/backend/src/config/env.ts`).

```rust
pub struct Roles {
    pub buyer: Address,            // TW: approver
    pub seller: Address,           // TW: serviceProvider + receiver
    pub platform: Address,         // TW: platformAddress (+ releaseSigner today)
    pub dispute_resolver: Address, // TW: disputeResolver
}
```

Authorization checks use `Address.require_auth()` on the corresponding role
per operation (see §4).

---

## 3. Escrow amounts and fees

### Trustless Work semantics

- `amount`: total escrow value, in the token's natural units (e.g. USDC
  cents-equivalent stroops as surfaced by the SDK as plain numbers).
- `platformFee`: absolute token amount deducted from `amount` at release and
  paid to `platformAddress`. **Not** a percentage — the caller computes it.
- `trustline` / asset: the token the escrow is funded in (USDC on Stellar).

### Where TrueStub uses it

`docs/contracts/fee-royalty-handling.md` documents the current state: a
hardcoded `platformFee: 2.5` in `useTicketPurchaseEscrow.ts` (flagged there
as an absolute-units vs. percentage bug to resolve), a caller-supplied `tax`
in `escrow.service.ts`, and a full-buyer refund distribution on dispute
resolution with no fee re-collection.

### Custom contract requirement

- Store `amount` and `platform_fee` as `i128` stroop values. Convert at the
  application boundary; never store floats on-chain.
- On release, compute `seller_amount = amount - platform_fee` and perform two
  SAC transfers (seller, platform). See cost notes
  (`docs/contracts/operation-cost-notes.md` §3 `release`).
- On refund, transfer `amount` (full) back to the buyer and **do not** deduct
  the platform fee — matching current dispute-resolution behavior.
- Resolve the percentage-vs-absolute fee bug in the frontend **before**
  migrating to a custom contract, so the contract's stored fee value is
  correct from day one. The custom contract must reject
  `platform_fee >= amount`.

---

## 4. Escrow lifecycle states and transitions

### Trustless Work statuses

`apps/backend/src/routes/webhooks.ts` maps these inbound statuses through
`STATUS_MAP` (see the canonical table in `apps/backend/README.md`):

`created` → `funded` → `in_progress` → `completed` → `released`, with side
branches `disputed` → `resolved`, plus terminal `cancelled`, `refunded`,
`expired`.

### Application-layer states

TrueStub additionally maintains:

- `escrow_transactions.status` in Hasura (written by webhooks and by the
  backend's privileged writes).
- An ownership-transfer state machine in Postgres
  (`ownership-transfer.service.ts`: `PENDING → ACCEPTED | CANCELLED`).
- A dispute state machine
  (`OPEN → ESCALATED → RESOLVED | WITHDRAWN`).
- A listing price-lock trigger
  (`004_create_ticket_listings.sql`,
  `trg_enforce_listing_price_lock`) that freezes listing terms once an escrow
  exists against the listing.

### Custom contract requirement

On-chain state machine, minimal and explicit:

```
Pending → Funded → Completed
   │         │
   │         └→ Disputed → Resolved → (Refunded | Released)
   └→ Cancelled (pre-funding only)
```

Rules the contract must enforce:

| Transition | Auth | Notes |
|---|---|---|
| `Pending → Funded` (`fund`) | buyer | SAC transfer of `amount` into the contract; see cost notes |
| `Pending → Cancelled` (`cancel`) | buyer (or seller) | Pre-funding only; mirrors the gap analysis in `docs/contracts/cancellation-before-funding.md` |
| `Funded → Disputed` (`start_dispute`) | buyer or seller | Freezes release until resolution |
| `Disputed → Resolved` (`resolve_dispute`) | dispute_resolver | Result drives either refund or release path |
| `Resolved → Refunded` | contract (internal) | SAC transfer back to buyer |
| `Funded → Completed` (`approve`/`release`) | buyer | Two-or-three-way SAC split (seller + platform fee) |
| any → `Expired` | anyone, if deadline passed | Refund path for stale escrows |

Every transition must trap on invalid source states (an attempted
`cancel` on a `Funded` escrow traps), mirroring the backend's
`DISPUTE_INVALID_TRANSITION` discipline. Emit one Soroban event per
transition so the application layer can replace webhook-driven status
updates with event ingestion.

---

## 5. Signing model

### Trustless Work semantics

Trustless Work returns an **unsigned XDR** transaction; the caller signs and
submits it. The frontend signs with the user's connected wallet (Freighter
via `@creit.tech/stellar-wallets-kit`); the backend signs only dispute
resolution, with the dedicated resolver key. This build/sign/submit
separation is documented in `docs/contracts/security-checklist.md` §3.

### Custom contract requirement

The custom contract preserves this model exactly: it is invoked by
transactions signed by the acting party. Concretely:

- `fund` transactions are signed by the buyer's wallet.
- `approve`/`release` transactions are signed by the buyer's wallet.
- `cancel` (pre-funding) is signed by the acting party's wallet — the
  backend holds no approver-side key today (see
  `docs/contracts/cancellation-before-funding.md` §4c).
- `resolve_dispute` transactions are signed by the resolver key the backend
  already holds (`TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET`).
- The contract itself must perform `require_auth()` checks on the invoking
  address against the stored role — never trust a role passed as a parameter.

No change to wallet tooling, key custody, or the backend's key validation is
required by the mapping itself.

---

## 6. Webhooks vs. events

### Trustless Work semantics

Trustless Work delivers escrow status changes as signed HTTPS webhooks
(HMAC-SHA256, replay-deduped, optionally IP-allowlisted — see
`docs/contracts/security-checklist.md` §2) to `POST /webhooks/escrow-status`.

### Custom contract requirement

Soroban does not push webhooks; it emits ledger events that must be polled or
streamed. The mapping requires:

1. The contract emits a structured diagnostic event for every state
   transition (§4), including the escrow id, new state, and acting address.
2. The backend adds an event-ingestion path (Soroban RPC `getEvents`
   polling, or an event-streaming service) that writes the same
   `escrow_transactions.status` updates the webhook handler writes today.
3. The HMAC verification, replay-dedup, and IP-allowlist code in
   `webhooks.ts` remains as dead code only until the ingestion path is
   proven; then remove it.

The application-layer status vocabulary (`pending`, `funded`, `disputed`,
`resolved`, `cancelled`, `refunded`, `completed`, `released`,
`in_progress`) should be preserved verbatim in the ingestion mapping so
`STATUS_MAP` consumers (notifications, changelog, listing alerts) keep
working unchanged.

---

## 7. Read/query surface

### Trustless Work semantics

Escrow reads go through Trustless Work's indexer: query escrows by signer,
role, or contract ID; fetch balances.

### Where TrueStub uses it

- Frontend escrow dashboards read escrow state via the SDK's query helpers.
- The backend's refund path reads the escrow's disputed balance to validate
  amounts (`assertRefundAmountMatchesDisputedBalance`,
  `apps/backend/src/lib/trustless-work.ts`).

### Custom contract requirement

Add read-only entry points (no `require_auth`, no state mutation):

```rust
pub fn get_escrow(env: Env, escrow_id: BytesN<32>) -> Escrow;
pub fn get_state(env: Env, escrow_id: BytesN<32>) -> EscrowState;
pub fn get_disputed_balance(env: Env, escrow_id: BytesN<32>) -> i128;
```

`get_disputed_balance` preserves the backend's pre-submission amount
validation without a ledger-heavy simulation. Listing escrows by role is an
application-layer concern — index events off-chain rather than adding a
ledger-scan entry point to the contract.

---

## 8. Requirements checklist for the custom contract

Consolidated drop-in replacement criteria:

- [ ] Single-release milestone model with `amount` and `platform_fee` as
      `i128`; reject `platform_fee >= amount`.
- [ ] Roles: `buyer`, `seller`, `platform` (dual wallet fields for
      platform/release), `dispute_resolver`, all stored per escrow.
- [ ] One-time `initialize` with re-initialization guard
      (`docs/contracts/re-initialization-guard.md`).
- [ ] State machine per §4 with `require_auth` role checks and trapping on
      invalid transitions.
- [ ] `fund`/`release`/`refund` SAC transfers within resource budgets
      (`docs/contracts/operation-cost-notes.md`).
- [ ] Refund path pays buyer in full, no fee deduction (current semantics).
- [ ] Pre-funding `cancel` path (`docs/contracts/cancellation-before-funding.md`).
- [ ] Diagnostic event per state transition, payload-stable, for off-chain
      ingestion.
- [ ] Read-only entry points: `get_escrow`, `get_state`,
      `get_disputed_balance`.
- [ ] Contract ID wired into app config per `contracts/DEPLOYMENT.md`
      (env-var pattern) with frontend/backend network consistency checks
      preserved (`assertNetworkMatchesBackend`).

Out of scope for the initial contract, tracked as explicit non-goals unless
`contracts/DESIGN.md` is revisited: on-chain ticket-transfer proof,
anti-scalping price caps, issuer royalties, multi-party arbitration.

---

## 9. Related files

| File | Purpose |
|---|---|
| `contracts/DESIGN.md` | Decision record: custom contract vs. hosted escrow |
| `apps/frontend/src/hooks/useTicketPurchaseEscrow.ts` | Escrow creation semantics (roles, fee) |
| `apps/frontend/src/services/escrow.service.ts` | Legacy escrow creation; signing flow |
| `apps/frontend/src/lib/trustless-work/` | SDK wrapper whose surface the contract must cover |
| `apps/backend/src/lib/trustless-work.ts` | `ResolveDisputeInput`, amount validation, retry budget |
| `apps/backend/src/routes/webhooks.ts` | Status vocabulary the event ingestion must reproduce |
| `apps/backend/src/services/dispute.service.ts` | Dispute state machine the contract transitions replace |
| `apps/backend/src/services/ownership-transfer.service.ts` | Application-layer transfer semantics |
| `docs/contracts/security-checklist.md` | Signing, auth, and idempotency controls |
| `docs/contracts/fee-royalty-handling.md` | Fee semantics detail |
| `docs/contracts/cancellation-before-funding.md` | Cancel-path semantics |
| `docs/contracts/re-initialization-guard.md` | Init guard requirement (#826) |
| `docs/contracts/operation-cost-notes.md` | Cost budgets per operation (#827) |
