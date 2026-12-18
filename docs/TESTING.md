# Testing Guide

This guide covers how to run tests across all three workspaces in the
TrueStub monorepo: `apps/frontend`, `apps/backend`, and `contracts/`. It
explains what each test layer does, how CI exercises it, and what to know
before writing new tests.

---

## Table of Contents

- [Quick reference](#quick-reference)
- [Frontend testing](#frontend-testing)
  - [Unit and integration tests (Jest)](#unit-and-integration-tests-jest)
  - [End-to-end tests (Cypress)](#end-to-end-tests-cypress)
  - [Firebase security rules tests](#firebase-security-rules-tests)
  - [Visual regression (Storybook + Chromatic)](#visual-regression-storybook--chromatic)
  - [GraphQL codegen check](#graphql-codegen-check)
- [Backend testing](#backend-testing)
  - [Unit and integration tests (Jest)](#unit-and-integration-tests-jest-1)
  - [Smoke tests](#smoke-tests)
  - [Database migration tests](#database-migration-tests)
  - [Compiled server boot check](#compiled-server-boot-check)
- [Contracts testing](#contracts-testing)
- [Running tests in CI](#running-tests-in-ci)
- [Writing new tests](#writing-new-tests)

---

## Quick reference

Run these from the repo root unless noted otherwise.

| Command | What it runs |
|---|---|
| `yarn workspace @truestub/frontend test` | Frontend unit/integration tests (Jest, watch mode) |
| `yarn workspace @truestub/frontend test:ci` | Frontend tests in CI mode with coverage |
| `yarn workspace @truestub/frontend test:e2e` | Frontend E2E tests (Cypress, requires a running dev server) |
| `yarn workspace @truestub/backend test` | Backend unit/integration tests (Jest, sequential) |
| `yarn workspace @truestub/backend test:ci` | Backend tests in CI mode with coverage |
| `yarn workspace @truestub/backend test:smoke` | Backend route smoke tests only |
| `yarn test:contracts` | Contracts unit tests (`cargo test` in `contracts/`) |

Scoped from within the workspace directory:

```bash
cd apps/frontend && yarn test
cd apps/backend  && yarn test
cd contracts     && cargo test
```

---

## Frontend testing

The frontend uses **Jest 29** with **React Testing Library** for unit and
integration tests, **Cypress 14** for E2E tests, and
**`@firebase/rules-unit-testing`** for Firebase security rules validation.

### Unit and integration tests (Jest)

**Config:** `apps/frontend/jest.config.js` (uses `next/jest` to generate the
configuration, which wires up SWC transforms and Next.js path aliases).

**Test environment:** `jsdom` — tests run in a simulated browser environment.

**Setup file:** `apps/frontend/jest.setup.ts` imports
`@testing-library/jest-dom`, which extends Jest matchers with DOM assertions
like `toBeInTheDocument()` and `toHaveTextContent()`.

**Where tests live:**
- Files named `*.test.ts` or `*.test.tsx` co-located with the code they test
- Or inside `__tests__/` directories

**API mocking:** Network requests are intercepted with
[Mock Service Worker (MSW)](https://mswjs.io/). Request handlers live in
`mocks/handlers.ts`. MSW runs in the Node environment during Jest tests (not
the service worker variant). Import the mock server from your test setup
where needed.

**Path aliases:** `@/` resolves to `src/` via `moduleNameMapper` in the Jest
config, matching the TypeScript `paths` config.

**Running:**

```bash
# Watch mode (interactive, local dev)
yarn workspace @truestub/frontend test

# CI mode: single run, with coverage, never fails on zero test files
yarn workspace @truestub/frontend test:ci
```

**Coverage:** Thresholds are intentionally low (1% minimum across all
metrics) and are ratcheted upward incrementally. CI does not block on
coverage failures unless a threshold is explicitly raised.

---

### End-to-end tests (Cypress)

**Config:** `apps/frontend/cypress.config.ts` (or `.js`).

**Test location:** `apps/frontend/cypress/e2e/`

**Running:**

```bash
# Run all E2E specs headlessly (CI style)
yarn workspace @truestub/frontend test:e2e

# Open the interactive Cypress runner (local dev)
cd apps/frontend && yarn cypress open
```

The E2E suite requires a running frontend dev server on port 3000. Start it
in a separate terminal before opening Cypress:

```bash
yarn workspace @truestub/frontend dev
```

E2E tests are **not** run in the standard `frontend-ci.yml` workflow on every
PR. Run them locally before submitting changes that touch user-facing flows.

---

### Firebase security rules tests

**Framework:** `@firebase/rules-unit-testing` v5, which runs against the
[Firebase Emulator Suite](https://firebase.google.com/docs/emulator-suite).

**Test file:** `apps/frontend/src/firebase-rules.test.ts` (or similar — the
exact path is set in the frontend Jest config).

**When CI runs them:** The `firebase-rules` job in `frontend-ci.yml` triggers
only when `apps/frontend/firestore.rules` or `apps/frontend/storage.rules`
changes in a PR. It is a **required** status check — a PR that weakens a
security rule and breaks this test suite is blocked from merging.

**Running locally:**

Install the Firebase CLI and start the emulators:

```bash
npm install -g firebase-tools
firebase emulators:start --only firestore,storage
```

Then in a second terminal:

```bash
yarn workspace @truestub/frontend test:ci
```

The rules test file uses `initializeTestEnvironment` from
`@firebase/rules-unit-testing` to spin up an in-process emulator connection —
no separate emulator process is strictly required when the test file manages
it, but confirm against the specific test setup in your version.

---

### Visual regression (Storybook + Chromatic)

**Storybook** is used for developing and documenting UI components in
isolation. **Chromatic** captures visual snapshots on every PR and flags pixel
regressions.

```bash
# Start the Storybook dev server
yarn workspace @truestub/frontend storybook

# Build Storybook for static deployment
yarn workspace @truestub/frontend build-storybook

# Publish to Chromatic (CI does this automatically via chromatic.yml)
yarn workspace @truestub/frontend chromatic
```

Chromatic runs via `chromatic.yml` on every PR that touches the frontend.
The workflow uses `--exit-zero-on-changes`, so visual changes produce a
review in the Chromatic dashboard without blocking CI. A maintainer must
accept or reject the visual diff.

---

### GraphQL codegen check

The frontend's TypeScript types for GraphQL operations are generated from
the live Hasura schema. CI runs a codegen check to confirm the generated
types are up to date:

```bash
yarn workspace @truestub/frontend codegen:check
```

If the check fails, regenerate types locally (requires a reachable Hasura
endpoint in `NEXT_PUBLIC_HASURA_GRAPHQL_URL`):

```bash
yarn workspace @truestub/frontend codegen
```

Commit the updated generated files alongside your query changes.

---

## Backend testing

The backend uses **Jest 29** with **ts-jest** and **Supertest** for HTTP
assertions against the Express app.

### Unit and integration tests (Jest)

**Config:** `apps/backend/jest.config.cjs`

Key settings:
- `preset: "ts-jest"` — TypeScript is transpiled via ts-jest; type diagnostics
  in non-test source files are skipped (pre-existing type errors won't block
  test runs — `yarn typecheck` is the type gate).
- `testEnvironment: "node"` — no browser simulation.
- `roots: ["<rootDir>/src"]` — only files under `src/` are scanned.
- `testMatch: ["**/*.test.ts"]`
- `clearMocks: true` — mocks are reset between tests automatically.
- `--runInBand` — all backend test scripts run tests sequentially in a
  single process. This avoids state conflicts between tests that share
  module-level singletons.
- `setupFiles: ["<rootDir>/jest.setup.ts"]` — this file injects all required
  environment variables **before any module loads**. This is critical because
  `src/config/env.ts` validates env vars at import time using Zod; without
  the setup file, importing any backend module in a test triggers an
  immediate `ZodError`.

**Where tests live:** `*.test.ts` files co-located with the source they test
under `apps/backend/src/`.

**Running:**

```bash
# Interactive / local dev
yarn workspace @truestub/backend test

# CI mode with coverage
yarn workspace @truestub/backend test:ci
```

**Writing backend tests:** When testing a route or service that calls Hasura
or Firebase Admin, mock the transport layer (`src/lib/hasura.ts` or
`src/lib/firebase-admin.ts`) rather than the HTTP client. This keeps tests
fast and deterministic without a live Hasura or Firebase instance.

---

### Smoke tests

`src/routes.smoke.test.ts` exercises the HTTP contract of every mounted
route at a high level:

- `GET /health` returns `200`
- `GET /health/deep` returns `200`, `200` (degraded), or `503`
- Auth-protected `POST` routes (`/api/refunds/claim`,
  `/api/transfers/initiate`, `/api/changelog`, `/api/disputes`) return `401`
  without a token and `401` with a syntactically valid but unverifiable token
- `POST /webhooks/escrow-status` rejects unsigned deliveries

These tests import the Express app and use Supertest — no network calls, no
Postgres, no Firebase. They run on every CI push alongside the full Jest suite.

```bash
yarn workspace @truestub/backend test:smoke
```

---

### Database migration tests

CI does not run migration tests through Jest. Instead, `backend-ci.yml`
exercises migrations directly against a real Postgres 15 service container:

1. **Snapshot** the public schema before migrations.
2. **Apply** all migrations with `migrate:up --check-order`.
3. **Roll back** every migration individually in reverse order using a loop.
4. **Assert** the schema is identical to the pre-migration snapshot (no tables
   left behind).
5. **Re-apply** all migrations to confirm they still run cleanly on top of the
   rolled-back schema.

If a migration's `-- Down Migration` section is broken or leaves tables
behind, step 3 or 4 fails CI. Every migration file must have a correct and
complete down migration.

To run this loop locally against a clean database:

```bash
# Apply
yarn workspace @truestub/backend migrate:up

# Roll back all (count the files first)
count=$(ls apps/backend/src/db/migrations/*.sql | wc -l)
for i in $(seq $count); do yarn workspace @truestub/backend migrate:down; done

# Re-apply
yarn workspace @truestub/backend migrate:up
```

---

### Compiled server boot check

`backend-ci.yml` also boots the compiled `dist/index.js` (the production
artifact, not the `tsx`-interpreted source) and asserts:

- `GET /health` returns `200` within 30 seconds
- `POST /api/refunds/claim`, `POST /api/transfers/initiate`,
  `POST /api/changelog`, and `POST /api/disputes` all return `401` without
  a token

This catches startup crashes that unit tests cannot — for example, a module
that works under `tsx` but fails when compiled by `tsc`. It runs against a
real Postgres service container with a placeholder Firebase credential.

---

## Contracts testing

The `contracts/` workspace is a Rust/Soroban Cargo workspace containing a
`hello-world` placeholder contract. It is not wired to the running
application.

**Framework:** Rust's built-in test runner via `cargo test`.

**Running from the repo root:**

```bash
yarn test:contracts
```

Which is equivalent to:

```bash
cd contracts && cargo test
```

**CI also runs:**

```bash
# Format check (non-destructive — fails if any file would change)
cargo fmt --check

# Lint with all warnings treated as errors
cargo clippy -- -D warnings

# Release build targeting Soroban's WASM target
cargo build --target wasm32-unknown-unknown --release
```

After the WASM build, `contracts-ci.yml` performs a **Soroban sandbox smoke
deploy**: it starts a local `stellar/quickstart:latest` Docker container,
deploys `hello-world.wasm`, invokes `hello --to Dev`, and asserts the
response contains `"Hello"` and `"Dev"`.

Before pushing contract changes, run all three checks locally:

```bash
cd contracts
cargo fmt
cargo clippy -- -D warnings
cargo test
cargo build --target wasm32-unknown-unknown --release
```

> **Lockfile note:** `contracts/Cargo.lock` is committed intentionally.
> `ed25519-dalek` is pinned to 2.x to avoid an incompatibility with
> `soroban-env-host`. Do not delete `Cargo.lock` or run `cargo update`
> without re-applying the pin. See
> [`TROUBLESHOOTING.md`](TROUBLESHOOTING.md#cargo-build-fails-with-ed25519-dalek-version-error)
> for the fix if you encounter this.

---

## Running tests in CI

| CI workflow | Trigger | Tests it runs |
|---|---|---|
| `frontend-ci.yml` | PR touching `apps/frontend/**` | `test:ci` (Jest + coverage), Firebase rules tests (if rules files changed), Chromatic visual regression |
| `backend-ci.yml` | PR touching `apps/backend/**` | `test` (Jest), `test:smoke`, migration up/rollback/re-apply cycle, compiled server boot check |
| `contracts-ci.yml` | PR touching `contracts/**` | `cargo test`, `cargo fmt --check`, `cargo clippy -D warnings`, WASM build, Soroban sandbox smoke deploy |

All three workflows require pull requests against `main` and run on
`ubuntu-latest`. They share the same Node 20 and Yarn 4 setup steps.

---

## Writing new tests

### Frontend

- Place test files in a `__tests__/` directory next to the component, or as
  `ComponentName.test.tsx` alongside `ComponentName.tsx`.
- Use React Testing Library's `render`, `screen`, and `userEvent` — avoid
  querying by implementation details like class names or component internals.
- Mock network requests with MSW handlers in `mocks/handlers.ts` rather than
  mocking `fetch` or `axios` directly. This keeps tests close to real network
  behaviour.
- For hooks or utilities that call Firebase or Apollo directly, mock the
  relevant SDK method at the module level with `jest.mock(...)`.
- Keep tests independent — use `beforeEach` / `afterEach` to reset any shared
  state rather than relying on test order.

### Backend

- Write tests in `*.test.ts` files under `apps/backend/src/`.
- For route tests, import the Express app and use Supertest (`request(app)`)
  rather than starting a real server.
- Mock Hasura via `src/lib/hasura.ts` and Firebase Admin via
  `src/lib/firebase-admin.ts` at the module boundary.
- Do not use real Postgres in unit tests — if your code path requires a
  database query, mock `src/lib/hasura.ts`'s `hasuraRequest` or the relevant
  `HasuraService` method.
- Remember that `src/config/env.ts` runs at import time. If your test needs
  an env var that is not in `jest.setup.ts`, add it there (not in the test
  file, which loads after modules have already initialised).

### Contracts

- Add Rust `#[test]` functions inside the contract source file or in a
  `tests/` module. Soroban's test utilities (`soroban_sdk::testutils`) provide
  a mock environment (`Env::default()`) for unit testing contract logic
  without deploying to a network.
- Run `cargo test` locally before pushing — clippy warnings are errors in CI.
