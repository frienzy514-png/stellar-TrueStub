# Troubleshooting Guide

Common errors contributors and developers hit when setting up and running
TrueStub locally, and how to fix them. For the full setup walkthrough see
[`CONTRIBUTING.md`](../CONTRIBUTING.md) and the workspace READMEs
([`apps/frontend/README.md`](../apps/frontend/README.md),
[`apps/backend/README.md`](../apps/backend/README.md)).

---

## Table of Contents

- [General setup](#general-setup)
- [Frontend errors](#frontend-errors)
- [Backend errors](#backend-errors)
- [Database and migrations](#database-and-migrations)
- [Contracts workspace](#contracts-workspace)
- [Husky and commit hooks](#husky-and-commit-hooks)
- [CI failures](#ci-failures)

---

## General setup

### `yarn install` fails or picks up the wrong Yarn version

**Symptom:** `yarn install` errors out, or `yarn --version` reports something
other than `4.9.4`.

**Cause:** Corepack is not enabled, so the system uses a globally installed
Yarn instead of the version pinned in the root `package.json`.

**Fix:**

```bash
corepack enable
yarn --version   # should print 4.9.4
yarn install
```

Do not use `npm install` — this is a Yarn workspace and npm will not install
workspace dependencies correctly.

---

### Wrong Node.js version

**Symptom:** Cryptic build or install errors, or a warning that the engine
requirement isn't met.

**Cause:** The repo requires Node.js 20 (`lts/iron`). Older versions are not
supported.

**Fix:**

```bash
nvm use          # reads .nvmrc and switches to lts/iron (Node 20)
node --version   # should print v20.x.x
```

If you don't use nvm, install Node 20 from [nodejs.org](https://nodejs.org).

---

### `yarn dev` starts but shows a blank or broken page

**Cause:** Environment variables in `apps/frontend/.env.local` are missing
or incorrect. The frontend requires Firebase and Hasura credentials to render
most pages.

**Fix:** Confirm `.env.local` exists and contains all required values:

```bash
# From the repo root
cp apps/frontend/.env.example apps/frontend/.env.local
```

Then fill in every block per the
[Environment Variables section](../apps/frontend/README.md#environment-variables)
of the frontend README. The minimum required for the UI to function:
- All six `NEXT_PUBLIC_FIREBASE_*` values
- `NEXT_PUBLIC_HASURA_GRAPHQL_URL`

---

## Frontend errors

### `FirebaseError: auth/configuration-not-found`

**Cause:** The Firebase project does not have Email/Password sign-in enabled.

**Fix:** In Firebase Console → Authentication → Sign-in method, enable
**Email/Password**. If your app also uses TOTP two-factor authentication, also
enable **Multi-factor authentication → TOTP** in the same section.

---

### `FirebaseError: auth/invalid-api-key`

**Cause:** `NEXT_PUBLIC_FIREBASE_API_KEY` is empty or copied incorrectly.

**Fix:** Copy the value directly from Firebase Console → Project Settings →
Your apps → Web app → SDK setup and configuration → `apiKey`. It starts with
`AIzaSy`.

---

### Apollo Client / GraphQL requests return `401 Unauthorized` from Hasura

**Cause:** The Firebase ID token is not being forwarded to Hasura, or the
Hasura endpoint URL is wrong.

**Fix:**

1. Confirm `NEXT_PUBLIC_HASURA_GRAPHQL_URL` ends with `/v1/graphql`.
2. Confirm the user is signed in — Apollo attaches the Firebase JWT from the
   current session. If the session expired, signing in again generates a fresh
   token.
3. Never set `NEXT_PUBLIC_HASURA_ADMIN_SECRET` or similar in the frontend's
   `.env.local`. That is a security incident (see
   [frontend README security note](../apps/frontend/README.md#%EF%B8%8F-3-hasura-graphql)).

---

### `codegen` fails with `ECONNREFUSED` or introspection error

**Cause:** `NEXT_PUBLIC_HASURA_GRAPHQL_URL` is not reachable from your
machine when you run `yarn codegen`.

**Fix:** The build script is intentionally tolerant of codegen failures —
it falls back to any already-generated types when codegen cannot reach the
endpoint. To run codegen deliberately, ensure your Hasura URL is reachable
(either the shared endpoint or a local `yarn docker:up` instance) before
running:

```bash
yarn workspace @truestub/frontend codegen
```

---

### Jest tests fail with `SyntaxError: Cannot use import statement`

**Cause:** A dependency is published as ESM and Jest's transform config does
not handle it.

**Fix:** Add the offending package to `transformIgnorePatterns` in
`apps/frontend/jest.config.js` following the pattern already there for other
ESM packages. If the package is new, check whether a CJS build is available
(`"main"` vs `"module"` in its `package.json`).

---

### Bundle size check fails in CI

**Symptom:** `frontend-ci.yml` reports the bundle exceeds the 5 MB budget.

**Cause:** A new dependency or a large asset was added that pushed the
`.next` output over 5050 KB (5000 KB budget + 50 KB tolerance).

**Fix:** Audit what grew with `next build --analyze` (or add
`ANALYZE=true` if the bundle analyser plugin is configured), then lazy-load
or tree-shake the offending import.

---

### Wiring TODO CI check blocks the PR

**Symptom:** `frontend-ci.yml` fails with "Wiring TODO without a linked issue
reference."

**Cause:** You added a `// TODO: Replace with actual API call` comment
without a GitHub issue number on the same line or the line immediately after.

**Fix:** Add an issue reference, for example:

```ts
// TODO: Replace with actual API call — #456
```

---

## Backend errors

### Backend fails to start: `ZodError` or `Missing required env var`

**Cause:** `src/config/env.ts` validates all required environment variables
at import time using Zod. Any missing or malformed variable aborts startup.

**Fix:** Copy the backend env example and fill in the required fields:

```bash
cp apps/backend/.env.example apps/backend/.env
```

The minimum required variables for `yarn dev` to start:

| Variable | Where to get it |
|---|---|
| `DATABASE_URL` | Your local Postgres, e.g. `postgres://postgres:postgrespassword@localhost:5432/safetrust` |
| `HASURA_GRAPHQL_URL` | Your Hasura endpoint, e.g. `http://localhost:8080/v1/graphql` |
| `HASURA_GRAPHQL_ADMIN_SECRET` | The secret you set for your Hasura instance |
| `FIREBASE_ADMIN_PROJECT_ID` | Firebase Console → Project Settings |
| `FIREBASE_ADMIN_CLIENT_EMAIL` | Firebase Admin SDK service account |
| `FIREBASE_ADMIN_PRIVATE_KEY` | Firebase Admin SDK private key (see below) |

---

### `FIREBASE_ADMIN_PRIVATE_KEY` causes a parse error or `PEM_read_bio` failure

**Cause:** The private key in the env file has literal newlines instead of the
required `\n` escape sequences, or is missing the surrounding double quotes.

**Fix:** The private key must be on a single line, with every newline replaced
by `\n`, and wrapped in double quotes:

```bash
FIREBASE_ADMIN_PRIVATE_KEY="-----BEGIN PRIVATE KEY-----\nMIIE...\n-----END PRIVATE KEY-----\n"
```

---

### `STELLAR_NETWORK` / `FRONTEND_TRUSTLESS_NETWORK` mismatch: backend refuses to boot

**Cause:** The backend compares `STELLAR_NETWORK` against
`FRONTEND_TRUSTLESS_NETWORK` at startup (#414). If they differ, it exits
immediately to prevent a testnet backend from wiring up to a mainnet frontend
(or vice versa).

**Fix:** Set both variables to the same value in `apps/backend/.env`:

```bash
STELLAR_NETWORK=testnet
FRONTEND_TRUSTLESS_NETWORK=testnet
```

Always use `testnet` for local development.

---

### Auth-protected routes return `401` for every request

**Cause:** `FIREBASE_ADMIN_PRIVATE_KEY` is a placeholder (e.g. the
`ci-smoke-placeholder` value used in CI) rather than a real service account
key, so Firebase Admin cannot verify any ID token.

**Fix:** Use a real Firebase Admin service account key. Download it from
Firebase Console → Project Settings → Service accounts → Generate new
private key, then set the three `FIREBASE_ADMIN_*` variables from that file.

---

### Refund or escrow route returns `503 REFUND_MAINNET_SUBMISSION_BLOCKED`

**Cause:** A safety guard blocks mainnet escrow submission unless `NODE_ENV`
is `production` and `CI` is unset (#415). This is intentional — it prevents
accidental mainnet transactions during local development.

**Fix:** This is expected behaviour in development. Use `testnet` for all
local escrow operations.

---

### Webhook endpoint rejects all deliveries with `401`

**Cause:** `TRUSTLESS_WORK_WEBHOOK_SECRET` is not set, so the HMAC signature
check fails for every delivery.

**Fix:** Set `TRUSTLESS_WORK_WEBHOOK_SECRET` in `apps/backend/.env` to any
string for local testing. Then use the webhook simulator to generate a
correctly signed request:

```bash
yarn simulate:webhook
```

See the [backend README](../apps/backend/README.md#simulating-webhook-deliveries-locally)
for all available simulator flags.

---

### Backend loses state after restart (disputes, changelog, refund records)

**Cause:** Some backend services (the audit changelog, refund coordination
state) are held in memory and are not persisted to Postgres. This is a known
limitation tracked in issues #608, #610, and #541.

**Fix:** This is expected for now. Do not run more than one backend replica.
The flag `ALLOW_UNSAFE_MULTI_INSTANCE=true` does not fix the data loss — it
only bypasses the startup check. Issues #608 and #610 track the persistence
work.

---

## Database and migrations

### `migrate:up` fails with `password authentication failed`

**Cause:** `DATABASE_URL` points at a Postgres instance with different
credentials than configured, or Postgres isn't running.

**Fix:** Start Postgres via Docker Compose (`yarn docker:up`) or confirm your
local Postgres is running, then verify the connection string:

```bash
psql "$DATABASE_URL" -c "SELECT 1"
```

---

### `migrate:up` fails with `relation "pgmigrations" already exists` or `check-order` error

**Cause:** The local database already has migrations applied from a previous
run, and the new migration's sequence number is out of order or duplicates an
existing one.

**Fix:** Check the current migration state:

```bash
psql "$DATABASE_URL" -f apps/backend/scripts/check-migration-state.sql
```

If a duplicate sequence number was introduced, the pre-commit hook should
have caught it. Renumber the conflicting migration file (use the next
available sequence number) and try again.

---

### Two migration files share the `007` prefix

**Known situation:** The repo intentionally has both
`007_add_idempotency_unique_constraints.sql` and
`007_create_notification_dead_letters.sql`. `node-pg-migrate` applies them
alphabetically, so `007_add_idempotency…` runs first. Both must be applied
for a consistent schema. This is not an error.

---

### Pre-commit hook blocks a new migration with "Duplicate migration sequence number"

**Cause:** Your new migration file starts with a sequence number that already
exists in `apps/backend/src/db/migrations/`.

**Fix:** List the directory to find the highest existing number, then use
the next one:

```bash
ls apps/backend/src/db/migrations/*.sql | sort
```

Rename your file to use the next available prefix (e.g. `014_...`) and
re-stage it.

---

## Contracts workspace

### `cargo build` fails with `ed25519-dalek` version error

**Cause:** `contracts/Cargo.lock` pins `ed25519-dalek` to 2.x because
`soroban-env-host` is incompatible with 3.x. If `Cargo.lock` was deleted or
regenerated without the pin, `cargo update` may pull in 3.x.

**Fix:** Restore the pin:

```bash
cd contracts
cargo update -p ed25519-dalek@3.0.0 --precise 2.2.0
```

Do not delete `contracts/Cargo.lock` — it is committed intentionally.

---

### `cargo test` passes locally but fails in CI on `contracts-ci.yml`

**Cause:** CI also runs `cargo fmt --check` and `cargo clippy -- -D warnings`.
Warnings are treated as errors in the contracts workflow.

**Fix:** Run these locally before pushing:

```bash
cd contracts
cargo fmt
cargo clippy -- -D warnings
cargo test
```

---

## Husky and commit hooks

### `gitleaks not found` warning on commit

**Cause:** gitleaks is not installed locally. The pre-commit hook prints a
warning and allows the commit through — it is non-blocking locally.

**Note:** CI runs gitleaks as a hard gate on every PR. Any secret in a
staged file that gets past your local machine will block the PR. Install
gitleaks to catch secrets before they reach CI:
[https://github.com/gitleaks/gitleaks#installing](https://github.com/gitleaks/gitleaks#installing)

---

### Commit rejected with `subject-case` or `type-enum` commitlint error

**Cause:** The commit message does not follow the `type: description`
convention enforced by `commitlint.config.js`.

**Rules:**
- The type must be lowercase and one of: `feat`, `fix`, `docs`, `style`,
  `refactor`, `perf`, `test`, `build`, `ci`, `change`, `chore`, `remove`
- The description must be lowercase
- The whole header must be under 72 characters

**Fix:** Amend the commit message:

```bash
git commit --amend -m "docs: add troubleshooting guide"
```

See [`GIT_GUIDELINE.md`](GIT_GUIDELINE.md) for the full format.

---

### Commit rejected with `🚨 gitleaks found potential secrets`

**Cause:** A staged file contains something that matches gitleaks' secret
detection rules.

**Fix:**
1. Remove the secret from the staged file.
2. If it is a false positive, add an allowlist entry in `.gitleaks.toml`.
3. If the secret was already committed to history, rotate it immediately —
   removing it from a future commit does not invalidate it.

---

## CI failures

### `env-schema-check.yml` fails: "Variable used but not in envSchema"

**Cause:** Backend source code reads `env.SOME_VAR` but `SOME_VAR` is not
declared in `src/config/env.ts`'s Zod schema.

**Fix:** Add the variable to the Zod schema in `src/config/env.ts`, add it
to `apps/backend/.env.example`, and document it in the backend README's
environment variable table.

---

### `in-memory-store-check.yml` leaves a comment on the PR

**Cause:** The workflow detected `new Map(...)` or `new Set(...)` in a backend
service file. This is an advisory, not a hard block.

**Action required:** Add a note to the PR explaining why in-memory storage is
acceptable (e.g. it is a cache, not durable state), or replace it with a
persistent store if the data must survive a restart.

---

### `migration-collision-check.yml` comment: two open PRs add the same migration number

**Cause:** Two branches both introduced a migration with the same leading
sequence number, and both PRs are open simultaneously.

**Fix:** One branch must renumber its migration. Coordinate with the other
contributor to decide which PR merges first, then renumber the other's file
to use the next available number.

---

### Backend CI fails on the rollback step

**Cause:** A migration's `-- Down Migration` section is broken — it errors
out or leaves tables behind.

**Fix:** Open the failing migration file, fix the `-- Down Migration` SQL so
it cleanly reverses the up migration, and push again. CI rolls every
migration back individually in reverse order on every backend PR.
