# Escrow Authorization Model

Documented by issue #807. This file states the role rules and the assumptions
the `escrow` contract relies on. Keep it in sync with the checks in `src/lib.rs`
and the authorization tests.

## Roles

Each escrow stores four fixed addresses in `EscrowConfig` at `initialize`:

| Role       | Purpose                                                                     |
| ---------- | --------------------------------------------------------------------------- |
| `seller`   | The ticket seller. Creates the escrow, marks delivery, may raise a dispute. |
| `buyer`    | The ticket buyer. Funds the escrow, approves release, may raise a dispute.  |
| `admin`    | Platform admin. May cancel an unfunded escrow.                              |
| `resolver` | Dispute resolver. Decides the outcome of a disputed escrow.                 |

All four addresses must be distinct. `initialize` returns
`Error::DuplicateRole` if any two roles share an address. The config is stored
once and never updated, so roles cannot be reassigned after initialization.

## Protected methods

| Method            | Allowed caller(s) | Auth check                            |
| ----------------- | ----------------- | ------------------------------------- |
| `initialize`      | seller            | `seller.require_auth()`               |
| `fund`            | buyer             | exact role + `caller.require_auth()`  |
| `cancel`          | seller or admin   | either role + `caller.require_auth()` |
| `mark_delivered`  | seller            | exact role + `caller.require_auth()`  |
| `approve`         | buyer             | exact role + `caller.require_auth()`  |
| `raise_dispute`   | buyer or seller   | either role + `caller.require_auth()` |
| `resolve_dispute` | resolver          | exact role + `caller.require_auth()`  |

Read-only views `get_config` and `get_state` need no authorization. They expose
only the public escrow parties, amount, and state.

A wrong role returns `Error::Unauthorized` (code 10) before any state change.
The check runs before the state-machine check, so a non-privileged caller
cannot probe the state machine through a mutating method. If the caller has
the right role but did not sign/authorize the invocation, the host's
`require_auth` check rejects the call. State is unchanged in both cases.

## Auth assumptions

- **`require_auth` is the source of authorization.** The contract compares the
  caller-supplied `Address` with the stored role and then calls
  `Address::require_auth()`. It relies on the Soroban host to verify that the
  address actually authorized this contract invocation; the contract does not
  inspect signatures, nonces, or off-chain identity.
- **Caller addresses are explicit arguments.** Every protected method takes a
  `caller: Address` argument that is checked against `EscrowConfig`. Callers
  cannot omit it or supply an unverified identity; a mismatched address is
  rejected with `Unauthorized`.
- **Roles are immutable.** There is no admin transfer, resolver rotation, or
  role update method. Changing a role requires a new escrow. If rotation is
  needed later, it must be a new authorized transition with its own tests.
- **Admin is not a superuser.** Admin can only cancel a `Created` escrow. Admin
  cannot fund, approve, mark delivery, raise a dispute, or resolve one, and
  cannot bypass state checks.
- **Resolver is not a superuser.** Resolver can only resolve a `Disputed`
  escrow and must choose a boolean outcome; it cannot cancel or move other
  states.
- **Initialization is first-come.** `initialize` has no pre-existing trusted
  admin to check against, so it only requires the `seller` address to
  authorize. Deployment tooling must deploy and initialize the contract in one
  controlled step (or the deploy transaction itself) so no third party can
  initialize the contract with a different configuration first. If
  initialization must be permissionless later, replace this with a Soroban
  constructor or a deployer-authenticated initializer.
- **No cross-contract calls.** Methods do not call other contracts, so there is
  no reentrancy window between the authorization check and the state write.
  This assumption must be revisited if token transfers or external calls are
  added inside a method.

## Error codes

| Error                | Code | Meaning                                             |
| -------------------- | ---- | --------------------------------------------------- |
| `Unauthorized`       | 10   | Caller is not an allowed role for the method        |
| `DuplicateRole`      | 11   | Two or more roles were given the same address       |
| `AlreadyInitialized` | 1    | `initialize` called on an already configured escrow |
| `NotInitialized`     | 2    | Config/state read before `initialize`               |

State-machine errors are listed in [`STATE_MACHINE.md`](./STATE_MACHINE.md).

## Test coverage

`src/lib.rs` covers:

- **Wrong role for every protected method** — buyer/seller/admin/resolver
  substitution returns `Unauthorized` and leaves state unchanged:
  `fund_rejects_every_role_but_buyer`, `cancel_rejects_buyer_and_resolver`,
  `mark_delivered_rejects_every_role_but_seller`,
  `approve_rejects_every_role_but_buyer`,
  `raise_dispute_allows_buyer_and_seller_only`,
  `resolve_dispute_rejects_every_role_but_resolver`.
- **Allowed callers** — every protected method succeeds for its intended
  role(s), including both choices where two roles are allowed.
- **Missing signature** — `valid_role_still_requires_authorization` and
  `initialize_requires_seller_authorization` confirm that a valid role without
  auth fails.
- **Role setup validation** — `initialize_rejects_duplicate_roles`.
- **State and auth together** — `invalid_transition_matrix` uses valid callers
  so state errors are still asserted independently of auth.
- **Happy-path lifecycle** — `src/lifecycle_test.rs` (issue #809) drives an
  escrow through create, fund, deliver, approve, dispute resolution, and
  cancellation, asserting the single recorded authorization per call, the
  emitted event, and the preserved escrow amount.
