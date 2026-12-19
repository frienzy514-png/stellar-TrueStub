# Does TrueStub need a custom Soroban contract?

Tracking issue: #27.

## Recommendation

**Build a custom Soroban ticket escrow contract.** This supersedes the
earlier recommendation to stay solely on Trustless Work's hosted escrow
contracts: the ticket-resale domain model now exists (see the data model
below), and the hosted contracts cannot express it. The hosted escrow SDK
remains a fallback for generic payment flows, but ticket resale moves to the
custom contract in `contracts/contracts/hello-world/src/lib.rs`.

## Ticket escrow data model

The contract is defined in `contracts/contracts/hello-world/src/lib.rs`.
All structs and enums are documented in code.

### `Escrow`

| Field | Type | Description |
| --- | --- | --- |
| `id` | `u64` | Monotonic escrow identifier, assigned on creation. |
| `listing_id` | `u64` | Identifier of the ticket listing being resold. |
| `seller` | `Address` | Current ticket owner selling the listing. |
| `buyer` | `Option<Address>` | Buyer, set when the escrow is funded. |
| `price` | `i128` | Escrow amount in the settlement asset's smallest unit. |
| `status` | `EscrowStatus` | Current lifecycle state. |
| `created_at` | `u64` | Ledger timestamp of creation. |
| `fund_deadline` | `u64` | Latest timestamp by which the buyer may fund. |
| `release_deadline` | `u64` | Latest timestamp by which the seller may release. |
| `ticket_id` | `u64` | On-chain ticket identifier being transferred. |
| `event_id` | `u64` | Event the ticket belongs to. |
| `event_name` | `String` | Human-readable event name, for indexers/UI. |

### `EscrowStatus`

- `Created` — escrow exists, awaiting buyer funding.
- `Funded` — buyer has deposited `price`; awaiting ticket transfer/release.
- `Released` — funds released to the seller and ticket ownership transferred.
- `Cancelled` — escrow abandoned before funding (terminal).
- `Refunded` — funded escrow returned to the buyer (terminal).

Allowed transitions:

- `Created → Funded` via `fund_escrow`
- `Created → Cancelled` (seller or buyer before `fund_deadline`)
- `Funded → Released` via `release_escrow`
- `Funded → Refunded` (dispute resolution or `release_deadline` expiry)

Any other transition is rejected.

### Storage keys

Defined in a `DataKey` enum and used with `env.storage()`:

- `DataKey::Escrow(u64)` — persistent `Escrow` record by escrow id.
- `DataKey::NextEscrowId` — instance counter for id allocation.
- `DataKey::ListingEscrow(u64)` — maps a listing id to its active escrow id,
  enforcing single-resale per listing.

### Entrypoints

- `create_escrow(env, listing_id, seller, price, fund_deadline,
  release_deadline, ticket_id, event_id, event_name) -> u64`
  - Requires `seller` authorization.
  - Validates `price > 0`, `fund_deadline > now`, and
    `release_deadline > fund_deadline`.
  - Rejects if the listing already has an active escrow.
  - Stores the escrow as `Created` and returns its id.
- `fund_escrow(env, escrow_id, buyer)`
  - Requires `buyer` authorization.
  - Validates status is `Created`, `now <= fund_deadline`, and the buyer is
    not the seller.
  - Transfers `price` from buyer to the contract and sets status to `Funded`.
- `release_escrow(env, escrow_id)`
  - Requires `seller` authorization.
  - Validates status is `Funded` and `now <= release_deadline`.
  - Transfers the ticket to the buyer, pays `price` to the seller, and sets
    status to `Released`.

## What Trustless Work's hosted escrow covers

Via the `@trustless-work/escrow` SDK (`apps/frontend/src/lib/trustless-work/`):

- Single-release and multi-release milestone escrows, funded in a chosen
  trustline (e.g. USDC).
- Fixed roles per escrow: `approver`, `serviceProvider`, `platformAddress`,
  `releaseSigner`, `disputeResolver`, `receiver`.
- Milestone lifecycle: approve → release funds (whole escrow, or per
  milestone for multi-release).
- A single dispute flow per escrow/milestone: `startDispute` /
  `resolveDispute`, plus `withdrawRemainingFunds`.
- Read access via an indexer: query escrows by signer, role, or contract ID;
  fetch balances.

This is a generic payment-escrow primitive: it moves funds between two
parties through a milestone gate, with one designated arbiter for disputes.
It has no concept of what's being exchanged.

## Escrow listing and indexing decision

**Do not add a TrueStub-owned on-chain listing index now.** The app uses
Trustless Work's hosted escrow and its indexer already supports queries by
signer/role and contract ID. A second index in this placeholder workspace would
duplicate that capability, add state-maintenance risk, and serve no implemented
custom escrow contract. Soroban contract storage is not a general-purpose
enumerable database, so a future contract must not assume it can scan all
escrows from storage without an explicit index.

