# Planned CI for contracts/

Tracking issues: #28, #813. Implemented in
[`.github/workflows/contracts-ci.yml`](../.github/workflows/contracts-ci.yml).

## Why a separate job

`contracts/` is a Rust/Cargo workspace, unlike the rest of the repo (Yarn/
Node). It needs its own toolchain setup and can't share a Node-based CI job.

## Planned workflow

File: `.github/workflows/contracts-ci.yml`

- **Trigger:** `push` and `pull_request`, path-filtered to `contracts/**` (and
  to the workflow file itself).
- **Steps:**
  1. `actions/checkout`
  2. Install the pinned Rust toolchain (`1.91.0`, the minimum supported Rust
     version of `soroban-sdk` 29.0.1) plus the `wasm32-unknown-unknown`
     target via `dtolnay/rust-toolchain`. Bump it together with `soroban-sdk`.
  3. Cache `~/.cargo/registry`, `~/.cargo/git`, and `contracts/target`, keyed
     on `contracts/Cargo.lock`.
  4. `cd contracts && cargo test`
  5. `cd contracts && cargo build --target wasm32-unknown-unknown --release`
- **Must run against the committed `Cargo.lock`** (no `cargo update` step).
  `contracts/README.md` documents that the lockfile pins `ed25519-dalek` to
  a working version to route around an upstream `soroban-env-host`
  dependency conflict; CI needs to verify that pin keeps working, not
  re-resolve around it.

## Acceptance criteria (from #28)

- PRs touching `contracts/**` get a passing/failing check.
- The workflow catches the kind of dependency-resolution break documented in
  `contracts/README.md`.

## Status

Implemented. The `contracts` job runs `cargo fmt --check`, `cargo clippy`,
`cargo test --locked`, and the wasm release build on every push and PR that
touches `contracts/**` or the workflow file. The `smoke-deploy` job deploys
`hello-world` to a local Soroban sandbox and invokes it.
