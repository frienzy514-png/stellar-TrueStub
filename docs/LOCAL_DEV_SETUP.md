# End-to-End Local Development Setup Guide

> Closes #829 — _docs: add end-to-end local development setup guide_

This guide walks a new contributor from a clean machine to a running local
TrueStub stack: frontend, backend, Postgres + Hasura, migrations applied,
webhook path verified, and (optionally) the Soroban contracts workspace
building. It consolidates material that previously lived in
[`CONTRIBUTING.md`](../CONTRIBUTING.md), the workspace READMEs, and
[`docs/TROUBLESHOOTING.md`](TROUBLESHOOTING.md) into one ordered walkthrough.

---

## Table of Contents

1. [Choose your target stack](#1-choose-your-target-stack)
2. [Prerequisites](#2-prerequisites)
3. [Clone and install dependencies](#3-clone-and-install-dependencies)
4. [Frontend-only setup (minimum viable)](#4-frontend-only-setup-minimum-viable)
5. [Full stack: Postgres + Hasura + backend via Docker](#5-full-stack-postgres--hasura--backend-via-docker)
6. [Backend without Docker](#6-backend-without-docker)
7. [Applying database migrations](#7-applying-database-migrations)
8. [Verifying the stack end-to-end](#8-verifying-the-stack-end-to-end)
9. [Simulating Trustless Work webhooks locally](#9-simulating-trustless-work-webhooks-locally)
10. [Optional: Soroban contracts workspace](#10-optional-soroban-contracts-workspace)
11. [Running checks before pushing](#11-running-checks-before-pushing)
12. [Common pitfalls](#12-common-pitfalls)

---

## 1. Choose your target stack

Not every change needs the full stack. Pick the smallest setup that covers
the code you're touching:

| You are working on… | Stack you need |
|---|---|
| UI components, pages, styling | Frontend only (§4) |
| Hasura-backed data flows, GraphQL wiring | Frontend + a reachable Hasura endpoint (remote, or §5) |
| Backend routes, services, migrations | Full stack (§5 or §6) |
| Webhook handling / escrow status flow | Backend + webhook simulator (§9) |
| Soroban contract code | Contracts workspace only (§10) |

The frontend runs standalone — it talks directly to remote Firebase (auth)
and a remote Hasura GraphQL endpoint (data), so the sibling backend and
`contracts/` workspace are never required to render and use the app.

---

## 2. Prerequisites

### Node.js and Yarn

The repo pins Node and Yarn via its manifests:

- **Node.js 20+** — `.nvmrc` contains `lts/iron`. If you use nvm:
  ```bash
  nvm use        # reads .nvmrc
  node --version # v20.x
  ```
- **Yarn 4.9.4 via Corepack** — the root `package.json` pins
  `yarn@4.9.4` in its `packageManager` field. Enable Corepack and confirm:
  ```bash
  corepack enable
  yarn --version   # must print 4.9.4
  ```

Do **not** use `npm install` — this is a Yarn workspaces monorepo and npm
will not resolve workspace dependencies correctly.

### Docker (only for the full stack)

Docker Desktop (or an equivalent container runtime) is needed for §5. The
root `docker-compose.yml` brings up Postgres 15, Hasura v2.36.0, and the
backend as three services.

### A Stellar wallet (only for escrow flows)

Browser-based escrow operations (create, fund, release) need a connected
wallet. **Freighter** is the recommended and tested option. For local
development always create a **testnet** account — never connect a mainnet
wallet to a local environment.

### Credentials you may need

| Credential | Needed for | Where to get it |
|---|---|---|
| Firebase web app config (6 `NEXT_PUBLIC_FIREBASE_*` values) | Any frontend work | Firebase Console → Project Settings → Your apps → Web app → SDK setup |
| Firebase Admin service account | Backend startup, auth-protected routes | Firebase Console → Project Settings → Service accounts → Generate new private key |
| Hasura endpoint URL | Data-backed pages | Provided by the maintainer, or your own §5 stack |
| Trustless Work API key | Escrow operations | [Trustless Work dashboard](https://docs.trustlesswork.com/trustless-work) |
| Trustless Work webhook secret | Webhook route testing | Any string locally (see §9) |

Maintainers provide shared Firebase/Hasura credentials for the project;
Trustless Work credentials are only needed for escrow work.

### Rust toolchain (only for §10)

`rustup` with the `wasm32-unknown-unknown` target, plus the
[Soroban CLI](https://developers.stellar.org/docs/tools/developer-tools#soroban-cli)
if you intend to deploy to testnet.

---

## 3. Clone and install dependencies

```bash
git clone https://github.com/<your_user>/stellar-TrueStub
cd stellar-TrueStub
corepack enable
yarn install
```

`yarn install` installs dependencies for **both** Yarn workspaces
(`apps/frontend`, `apps/backend`). The `contracts/` directory is a separate
Cargo workspace and is not part of this install — see §10.

Verify the toolchain picked up the pinned versions:

```bash
yarn --version   # 4.9.4
node --version   # v20.x
```

---

## 4. Frontend-only setup (minimum viable)

### 4a. Create the env file

```bash
cp apps/frontend/.env.example apps/frontend/.env.local
```

`apps/frontend/.env.local` is git-ignored; never commit it.

### 4b. Fill in the required blocks

The minimum for the app to render and authenticate:

```bash
# Firebase Client SDK — all six values required
NEXT_PUBLIC_FIREBASE_API_KEY=...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=<project>.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=...
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=<project>.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=...
NEXT_PUBLIC_FIREBASE_APP_ID=...

# Hasura GraphQL endpoint — must end with /v1/graphql
NEXT_PUBLIC_HASURA_GRAPHQL_URL=.../v1/graphql
```

Optional blocks and their meaning are documented inline in
`apps/frontend/.env.example` and in the frontend README's Environment
Variables section — including `BACKEND_URL` / `NEXT_PUBLIC_BACKEND_URL`
(leave at the `http://localhost:4000` defaults until §5/§6 is running) and
the `NEXT_PUBLIC_TRUSTLESS_*` escrow block. Two rules apply everywhere:

- **Never** set `NEXT_PUBLIC_HASURA_ADMIN_SECRET` or any admin secret in the
  frontend env — that is a security incident. The non-public
  `HASURA_GRAPHQL_ADMIN_SECRET` variable is for server-side Next.js code
  only, when explicitly needed.
- **Always** keep `NEXT_PUBLIC_TRUSTLESS_NETWORK=testnet` locally. The
  backend cross-checks this against its own `STELLAR_NETWORK` at startup and
  refuses to boot on mismatch.

### 4c. Firebase project settings

In the Firebase Console for the project whose config you copied:

1. **Authentication → Sign-in method**: enable **Email/Password** (Register
   and Login fail without it).
2. If you will exercise the optional TOTP two-factor flow
   (`/dashboard/profile/security`), also enable
   **Multi-factor authentication → TOTP**.

### 4d. Start the dev server

From the repo root:

```bash
yarn dev
# or scoped: yarn workspace @truestub/frontend dev
```

The app serves on **http://localhost:3000**. Verify: the landing page loads,
and you can register/sign in with an email-password test account.

### 4e. Optional: escrow flow (testnet)

To exercise Trustless Work escrow create/fund/release you additionally need:

- `NEXT_PUBLIC_API_KEY` (Trustless Work bearer token) and the
  `NEXT_PUBLIC_TRUSTLESS_API_URL` / `..._DEV` base URLs from the env example.
- The Freighter wallet extension with a funded **testnet** account
  (use [Friendbot](https://friendbot.stellar.org/) to fund it).

---

## 5. Full stack: Postgres + Hasura + backend via Docker

The root `docker-compose.yml` defines three services:

| Service | Image / build | Host port |
|---|---|---|
| `postgres` | `postgres:15` | 5432 |
| `hasura` | `hasura/graphql-engine:v2.36.0` | 8080 |
| `backend` | built from `apps/backend/Dockerfile` | 4000 |

### 5a. Create the root env file

At the repo root:

```bash
cp .env.example .env
```

Fill in the three required groups (compose refuses to start without them):

```bash
# Any strong random string, e.g. output of: openssl rand -hex 32
HASURA_GRAPHQL_ADMIN_SECRET=change-me

# Firebase Admin service account values
FIREBASE_ADMIN_PROJECT_ID=your-firebase-project-id
FIREBASE_ADMIN_CLIENT_EMAIL=firebase-adminsdk-xxxxx@your-project.iam.gserviceaccount.com
FIREBASE_ADMIN_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nYOUR_KEY\n-----END PRIVATE KEY-----\n"
```

Note the private key format: single line, literal `\n` escapes, wrapped in
double quotes. Literal newlines cause PEM parse failures at startup.

Optional variables (`TRUSTLESS_WORK_*`, Sentry, notifications, replica
settings) are listed with explanations in `.env.example`; leave them unset
for a base stack — the affected routes return 503/401 until set, which is
expected.

### 5b. Bring the stack up

```bash
yarn docker:up      # docker-compose up -d
```

Then verify each service:

```bash
curl http://localhost:4000/health        # {"status":"ok","service":"truestub-backend"}
curl http://localhost:4000/health/deep    # dependency-aware health (Postgres + Hasura)
```

- `/health` is liveness only; it never contacts external services.
- `/health/deep` returns `healthy`, `degraded` (HTTP 200) when one dependency
  is down, or `down` (HTTP 503) when both are.

Hasura Console is available at **http://localhost:8080/console** (dev mode
and the console are enabled in the compose file).

### 5c. Apply migrations (§7) and track tables in Hasura

Migrations must be applied to the compose Postgres before backend routes
that rely on the repository-owned tables will work. Hasura must also have
its metadata track the migrated tables — see
[`docs/DATABASE.md`](DATABASE.md) for what the shared schema covers and
what this repo owns.

### 5d. Point the frontend at the local stack

In `apps/frontend/.env.local`:

```bash
BACKEND_URL=http://localhost:4000
NEXT_PUBLIC_BACKEND_URL=http://localhost:4000
# and point Hasura reads at the local instance if desired:
NEXT_PUBLIC_HASURA_GRAPHQL_URL=http://localhost:8080/v1/graphql
```

Restart `yarn dev` after editing `.env.local`.

### 5e. Tear down

```bash
yarn docker:down     # docker-compose down
```

The Postgres data survives in the `db_data` volume. To also destroy local
data, run `docker-compose down -v` explicitly (destructive — drops all
local database state).

---

## 6. Backend without Docker

Run Postgres and Hasura yourself (any instances work), or point at remote
test instances, then:

```bash
cp apps/backend/.env.example apps/backend/.env
```

Fill in the same required variables as §5a — plus, because compose no longer
wires them, these two:

```bash
DATABASE_URL=postgres://postgres:postgrespassword@localhost:5432/safetrust
HASURA_GRAPHQL_URL=http://localhost:8080/v1/graphql
```

Two startup checks are worth knowing in advance:

- **Network agreement (#414):** the backend compares `STELLAR_NETWORK` with
  the frontend's `NEXT_PUBLIC_TRUSTLESS_NETWORK` (surfaced as
  `FRONTEND_TRUSTLESS_NETWORK`). Keep both `testnet` locally.
- **Fail-fast env validation:** `apps/backend/src/config/env.ts` validates
  every variable at boot with Zod; a missing/malformed value stops startup
  with a formatted list of offending variables.

Start the dev server (it watches source files):

```bash
yarn dev:backend
# or: yarn workspace @truestub/backend dev
```

The backend listens on **port 4000** by default (`PORT` overrides).

---

## 7. Applying database migrations

Migrations live in `apps/backend/src/db/migrations/` and are applied in
filename order by `node-pg-migrate`. Only run them when a Postgres database is
configured (§5 or §6).

```bash
# From the repo root
yarn migrate:up            # plain node-pg-migrate run
yarn migrate:up:audited    # same run + one audit record of what this deploy applied
```

Both root scripts delegate to the backend workspace's `migrate:up` /
`migrate:up:audited` scripts. Use the **audited** variant for any shared
environment (staging, preview databases, production) so each schema change
is attributable to a release; plain `migrate:up` is right for local and CI.

Useful verification and authoring commands:

```bash
# Inspect applied/pending migration state
psql "$DATABASE_URL" -f apps/backend/scripts/check-migration-state.sql

# Create a new migration file (numbering rules below)
yarn workspace @truestub/backend migrate:create <name>
```

Authoring rules enforced by hooks and CI:

- Sequence numbers must be unique and ordered — the pre-commit hook rejects
  duplicate numbers, and `node-pg-migrate`'s `--check-order` guards ordering.
  Check the highest existing prefix with
  `ls apps/backend/src/db/migrations/*.sql | sort` before naming a file.
- Every migration needs a clean `-- Down Migration` section; backend CI rolls
  each migration back individually in reverse order on every PR.
- Two `007_…` files coexist intentionally (alphabetical application order);
  don't "fix" that.

Schema ownership boundaries — which tables this repo's migrations own versus
what Hasura provisions — are documented in [`docs/DATABASE.md`](DATABASE.md).

---

## 8. Verifying the stack end-to-end

After §4–§7, confirm each layer in order:

```bash
# 1. Frontend serves
curl -I http://localhost:3000                      # 200

# 2. Backend liveness + dependencies
curl http://localhost:4000/health                  # {"status":"ok",...}
curl http://localhost:4000/health/deep            # "healthy" once Postgres+Hasura up

# 3. Hasura answers GraphQL
curl -X POST http://localhost:8080/v1/graphql \
  -H "X-Hasura-Admin-Secret: $HASURA_GRAPHQL_ADMIN_SECRET" \
  -H "Content-Type: application/json" \
  -d '{"query":"query { __typename }"}'
```

Functional checks in the browser at http://localhost:3000:

1. **Register/Login** works (Firebase Email/Password enabled per §4c).
2. **Hasura-backed pages** render data (listings/events) — confirms the
   GraphQL wiring and a valid `NEXT_PUBLIC_HASURA_GRAPHQL_URL`.
3. **Operator/backend-backed pages** load (e.g. dispute metrics, saved
   searches) — confirms `BACKEND_URL` / `NEXT_PUBLIC_BACKEND_URL` reach the
   §5/§6 backend.
4. **Escrow flow (optional)**: create → fund → release a testnet escrow with
   the Freighter wallet.

If a check fails, jump to the matching entry in
[`docs/TROUBLESHOOTING.md`](TROUBLESHOOTING.md) — it covers Firebase
configuration errors, Hasura 401s, backend env-validation failures, network
mismatch refusals, migration errors, and contracts build issues.

---

## 9. Simulating Trustless Work webhooks locally

The backend receives Trustless Work escrow-status updates at
`POST /webhooks/escrow-status`, HMAC-SHA256-signed. You don't need a real
testnet event to exercise the path — the repo ships a simulator.

Prerequisites: a running backend (§5 or §6) with
`TRUSTLESS_WORK_WEBHOOK_SECRET` set (any string works locally).

From the backend workspace directory:

```bash
# Default run — one "completed" event against http://localhost:4000
yarn simulate:webhook

# Override status / escrow id
yarn simulate:webhook --status funded --contractId CAABC123...

# Exercise the duplicate-delivery dedup guard (sends the same payload twice)
yarn simulate:webhook --status disputed --duplicate
```

Full flag reference (`--status`, `--contractId`, `--engagementId`,
`--amount`, `--currency`, `--recipientEmail`, `--recipientName`, `--role`,
`--url`, `--secret`, `--duplicate`) is in
[`apps/backend/README.md`](../apps/backend/README.md#simulating-webhook-deliveries-locally).
The script exits `0` on HTTP 200 and `1` otherwise, so it doubles as a
post-setup smoke check.

Expected backend behavior to verify:

- Unsigned deliveries are rejected (401) — HMAC is always enforced.
- A replayed delivery is acknowledged `200 { duplicate: true }` without
  re-applying the notification side effect.
- Valid deliveries write the mapped status into `escrow_transactions` —
  check via the Hasura console or the frontend's escrow views.

There is also a refund-path smoke script,
`apps/backend/scripts/refund-smoke-test.ts`, exercised against Trustless
Work testnet in scheduled CI (`.github/workflows/refund-smoke-test.yml`).
Running it locally additionally requires real Trustless Work testnet
credentials and a seeded escrow — see the script's header comment.

---

## 10. Optional: Soroban contracts workspace

`contracts/` is a Rust/Cargo workspace, separate from the Yarn monorepo, and
currently holds only the `hello-world` placeholder — TrueStub's escrow runs
on Trustless Work's hosted contracts (see `contracts/DESIGN.md`). You only
need this section to touch contract code or its CI.

```bash
rustup target add wasm32-unknown-unknown

cd contracts
cargo test                                            # unit tests
cargo build --target wasm32-unknown-unknown --release  # build the .wasm
cargo fmt && cargo clippy -- -D warnings              # CI treats warnings as errors
```

The build artifact lands at
`contracts/target/wasm32-unknown-unknown/release/hello_world.wasm`.

Two repo-specific cautions (details in `contracts/README.md` and
[`docs/TROUBLESHOOTING.md`](TROUBLESHOOTING.md#contracts-workspace)):

- **Never delete `contracts/Cargo.lock`.** It pins `ed25519-dalek` to 2.x to
  route around an upstream `soroban-env-host` dependency conflict. If a
  fresh resolve breaks the build, restore the pin with
  `cargo update -p ed25519-dalek@3.0.0 --precise 2.2.0`.
- **CI runs `cargo fmt --check` and `cargo clippy -- -D warnings`** — passing
  local `cargo test` alone is not enough.

---

## 11. Running checks before pushing

Match the checks to the workspace(s) you touched — these are the same jobs
CI runs per PR (see [`docs/PIPELINE.md`](PIPELINE.md)):

```bash
# Root-level convenience scripts
yarn lint             # frontend + backend lint
yarn typecheck        # frontend + backend typecheck
yarn test             # frontend + backend tests + contracts cargo tests

# Scoped to one workspace
yarn workspace @truestub/frontend lint
yarn workspace @truestub/frontend typecheck
yarn workspace @truestub/frontend test
yarn workspace @truestub/backend test
```

Additional pre-push expectations:

- **Commit messages** follow `type(scope): description` (commitlint +
  Husky enforce lowercase type, ≤72-char header; see
  [`docs/GIT_GUIDELINE.md`](GIT_GUIDELINE.md)).
- **Secrets:** gitleaks runs locally on commit (warning if not installed)
  and as a hard gate in CI. Never stage a real credential; rotate anything
  that slips through.
- **New env variables:** if you add one to backend code, also add it to
  `src/config/env.ts`'s Zod schema, `apps/backend/.env.example`,
  docker-compose, and the backend README table — the
  `env-schema-check` workflow fails otherwise.
- **Wiring TODOs:** any `// TODO: Replace with actual API call` marker needs
  an issue reference on the same or next line, and a row in
  [`docs/GRAPHQL_WIRING_STATUS.md`](GRAPHQL_WIRING_STATUS.md).
- **In-memory state:** backend services holding business-critical state in
  `new Map(...)` need a persistent store or a PR justification — reviewers
  check this on every service-touching PR.

---

## 12. Common pitfalls

Each of these has a fuller entry in
[`docs/TROUBLESHOOTING.md`](TROUBLESHOOTING.md); the short versions:

| Symptom | Cause / fix |
|---|---|
| `yarn install` fails or wrong Yarn version | Corepack not enabled → `corepack enable`; never use npm |
| Frontend blank/broken despite booting | Missing `NEXT_PUBLIC_FIREBASE_*` or Hasura URL in `.env.local` |
| `auth/configuration-not-found` | Enable Email/Password sign-in in Firebase Console |
| `auth/invalid-api-key` | `NEXT_PUBLIC_FIREBASE_API_KEY` copied wrong (`AIzaSy…`) |
| Hasura GraphQL returns 401 | Token not forwarded / expired session / URL missing `/v1/graphql`; never set an admin secret client-side |
| Backend exits on boot with a Zod error list | Required env vars missing/malformed in `apps/backend/.env` — see §6 |
| `FIREBASE_ADMIN_PRIVATE_KEY` PEM parse failure | Key must be one line, `\n`-escaped, double-quoted |
| Backend refuses to boot: network mismatch | Set `STELLAR_NETWORK=testnet` and `FRONTEND_TRUSTLESS_NETWORK=testnet` |
| Escrow/refund route returns 503 `REFUND_MAINNET_SUBMISSION_BLOCKED` | Expected guard behavior in development — stay on testnet |
| Webhook route rejects everything with 401 | `TRUSTLESS_WORK_WEBHOOK_SECRET` unset — set it, then use `yarn simulate:webhook` |
| `migrate:up` auth/order failures | Postgres down or credentials differ; check state with `scripts/check-migration-state.sql`; renumber duplicate migrations |
| Contracts build breaks after lockfile changes | Restore the `ed25519-dalek` 2.x pin (§10) |
| Backend "loses" disputes/changelog after restart | Known in-memory-state limitation (#541, #608, #610) — run one replica, don't treat restarts as free |

---

## Related docs

| Doc | Covers |
|---|---|
| [`CONTRIBUTING.md`](../CONTRIBUTING.md) | Contribution workflow, labels, PR expectations |
| [`apps/frontend/README.md`](../apps/frontend/README.md) | Frontend env vars in depth, testing, architecture |
| [`apps/backend/README.md`](../apps/backend/README.md) | Backend env table, webhook simulator flags, changelog/status-map contracts |
| [`contracts/README.md`](../contracts/README.md) | Contracts workspace build, lockfile pin |
| [`docs/DATABASE.md`](DATABASE.md) | Schema ownership, migrations, audits |
| [`docs/ARCHITECTURE.md`](ARCHITECTURE.md) | Service map: who calls Firebase/Hasura/Trustless Work/Stellar |
| [`docs/PIPELINE.md`](PIPELINE.md) | CI/CD checks behind the local commands |
| [`docs/TROUBLESHOOTING.md`](TROUBLESHOOTING.md) | Expanded fixes for every pitfall in §12 |
| [`docs/DEPLOYMENT.md`](DEPLOYMENT.md) | Where each workspace runs in real environments |
