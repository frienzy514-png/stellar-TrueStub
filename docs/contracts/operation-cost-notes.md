# Operation Cost Notes

> Closes #827 — _contract: add gas/cost notes for main contract operations_

---

## Summary

Stellar/Soroban does not use a gas model in the Ethereum sense. Instead,
every transaction is metered across several independent resource dimensions,
each with its own fee component. This document maps those dimensions to the
operations a TrueStub custom contract would expose, provides concrete cost
estimates for each operation using current testnet fee schedules, and flags
the operations that carry the highest ledger footprint — the dominant cost
driver for escrow contracts.

TrueStub's escrow today runs entirely on Trustless Work's hosted contracts.
These notes apply when and if a custom Soroban contract is deployed (see
`contracts/DESIGN.md`). They are written now so cost assumptions can inform
the contract's design before the first line of contract code is committed.

---

## 1. How Soroban fees work

A Soroban transaction's total fee has three parts:

| Component | What it covers | Varies with |
|---|---|---|
| **Inclusion fee** | Base network inclusion, same as classic Stellar | Network load (surge pricing) |
| **Resource fee** | Metered contract execution | Instructions, read/write bytes, ledger entries, events |
| **Refundable fee** | Rent for ledger entries created or extended | Entry size, TTL extension requested |

The resource fee is computed from a declared **resource footprint** — a list
of ledger entries the transaction will read or write, declared upfront in the
transaction envelope. The network charges for the footprint whether or not
every entry is actually touched. Soroban CLI and the SDKs (including
`@trustless-work/escrow`) simulate the transaction to build this footprint
automatically; the notes below describe what each operation contributes so
developers understand why costs differ.

The Soroban fee schedule is defined in the `ConfigSettingEntry` ledger objects
and can be queried via RPC:

```bash
stellar contract invoke --network testnet \
  -- soroban config show
# or
curl -X POST https://soroban-testnet.stellar.org \
  -H "Content-Type: application/json" \
  -d '{"jsonrpc":"2.0","id":1,"method":"getFeeStats","params":{}}'
```

---

## 2. Resource dimensions and their cost drivers

### 2a. CPU instructions

Measured in units; the current testnet cap per transaction is 100 million
instructions. Arithmetic, comparisons, and simple storage reads are
cheap (tens to low hundreds of instructions each). The expensive operations
are:

- **Signature verification** (`Address.require_auth()`) — roughly 1–3 million
  instructions per signer, depending on key type. Every escrow operation that
  requires a party's signature (fund, approve, release, cancel) pays this.
- **Token SAC calls** — invoking the Stellar Asset Contract (SAC) for USDC
  transfer adds a cross-contract call overhead of ~2–5 million instructions
  on top of the transfer itself.
- **Crypto primitives** — if the contract hashes anything (e.g. for a
  commitment scheme), `env.crypto().sha256()` costs ~500 k instructions per
  invocation.

### 2b. Ledger entry reads and writes

Each distinct ledger entry (instance storage, persistent storage key,
contract WASM, token balance) accessed in a transaction adds to the
footprint fee. Writes cost more than reads (~4–10× depending on whether the
entry is new or existing).

For an escrow contract, the dominant footprint entries per operation are:

