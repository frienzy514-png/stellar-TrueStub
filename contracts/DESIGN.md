# Does TrueStub need a custom Soroban contract?

Tracking issue: #27.

## Recommendation

**Stay on Trustless Work's hosted escrow contracts.** Don't write a custom
Soroban contract yet — there's no ticket-resale-specific domain logic in the
app today for a custom contract to encode. Building one now would mean
designing against a domain model that doesn't exist.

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

- **#30** (delete `hello-world` placeholder) stays blocked — no custom
  contract is being scoped, so there's nothing to make it a sibling of yet.
- **#29** (testnet deployment doc/script) stays blocked for the same
  reason — see `contracts/DEPLOYMENT.md` for the plan to execute once a real
  contract exists.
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

Revisit this recommendation once tickets have a concrete ownership
representation (on-chain or off-chain) and/or a resale flow with rules that
a generic milestone escrow can't express. At that point, per #27's
acceptance criteria, open a follow-up issue scoping the specific contract
rather than resurrecting `hello-world`.
