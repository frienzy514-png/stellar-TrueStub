# TrueStub — Contracts (placeholder)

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
- [`DEPLOYMENT.md`](./DEPLOYMENT.md) — planned testnet deployment flow, once
  a real contract exists (#29). Currently blocked on `DESIGN.md`'s outcome.

## Structure

```
contracts/
├── Cargo.toml                  # workspace root
├── contracts/
│   ├── escrow/                 # ticket escrow: config, validation, lookups
│   │   ├── Cargo.toml
│   │   └── src/{lib.rs,test.rs}
│   └── hello-world/            # example contract, safe to delete once a real one lands
│       ├── Cargo.toml
│       └── src/lib.rs
├── rust-toolchain.toml         # pinned Rust toolchain
└── .gitignore                  # /target
```

Add new contracts as siblings of `hello-world` under `contracts/contracts/`,
and list each in the workspace root `Cargo.toml`'s `members`.

## Escrow contract

`contracts/escrow` holds a buyer's payment in a supported asset. Failures are
typed `Error` codes, so clients get `Error(Contract, #N)` and the generated
`try_*` client methods return them.

| Function | Auth | Behaviour |
| --- | --- | --- |
| `initialize(admin, resolver, assets)` | admin | Sets the admin, dispute resolver and supported assets. Once only (`AlreadyInitialized` = 1). |
| `set_resolver(new_resolver)` | admin | Replaces the dispute resolver. Anyone else fails auth. |
| `set_asset_supported(asset, supported)` | admin | Adds or removes an accepted asset. |
| `create_escrow(buyer, seller, asset, amount) -> u64` | buyer | Returns the new ID (from 1). `InvalidAmount` (3) if `amount <= 0`; `UnsupportedAsset` (4) if the asset is not accepted. |
| `fund(escrow_id)` | buyer | Moves `amount` of `asset` from the buyer to the contract; status becomes `Funded`. `InvalidStatus` (6) if not `Created`; `UnsupportedAsset` (4) if the asset was removed. |
| `get_escrow(escrow_id) -> Escrow` | none | `id`, `buyer`, `seller`, `asset`, `amount`, `status`. A missing ID returns `EscrowNotFound` (5); it never returns empty data. |
| `escrow_exists(escrow_id) -> bool` | none | Check an ID without handling an error. |
| `escrow_count() -> u64` | none | Number of escrows created (= highest ID). |
| `admin()`, `resolver()`, `is_asset_supported(asset)` | none | Read the current config. `NotInitialized` (2) before `initialize`. |

## Building and testing

Requires the Rust toolchain plus the `wasm32-unknown-unknown` target (and,
for deploying, the [Soroban CLI](https://developers.stellar.org/docs/tools/developer-tools#soroban-cli)):

```bash
rustup target add wasm32-unknown-unknown

cd contracts
cargo test                                     # run unit tests
cargo build --target wasm32-unknown-unknown --release   # build the .wasm
```

The built contracts land at
`target/wasm32-unknown-unknown/release/{escrow,hello_world}.wasm`.

## Toolchain and versions

| Component | Version | Where it is pinned |
| --- | --- | --- |
| Rust toolchain | `1.91.0` (+ `rustfmt`, `clippy`) | `rust-toolchain.toml`; `rust-version` in `Cargo.toml` |
| Wasm target | `wasm32-unknown-unknown` | `rust-toolchain.toml` |
| `soroban-sdk` | `=29.0.1` | `[workspace.dependencies]` in `Cargo.toml` |
| `soroban-env-host` | `29.0.1` | `Cargo.lock` |
| `ed25519-dalek` | `2.2.0` | `Cargo.lock` (see below) |

1.91.0 is the minimum Rust version of `soroban-sdk` 29.0.1. `rustup` reads
`rust-toolchain.toml` when you run `cargo` inside `contracts/` and installs
that toolchain and target automatically, so local builds and CI use the same
compiler. Always build and test with `--locked` so the lockfile is not
re-resolved.

### Upgrading

1. Read the `soroban-sdk` release notes for breaking changes and its new
   `rust-version` (MSRV).
2. Change `soroban-sdk` in `[workspace.dependencies]`. Members use
   `workspace = true`, so this is the only place to edit.
3. Set `channel` in `rust-toolchain.toml` and `rust-version` in `Cargo.toml`
   to at least the new MSRV. Keep the two equal.
4. Run `cargo update -p soroban-sdk`, check that `ed25519-dalek` is still on
   2.x, and commit `Cargo.lock`.
5. `cargo fmt --all -- --check`, `cargo clippy --all-targets -- -D warnings`,
   `cargo test --locked`, then the wasm build. Delete and regenerate
   `test_snapshots/` only if the changes are expected.
6. If a newer `stellar` CLI or network rejects `wasm32-unknown-unknown`
   builds, switch the target to `wasm32v1-none` in `rust-toolchain.toml`,
   this README and the CI workflow together.

`Cargo.lock` is committed on purpose (standard for contract crates, unlike
most Rust libraries) — `soroban-env-host`'s own dependency range
allows `ed25519-dalek` to resolve to an incompatible 3.x that breaks its
`testutils` build (a `rand_core` major-version mismatch upstream, not
specific to this project). The lockfile pins it back to the working 2.x
line via `cargo update -p ed25519-dalek@3.0.0 --precise 2.2.0`; re-run that
if you ever delete the lockfile and hit the same build error.
