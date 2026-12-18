# Escrow State Machine

The `escrow` contract models one ticket-resale escrow. Every mutating method
checks the current state and returns a specific `Error` variant when the
transition is not allowed. No method accepts an explicit "from" or "to" state
from the caller, so an invalid transition cannot be forced.

Documented by issue #808. Keep this table, `src/lib.rs`, and the
`invalid_transition_matrix` test in sync when a transition changes.

## States

| State       | Meaning                                                                 | Terminal? |
| ----------- | ----------------------------------------------------------------------- | --------- |
| `Created`   | Seller created the escrow. Waiting for the buyer to fund it.            | No        |
| `Funded`    | Funds are held in escrow. Waiting for the seller to deliver the ticket. | No        |
| `Delivered` | Seller marked the ticket as delivered. Waiting for buyer approval.      | No        |
| `Completed` | Buyer approved release. Funds go to the seller.                         | Yes       |
| `Disputed`  | A party disputed the escrow. Waiting for the resolver's decision.       | No        |
| `Resolved`  | Resolver released the funds to the seller.                              | Yes       |
| `Refunded`  | Resolver returned the funds to the buyer.                               | Yes       |
| `Cancelled` | Seller or admin cancelled the escrow before funding.                    | Yes       |

## Valid transitions

| From state  | Method                   | To state    | Who may call (see [`AUTHORIZATION.md`](./AUTHORIZATION.md)) |
| ----------- | ------------------------ | ----------- | ----------------------------------------------------------- |
| `Created`   | `fund`                   | `Funded`    | buyer                                                       |
| `Created`   | `cancel`                 | `Cancelled` | seller or admin                                             |
| `Funded`    | `mark_delivered`         | `Delivered` | seller                                                      |
| `Funded`    | `raise_dispute`          | `Disputed`  | buyer or seller                                             |
| `Delivered` | `approve`                | `Completed` | buyer                                                       |
| `Delivered` | `raise_dispute`          | `Disputed`  | buyer or seller                                             |
| `Disputed`  | `resolve_dispute(true)`  | `Resolved`  | resolver                                                    |
| `Disputed`  | `resolve_dispute(false)` | `Refunded`  | resolver                                                    |

```
                 cancel
        +------------------------> Cancelled (terminal)
        |
     Created
        | fund
        v
      Funded ---- mark_delivered ----> Delivered
        |                                |
        | raise_dispute                  | approve
        |                                v
        +-----> Disputed              Completed (terminal)
                  |
                  | resolve_dispute(true)  -> Resolved (terminal)
                  | resolve_dispute(false) -> Refunded (terminal)
```

`raise_dispute` is valid from both `Funded` and `Delivered`; the arrows are
split in the diagram for readability.

## Invalid transitions and error codes

Every other `(state, operation)` pair is rejected and leaves the stored state
unchanged.

| Operation         | Valid from            | Error when invalid               |
| ----------------- | --------------------- | -------------------------------- |
| `fund`            | `Created`             | `Error::InvalidFundState` (4)    |
| `cancel`          | `Created`             | `Error::InvalidCancelState` (5)  |
| `mark_delivered`  | `Funded`              | `Error::InvalidDeliverState` (6) |
| `approve`         | `Delivered`           | `Error::InvalidApproveState` (7) |
| `raise_dispute`   | `Funded`, `Delivered` | `Error::InvalidDisputeState` (8) |
| `resolve_dispute` | `Disputed`            | `Error::InvalidResolveState` (9) |

Other errors:

| Error                | Code | When                                                   |
| -------------------- | ---- | ------------------------------------------------------ |
| `AlreadyInitialized` | 1    | `initialize` called on an already configured escrow    |
| `NotInitialized`     | 2    | Any method that reads state/config before `initialize` |
| `InvalidAmount`      | 3    | `initialize` called with `amount <= 0`                 |

## Events

Every successful call publishes a contract event:

| Event                | When                                  | Topics        | Data                                  |
| -------------------- | ------------------------------------- | ------------- | ------------------------------------- |
| `EscrowInitialized`  | `initialize` succeeds                 | none          | `seller`, `buyer`, `admin`, `resolver`, `amount`, `state` |
| `EscrowStateChanged` | Any successful state transition       | `from`, `to`  | `caller`, `amount`                    |

Failed calls publish no event, so consumers only see committed transitions.

## Test coverage

`src/lib.rs` contains `invalid_transition_matrix`, which runs every state
against every mutating method (56 state/operation pairs, counting both
`resolve_dispute` outcomes) and asserts either the exact allowed next state or
the exact operation-specific error plus an unchanged state.

`src/lifecycle_test.rs` (issue #809) covers the full happy path with fixed
Stellar addresses and a realistic USDC ticket price: create -> fund -> deliver
-> approve/complete, dispute -> release to seller, and cancel before funding.
Each step asserts the new state, the unchanged escrow amount, the recorded
authorization entry, and the emitted event.
