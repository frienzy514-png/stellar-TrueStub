# TrueStub — Contracts

This is a placeholder Soroban/Rust Cargo workspace, not a Yarn workspace —
it isn't wired into `apps/frontend` or `apps/backend`, and nothing in the
app calls it. It's here to give future custom-contract work a home.

## Why this exists (and why there's nothing "real" here yet)

TrueStub's escrow today runs entirely through **Trustless Work's hosted
escrow contracts**, called from `apps/frontend` via the
[`@trustless-work/escrow`](https://docs.trustlesswork.com/trustless-work)
SDK — see `apps/frontend/src/lib/trustless-work/`. There's no need to
deploy or maintain a custom Soroban contract for that to work. This
workspace exists for whenever that changes: a contract specific to
TrueStub's ticket-resale flow that Trustless Work's generic escrow
contracts don't cover.

## Planning docs

- [`DESIGN.md`](./DESIGN.md) — does TrueStub need a custom Soroban contract?
  Current recommendation: no, stay on Trustless Work's hosted escrow (#27).
- [`CI.md`](./CI.md) — planned GitHub Actions job for this workspace (#28).
- [`STATE_MACHINE.md`](./STATE_MACHINE.md) — escrow states and allowed
  transitions (create/fund/release/refund/dispute/expire), with the errors
  each rule raises (#812).
- [`DEPLOYMENT.md`](./DEPLOYMENT.md) — planned testnet deployment flow, once
  a real contract exists (#29). Currently blocked on `DESIGN.md`'s outcome.

## Structure

```
contracts/
├── Cargo.toml                  # workspace root
├── contracts/
│   ├── escrow/                 # ticket-resale escrow state machine
│   │   ├── Cargo.toml
│   │   ├── AUTHORIZATION.md    # roles, protected methods, and auth assumptions
│   │   ├── STATE_MACHINE.md    # documented states, transitions, and errors
│   │   └── src/lib.rs
│   └── hello-world/            # example contract, safe to delete once a real one lands
│       ├── Cargo.toml
│       └── src/lib.rs
├── rust-toolchain.toml         # pinned Rust toolchain
└── .gitignore                  # /target
```

The `escrow` contract enforces the state machine documented in
[`contracts/escrow/STATE_MACHINE.md`](./contracts/escrow/STATE_MACHINE.md)
(issue #808) and the role model documented in
[`contracts/escrow/AUTHORIZATION.md`](./contracts/escrow/AUTHORIZATION.md)
(issue #807). Add new contracts as siblings under `contracts/contracts/`, and
list each in the workspace root `Cargo.toml`'s `members`.

## Prerequisites

Requires the Rust toolchain plus the `wasm32v1-none` target and the
[Stellar CLI](https://developers.stellar.org/docs/tools/developer-tools#stellar-cli)
v25.2.0+ (`soroban-sdk` 29 requires `stellar contract build` and its spec
shaking step):

```bash
rustup target add wasm32v1-none

cd contracts
cargo test                        # run unit tests
stellar contract build --locked   # build the .wasm files
```

The built contracts land at
`target/wasm32v1-none/release/hello_world.wasm` and
`target/wasm32v1-none/release/escrow.wasm`.

`Cargo.lock` is committed on purpose (standard for contract crates, unlike
most Rust libraries) — `soroban-env-host`'s own dependency range
allows `ed25519-dalek` to resolve to an incompatible 3.x that breaks its
`testutils` build (a `rand_core` major-version mismatch upstream, not
specific to this project). The lockfile pins it back to the working 2.x
line via `cargo update -p ed25519-dalek@3.0.0 --precise 2.2.0`; re-run that
if you ever delete the lockfile and hit the same build error.