If a future TrueStub-owned escrow needs on-chain listing, first name the exact
query patterns (for example, owner plus status), then add explicit per-owner
and per-status index entries that are updated atomically on every create,
release, dispute, cancellation, and ownership/status transition. Listing must
use a deterministic cursor and a caller-supplied page size capped at a small
contract constant; never walk an unbounded owner or global collection in one
invocation. Define what happens when an escrow changes status between pages,
and test empty pages, first/last pages, invalid or stale cursors, page-size
limits, and index cleanup on every state transition before shipping the index.

## What's actually implemented in TrueStub today

This matters because it's what a custom contract would need to serve, and
right now there's very little of it:

- **No on-chain (or database) ticket ownership model.** `grep` for
  soroban/nft/mint contract code outside the escrow SDK turns up nothing.
  The only ticket shape in the repo is `TicketListing` in
  `apps/frontend/src/lib/mockData/listings.ts` — a plain in-memory mock, not
  a persisted entity.
- **`apps/backend` is a bare skeleton.** `apps/backend/src` has only
  `config/env.ts`, `index.ts`, and a `/health` route. No tickets, disputes,
  resale, or auth modules exist server-side yet.
- **"Ticket transfer" is escrow-milestone UI, not a transfer.**
  `TicketTransferApproval.tsx` and `TicketTransferCompletion.tsx` wrap
  Trustless Work's `ApproveMilestone` / `ChangeMilestoneStatus` calls. The
  actual state-update calls (`updateBookingStatus`, `sendGuestNotification`,
  `initiateDispute`) are commented out — nothing checks ticket
  ownership/validity against Stellar or a database.
- **Dispute resolution is delegated entirely to the hosted contract's single
  `disputeResolver` role**, hardcoded to a fixed public key in
  `apps/frontend/src/services/escrow.service.ts`. No multi-party
  arbitration logic exists to outgrow that.

## Ticket-resale-specific gaps a custom contract *could* eventually close

None of these are needed today, but are the concrete reasons a future
version of this doc might reverse the recommendation:

- **Verifiable ticket-transfer proof.** Hosted escrow releases funds on
  milestone approval; it has no way to verify the *ticket itself* changed
  hands (there's no on-chain ticket to check). A custom contract could tie
  fund release to an on-chain transfer of a ticket token/NFT.
- **Resale-specific invariants.** Anti-scalping price caps, single-resale
  enforcement, or event-issuer royalties aren't expressible in a generic
  milestone escrow and aren't implemented anywhere else either.
- **Multi-party arbitration.** Today's model is one `disputeResolver` per
  escrow. A three-sided dispute (buyer, seller, original event issuer) would
  need contract logic the hosted escrow doesn't offer.

## Effect on related tracking issues

- **#30** (delete `hello-world` placeholder) is unblocked — `hello-world` is
  now the home of the ticket escrow contract rather than a placeholder to
  remove.
- **#29** (testnet deployment doc/script) is unblocked — see
  `contracts/DEPLOYMENT.md` for the deployment plan.
- **#28** (contracts CI) is independent of this recommendation — a Cargo
  workspace exists and should be tested in CI regardless. See
  `contracts/CI.md`.

## Upgrade and migration strategy for a future custom contract

There is no TrueStub-owned escrow contract or escrow state to upgrade today.
Trustless Work owns and operates the hosted contracts used by the app; TrueStub
does not have authority to replace their WASM or migrate their ledger state.
This section is a design constraint for any future TrueStub contract, not a
claim that the current placeholder supports production upgrades.

If a custom contract is introduced, prefer a controlled in-place WASM upgrade
for compatible changes, rather than moving live escrows to a new contract by
default. The upgrade entry point must be explicit and restricted to a dedicated
upgrade administrator, require authorization, and accept only a previously
reviewed WASM hash. Release artifacts and hashes should be recorded per network.
The current placeholder has no upgrade entry point, administrator, or deployed
state; those must be designed before the first production deployment.

Replacing WASM does not perform an application-level schema migration. A new
version must preserve existing storage keys, value types, and escrow invariants,
or implement a deliberate migration. For a breaking schema change:

1. Add a stored schema version and document the old and new layouts.
2. Keep reads compatible with the old layout while migrating, and make each
   migration step idempotent and bounded in work.
3. If migration cannot fit in one transaction, gate affected writes and expose
   an authorized, resumable batch operation with a cursor and progress event.
4. Verify migrated escrow owners, token addresses, balances/amounts, lifecycle
   status, and authorization roles before enabling normal writes again.
5. Preserve a tested forward-recovery plan. Reverting WASM is safe only while
   the new code has not written state the old code cannot interpret; never
   assume a code rollback also reverses ledger-storage changes.

Security review must cover administrator key custody/rotation, authorization
checks on every upgrade and migration call, replay/duplicate migration
protection, bounded resource use, and the exact WASM hash authorized for each
network. Consider multisignature or other governed control for production
upgrades. Any migration that can affect escrow custody requires an independent
review and a test plan that proves funds remain attributable to the same
beneficiaries and release conditions. Until these controls exist, the explicit
decision is not to support upgrades or migrations for a TrueStub-owned escrow
contract.

## Revisit when

Revisit this recommendation if the ticket escrow contract is superseded by a
different ownership or settlement model. At that point, per #27's acceptance
criteria, open a follow-up issue scoping the replacement rather than
resurrecting the hosted-contract-only approach.