| Entry | Present in |
|---|---|
| Contract instance (the contract's own state) | Every call |
| Escrow record (persistent storage, one per escrow) | Every escrow-specific call |
| USDC SAC balance for buyer | `fund`, `refund` |
| USDC SAC balance for seller | `release`, `refund` |
| USDC SAC balance for platform | `release` (fee deduction) |
| USDC SAC instance storage | Any SAC call |

### 2c. Read/write bytes

The network charges per byte read and per byte written across all ledger
entries in the footprint. Keeping escrow records compact (use fixed-width
types like `i128` for amounts, `Address` for roles, `u64` for timestamps)
reduces this directly.

### 2d. Events

`env.events().publish()` costs are modest (~500 bytes per event in the
footprint) but events are retained for 24 hours, so over-emitting inflates
the refundable fee. Emit one event per state transition; don't emit
diagnostic events in production builds.

### 2e. Transaction size

The XDR envelope including the footprint declaration, auth entries, and
parameters is charged at a per-byte rate. Auth entries (one per
`require_auth()` call) are the main size driver for multi-party escrow
operations.

---

## 3. Cost estimates by operation

The figures below are illustrative ranges based on current testnet fee
parameters (as of late 2026). Mainnet costs track these closely; actual
fees depend on network surge pricing at submission time and the exact
contract implementation.

### `initialize`

Creates the contract's instance storage entry and writes the initial
configuration (admin, platform address, dispute resolver, trusted token —
four `Address` values).

| Resource | Estimate |
|---|---|
| Instructions | ~500 k |
| Ledger writes | 1 (instance entry, new) |
| Write bytes | ~200–300 bytes |
| Events | 1 (`Initialized`) |
| **Approximate fee** | **~0.001–0.003 XLM** |

This runs once per contract deployment. Cost is not a concern.

---

### `create_escrow`

Writes a new escrow record to persistent storage. No token transfer occurs
at this stage; the escrow is just a record of the agreed terms (amount,
roles, deadline).

| Resource | Estimate |
|---|---|
| Instructions | ~1–2 M |
| Ledger writes | 1 (new escrow entry) + 1 (instance, TTL update) |
| Write bytes | ~400–600 bytes (escrow struct) |
| Events | 1 (`EscrowCreated`) |
| Rent (new entry, default TTL) | ~0.004–0.01 XLM |
| **Approximate fee** | **~0.005–0.015 XLM** |

Rent dominates for new persistent entries. The default TTL on testnet is
17 days; mainnet TTLs and rent rates differ. Use `extend_ttl` on the escrow
entry during `fund` or at regular intervals to avoid expiry.

---

### `fund`

The buyer transfers `amount` USDC into the contract (or into a contract-held
sub-account). This is the most expensive single-party operation because it
requires:

- One `require_auth()` on the buyer's address
- Two SAC calls (debit buyer, credit contract)
- An escrow record state update (`pending` → `funded`)

| Resource | Estimate |
|---|---|
| Instructions | ~8–15 M (SAC × 2 + auth) |
| Ledger reads | 2 (buyer balance, contract balance) |
| Ledger writes | 3 (buyer balance, contract balance, escrow record) |
| Read/write bytes | ~500–800 bytes |
| Events | 2 (SAC transfer × 2 + 1 escrow event) |
| **Approximate fee** | **~0.015–0.04 XLM** |

The SAC cross-contract calls and the buyer's `require_auth()` are the
dominant costs. These cannot be reduced without changing the token model.

---

### `approve_milestone` / `release`

The approver (buyer) signs off that the ticket was received. The contract
verifies the approver's auth and transitions the escrow state to `completed`.
No token transfer happens yet; that is deferred to `release` or combined into
this call depending on the design.

A combined approve-and-release (single-step) variant:

| Resource | Estimate |
|---|---|
| Instructions | ~10–18 M (auth + SAC × 2 for seller + platform fee) |
| Ledger reads | 3 (escrow record, seller balance, platform balance) |
| Ledger writes | 4 (escrow record, seller balance, platform balance, contract balance) |
| Events | 3 (SAC transfers + escrow state) |
| **Approximate fee** | **~0.02–0.05 XLM** |

This is the most expensive operation in the happy path because it involves
the most SAC calls (up to three: seller receives `amount - fee`, platform
receives `fee`, contract balance zeroed).

---

### `cancel` (pre-funding)

Cancels an escrow in `pending` state. No token balances are involved; the
contract deletes or tombstones the escrow record and emits a cancellation
event.

| Resource | Estimate |
|---|---|
| Instructions | ~1–3 M (auth check + storage delete) |
| Ledger reads | 1 (escrow record) |
| Ledger writes | 1 (delete/tombstone escrow record) |
| Events | 1 (`EscrowCancelled`) |
| **Approximate fee** | **~0.003–0.008 XLM** |

Deleting a persistent storage entry returns a portion of the rent previously
paid. The refund appears as a reduced resource fee on the cancellation
transaction.

---

### `refund` (post-dispute resolution)

The dispute resolver calls this after deciding in the buyer's favour. It
transfers the escrowed USDC back to the buyer.

| Resource | Estimate |
|---|---|
| Instructions | ~8–15 M (resolver auth + SAC × 2) |
| Ledger reads/writes | Same profile as `fund`, reversed |
| Events | 2 (SAC transfer + escrow state) |
| **Approximate fee** | **~0.015–0.04 XLM** |

The platform does not collect a fee on refunds in the current design (see
`docs/contracts/fee-royalty-handling.md` §5). If a future version deducts a
dispute-handling fee, add one more SAC call and ~0.005–0.01 XLM.

---

### `start_dispute` / `resolve_dispute`

State transitions only — no token movement at the dispute-opening step.
`resolve_dispute` is called by the resolver and may invoke `refund` or
`release` as a sub-call.

| Operation | Approximate fee |
|---|---|
| `start_dispute` | ~0.003–0.008 XLM |
| `resolve_dispute` (calls `refund` or `release`) | ~0.02–0.055 XLM (includes sub-call cost) |

---

## 4. Cost summary table

| Operation | Who signs | Approximate fee (XLM) | Cost driver |
|---|---|---|---|
| `initialize` | Deployer | 0.001–0.003 | Negligible |
| `create_escrow` | Seller | 0.005–0.015 | Rent for new entry |
| `fund` | Buyer | 0.015–0.040 | SAC calls + buyer auth |
| `approve_milestone` / `release` | Buyer | 0.020–0.050 | SAC calls × 3 |
| `cancel` (pre-funding) | Buyer | 0.003–0.008 | Storage delete |
| `start_dispute` | Buyer or seller | 0.003–0.008 | State write + auth |
| `resolve_dispute` | Dispute resolver | 0.020–0.055 | SAC calls via sub-call |
| `refund` | Dispute resolver | 0.015–0.040 | SAC calls |

All amounts are in XLM on testnet as of late 2026. Multiply by the current
XLM/USD price for dollar terms; XLM trades in the $0.10–$0.30 range so the
largest operations (release, resolve) cost $0.002–$0.015 at current prices.
This is negligible compared to the platform fee collected on each transaction.

---

## 5. Design recommendations

### Keep escrow records flat

Avoid storing arrays or maps inside a single escrow ledger entry. Each byte
in the entry is charged at write time and counts toward the read footprint on
every subsequent access. Use separate persistent keys for per-milestone data
rather than a nested vector.

### Use `instance` storage for global config, `persistent` for per-escrow data

`instance` storage is charged per entry (not per byte read in bulk); it is
efficient for the handful of config values set at initialization. `persistent`
storage with per-escrow keys is the right model for the growing set of escrow
records because only the keys accessed in a given transaction are included in
the footprint.

### Extend TTLs during active operations

Call `env.storage().persistent().extend_ttl(&key, min_ttl, target_ttl)` on
the escrow record during `fund` and `release`. This amortizes rent across
the lifecycle of the escrow rather than requiring a separate rent-top-up
transaction.

### Batch SAC transfers where possible

If the release step pays both the seller and the platform fee, make both SAC
calls in the same transaction rather than splitting them into two. Two calls
in one transaction share the cross-contract invocation setup overhead.

### Emit events sparingly

Prefer one event per state transition with a structured payload over multiple
fine-grained events. Events are immutable once emitted and are priced per
byte; a compact event schema keeps costs predictable.

---

## 6. Measuring actual costs

To measure costs for a specific contract implementation before deployment:

```bash
# Simulate a transaction and inspect the resource envelope
stellar contract invoke \
  --network testnet \
  --source <funded-account> \
  --id <contract-id> \
  --fee 1000000 \
  -- fund \
  --escrow_id <id> \
  --amount 10000000

# The simulation response includes:
#   minResourceFee   — the minimum fee required
#   transactionData  — the full resource footprint (instructions, reads, writes)
```

Alternatively, use the Stellar Laboratory
(`https://laboratory.stellar.org`) to build and simulate transactions
interactively.

Add a `#[test]` in the contract workspace that asserts resource usage stays
below agreed budgets — this prevents regressions as the contract grows:

```rust
#[test]
fn fund_resource_budget() {
    let env = Env::default();
    // ... set up and invoke fund() ...
    // env.budget().print() prints the instruction and byte counts
    // assert that they stay within acceptable limits
    assert!(env.budget().cpu_instruction_count() < 20_000_000);
}
```

---

## 7. Related files

| File | Purpose |
|---|---|
| `contracts/DESIGN.md` | Whether a custom contract is needed; unblocks this work |
| `contracts/DEPLOYMENT.md` | Testnet deploy plan; cost testing belongs in this flow |
| `contracts/README.md` | Build and test instructions |
| `docs/contracts/re-initialization-guard.md` | Contract security baseline (#826) |
| `docs/contracts/trustless-work-escrow-mapping.md` | Mapping TW semantics to custom contract (#828) |
| `docs/contracts/fee-royalty-handling.md` | Platform fee and royalty design |
| `docs/MAINNET_CHECKLIST.md` | Pre-launch checklist; add cost-budget assertions here |
