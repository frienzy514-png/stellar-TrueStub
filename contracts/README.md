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
│   └── hello-world/            # example contract, safe to delete once a real one lands
│       ├── Cargo.toml
│       └── src/lib.rs
└── .gitignore                  # /target
```

Add new contracts as siblings of `hello-world` under `contracts/contracts/`,
and list each in the workspace root `Cargo.toml`'s `members`.

## Prerequisites

- Rust `1.91.0` or newer (the minimum for `soroban-sdk` 29.0.1; CI pins
  exactly `1.91.0`) via [rustup](https://rustup.rs)
- The `wasm32-unknown-unknown` target
- The [Stellar CLI](https://developers.stellar.org/docs/tools/cli) (`stellar`)
  for deploying and invoking — only needed for deployment
- Docker, if you want a local Soroban sandbox

```bash
rustup toolchain install 1.91.0
rustup target add wasm32-unknown-unknown --toolchain 1.91.0
cargo install --locked stellar-cli
```

## Build and test

Run from `contracts/`:

```bash
cargo fmt --all -- --check                                       # formatting
cargo clippy --locked --all-targets --all-features -- -D warnings  # lint
cargo test --locked                                              # unit tests
cargo build --locked --target wasm32-unknown-unknown --release   # build the .wasm
```

The built contract lands at
`target/wasm32-unknown-unknown/release/hello_world.wasm`. CI runs the same
commands; see [`CI.md`](./CI.md).

## Deploy

There is no real contract to ship yet, so these steps deploy the
`hello-world` placeholder. The plan for a real testnet deployment is in
[`DEPLOYMENT.md`](./DEPLOYMENT.md).

Local sandbox (the same flow CI's `smoke-deploy` job runs):

```bash
docker run -d --name soroban-sandbox -p 8000:8000 stellar/quickstart:latest --local --enable rpc
stellar network add local \
  --rpc-url http://localhost:8000/soroban/rpc \
  --network-passphrase "Standalone Network ; February 2017"
stellar keys generate deployer --network local --fund
stellar contract deploy \
  --wasm target/wasm32-unknown-unknown/release/hello_world.wasm \
  --source deployer --network local --alias hello
stellar contract invoke --id hello --source deployer --network local -- hello --to Dev
```

Testnet: replace `local` with `testnet`, and fund the key with
`stellar keys generate deployer --network testnet --fund`.

## Contract entrypoints

| Contract | Entrypoint | Description |
|---|---|---|
| `hello-world` | `hello(to: Symbol) -> Vec<Symbol>` | Returns `["Hello", to]`. Placeholder only; nothing in the app calls it |

When a real escrow contract lands, it should expose entrypoints matching the
transitions in [`STATE_MACHINE.md`](./STATE_MACHINE.md): create, fund,
release, dispute, resolve (refund), and expire.

## Relationship to Trustless Work

All escrow today runs on Trustless Work's hosted contracts through the
`@trustless-work/escrow` SDK in `apps/frontend/src/lib/trustless-work/`, with
dispute resolution and refunds signed by the backend
(`apps/backend/src/lib/trustless-work.ts`). Nothing in this workspace is
deployed or called by the app. [`DESIGN.md`](./DESIGN.md) explains why and
what would change that decision.

`Cargo.lock` is committed on purpose (standard for contract crates, unlike
most Rust libraries) — `soroban-env-host`'s own dependency range
allows `ed25519-dalek` to resolve to an incompatible 3.x that breaks its
`testutils` build (a `rand_core` major-version mismatch upstream, not
specific to this project). The lockfile pins it back to the working 2.x
line via `cargo update -p ed25519-dalek@3.0.0 --precise 2.2.0`; re-run that
if you ever delete the lockfile and hit the same build error.
