# Architecture Overview

This document describes how the three workspaces in the TrueStub monorepo
interact with each other and with every external service. Read it before
making changes that cross workspace boundaries or introduce a new service
dependency.

The authoritative service-interaction diagram lives in
[`ARCHITECTURE.md`](ARCHITECTURE.md). This document expands on the _why_
behind each connection and the rules that govern them.

---

## Table of Contents

- [Monorepo layout](#monorepo-layout)
- [System diagram](#system-diagram)
- [Workspaces](#workspaces)
  - [apps/frontend](#appsfrontend)
  - [apps/backend](#appsbackend)
  - [contracts/](#contracts)
- [External services](#external-services)
- [Data flow: user actions](#data-flow-user-actions)
  - [Sign in](#sign-in)
  - [Browse and create listings](#browse-and-create-listings)
  - [Create and fund an escrow](#create-and-fund-an-escrow)
  - [Release or dispute an escrow](#release-or-dispute-an-escrow)
  - [Escrow status webhook](#escrow-status-webhook)
- [Authentication model](#authentication-model)
- [Hasura access layers](#hasura-access-layers)
- [Database ownership](#database-ownership)
- [In-memory state (current limitation)](#in-memory-state-current-limitation)
- [Local development topology](#local-development-topology)
- [What is not wired yet](#what-is-not-wired-yet)

---

## Monorepo layout

```
stellar-TrueStub/
├── apps/
│   ├── frontend/   (@truestub/frontend)  — Next.js 15 app, fully active
│   └── backend/    (@truestub/backend)   — Express 5 API, fully active
├── contracts/                             — Soroban/Rust workspace, placeholder
├── docs/                                  — repo-wide documentation
└── docker-compose.yml                     — Postgres 15 + Hasura + backend
```

`apps/frontend` and `apps/backend` are **Yarn workspaces** declared in the
root `package.json`. `contracts/` is a separate **Cargo workspace** and is
not part of the Yarn dependency graph.

---

## System diagram

```
┌──────────────────────────────────────────────────────────────────────────┐
│                        apps/frontend (Next.js 15)                        │
│                                                                          │
│   Browser UI ──────────────────────────────────────── Next.js server    │
│        │                                                     │           │
│        │ sign-in / session                                   │ proxy     │
│        ▼                                                     │           │
│   Firebase Auth ◄────────────────────────────────────────── │           │
│        │                                                     ▼           │
│        │ user JWT                              BACKEND_URL (server-only) │
│        ▼                                                     │           │
│   Hasura GraphQL ◄──────────────────────────────────────────┘           │
│        │            (admin secret, server-side only)                     │
│        │                                                                 │
│        │ create / fund / release escrow                                  │
│        ▼                                                                 │
│   Trustless Work API ◄────── NEXT_PUBLIC_BACKEND_URL (browser-safe) ────┤
│        │                              │                                  │
└────────┼──────────────────────────────┼──────────────────────────────────┘
         │                              │
         │ escrow-status webhooks       │ refunds, disputes,
         ▼                              │ transfers, analytics,
┌─────────────────────────┐             │ watchlist, users
│  apps/backend (Express) │ ◄───────────┘
│                         │
│  POST /webhooks/        │ ──── verify ID tokens ──► Firebase Auth
│       escrow-status     │
│  REST /api/*            │ ──── admin writes ───────► Hasura GraphQL
│                         │                                   │
│  node-pg-migrate        │ ──── SQL migrations ─────► Postgres 15
└─────────────────────────┘                                   ▲
                                                              │
                                              Hasura manages remaining tables
```

```
contracts/ (Rust/Soroban)
 └── hello-world placeholder — NOT deployed, NOT called by any service
```

---

## Workspaces

### apps/frontend

**Stack:** TypeScript · Next.js 15 · React 19 · Tailwind CSS · Radix UI ·
Apollo Client 4 · Zustand · TanStack React Query · Firebase Client SDK ·
`@trustless-work/escrow` SDK · stellar-sdk · Freighter · Cypress · Jest

**What it does:**

The frontend handles everything a buyer or seller sees and does. It signs
users in through Firebase, reads and writes ticket and listing data through
Hasura GraphQL, and initiates escrow operations (create, fund, release)
directly against the Trustless Work API.

**Two outbound paths to the backend:**

| Path | Variable | Used from |
|---|---|---|
| Server-side proxy | `BACKEND_URL` | Next.js route handlers (`/api/**`, `/webhooks/**`) — never sent to the browser |
| Browser direct | `NEXT_PUBLIC_BACKEND_URL` | Client components for safe, user-scoped endpoints (watchlist, saved searches) |

Both variables typically resolve to the same host in production. They differ
when the Next.js server can reach the backend over a private network but
browsers cannot.

**What it does NOT do:**

- It does not hold any Hasura admin secret (that is a backend concern only).
- It does not sign Trustless Work dispute resolutions (the backend holds the
  dispute-resolver key).
- It does not call `contracts/` — TrueStub's escrow runs on Trustless Work's
  hosted contracts, not on custom-deployed Soroban code.

---

### apps/backend

**Stack:** TypeScript · Express 5 · `tsx` (dev) · `tsc` (prod) · `pg` ·
`node-pg-migrate` · Firebase Admin SDK · pino · helmet · express-rate-limit ·
Zod · `@stellar/stellar-sdk` · Sentry

**What it does:**

The backend handles every operation that requires a server-held secret or
server-side enforcement. Its route groups are:

| Route group | Responsibility |
|---|---|
| `POST /api/refunds/claim` | Signs dispute resolution with the platform's dispute-resolver key; calls Trustless Work to execute the refund |
| `POST /api/transfers/initiate` | Initiates ticket ownership transfers |
| `POST /api/disputes` | Opens and manages disputes |
| `GET/POST /api/changelog` | Append-only audit log of financial events (write-once; actor comes from the verified Firebase token, never the request body) |
| `GET /api/analytics` | Operator analytics and escrow metrics via privileged Hasura reads |
| `GET/POST /api/listings` | Ticket listing management |
| `GET/POST /api/saved-searches` | Watchlist and listing alerts |
| `GET/POST /api/users` | User profile sync |
| `POST /webhooks/escrow-status` | Receives HMAC-SHA256-signed Trustless Work webhook deliveries; updates Hasura and dispatches notifications |
| `GET /health` | Liveness probe (no external calls) |
| `GET /health/deep` | Dependency-aware health check (Postgres + Hasura) |

**Token verification:** Every protected route verifies the Firebase ID token
in the `Authorization: Bearer <token>` header using Firebase Admin SDK.
`actorId` values written to the changelog are always taken from the verified
token — never from the request body.

**Hasura access:** The backend uses the Hasura admin secret for privileged
writes (escrow status updates, notification dispatch, refund retry counters).
Two layers handle this:

- `src/lib/hasura.ts` — raw HTTP transport (admin-secret header, request-ID
  forwarding, error mapping). Only services and their tests should import
  this directly.
- `src/services/hasura.service.ts` (`HasuraService`) — domain operations.
  New backend code that needs Hasura should add or reuse a `HasuraService`
  method here, not call `hasuraRequest` directly.

**Webhook security:** `POST /webhooks/escrow-status` verifies every delivery
with HMAC-SHA256 (`TRUSTLESS_WORK_WEBHOOK_SECRET`). An optional IP allowlist
(`TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS`) adds a second layer of defense.
Deliveries with an unknown `status` value are rejected with `400` and trigger
a dedicated alert — this almost always means `STATUS_MAP` in
`src/routes/webhooks.ts` needs updating.

---

### contracts/

**Stack:** Rust · Soroban SDK · `wasm32-unknown-unknown` build target

**Status: placeholder.** The workspace contains a `hello-world` example
contract. It is not deployed to any network and nothing in `apps/frontend`
or `apps/backend` calls it.

TrueStub's escrow logic runs entirely on **Trustless Work's hosted Soroban
contracts**. The `contracts/` workspace exists for whenever the project needs
custom on-chain logic. Until then, treat it as a build artefact and
contribution surface for Rust/Soroban work.

CI builds the WASM and runs a sandbox smoke deploy on every PR that touches
`contracts/**` — see [`TESTING.md`](TESTING.md#contracts-testing).

---

## External services

| Service | Role | Called by |
|---|---|---|
| **Firebase Auth** | User sign-in (Email/Password + optional TOTP MFA + optional App Check); backend verifies ID tokens with Firebase Admin | frontend (client SDK), backend (admin SDK) |
| **Hasura GraphQL** | GraphQL API over Postgres for ticket, listing, escrow, and user data | frontend (user JWT), backend (admin secret) |
| **Postgres 15** | Persistent storage; Hasura sits in front of it for most access; backend applies SQL migrations directly | backend (migrations), Hasura (all other access) |
| **Trustless Work API** | Hosted Soroban escrow contracts: create, fund, release (frontend); dispute resolution / refunds and escrow-status webhooks (backend) | frontend, backend |
| **Stellar network** | Blockchain that Trustless Work settles on; frontend uses stellar-sdk and Freighter for wallet interactions | via Trustless Work only |
| **Sentry** | Error tracking (`@sentry/nextjs` in frontend, `@sentry/node` in backend) | frontend, backend |
| **SendGrid** | Transactional email for notifications (`EMAIL_PROVIDER`, `SENDGRID_API_KEY`) — optional | backend |

---

## Data flow: user actions

### Sign in

1. The browser calls Firebase Client SDK (`signInWithEmailAndPassword`).
2. Firebase returns a session. The frontend stores an ID token in memory (or
   a cookie for SSR).
3. For subsequent Hasura calls, the Apollo Client attaches the token as
   `Authorization: Bearer <token>` (see `src/config/apollo.ts`).
4. For subsequent backend calls from the browser, the same token is sent in
   the `Authorization` header; the backend verifies it with Firebase Admin.

---

### Browse and create listings

1. The frontend's Apollo Client sends a GraphQL query to Hasura.
2. Hasura enforces row-level permissions based on the user's Firebase JWT —
   users can only read their own private data, while public listing data is
   open to all authenticated users.
3. For writes (creating a listing), the frontend sends a GraphQL mutation
   directly to Hasura. The backend is not involved.

---

### Create and fund an escrow

1. The buyer connects a Stellar wallet (Freighter, Albedo, or LOBSTR via
   `@creit.tech/stellar-wallets-kit`).
2. The frontend calls the Trustless Work API directly using
   `@trustless-work/escrow` to create the escrow on-chain.
3. The buyer signs the funding transaction with their wallet; Trustless Work
   submits it to the Stellar network.
4. Trustless Work fires an `escrow-status` webhook to the backend when the
   escrow is funded.

---

### Release or dispute an escrow

**Release (happy path):**
The frontend calls Trustless Work's release endpoint directly. Trustless Work
fires a `released` webhook to the backend, which updates Hasura and
dispatches a notification.

**Dispute:**
1. A user raises a dispute via the frontend, which calls
   `POST /api/disputes` on the backend.
2. The backend records the dispute and may contact Trustless Work to flag the
   escrow.
3. When a maintainer or automated rule resolves the dispute, the backend calls
   `POST /api/refunds/claim`. It signs the resolution with the
   platform's dispute-resolver Stellar key (`TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET`)
   and calls Trustless Work to execute the refund.
4. Trustless Work fires a `resolved` or `refunded` webhook back to the
   backend to confirm.

---

### Escrow status webhook

```
Trustless Work  ──POST /webhooks/escrow-status──►  apps/backend
                   (HMAC-SHA256 signed)
                                                        │
                                              1. Verify HMAC signature
                                              2. Deduplicate (persistent store)
                                              3. Map status via STATUS_MAP
                                              4. Write to Hasura (admin secret)
                                              5. Dispatch notification
```

The backend maps every Trustless Work status to an internal status via
`STATUS_MAP` in `src/routes/webhooks.ts`. An unknown status triggers a `400`
response and a dedicated alert. See the
[backend README status map](../apps/backend/README.md#canonical-status-list)
for the full mapping table.

---

## Authentication model

```
User
 │
 ├─► Firebase Auth (client SDK) ──► ID token (JWT)
 │                                        │
 │             ┌──────────────────────────┤
 │             ▼                          ▼
 │      Hasura GraphQL             apps/backend
 │      (row-level permissions     (Firebase Admin
 │       enforced per JWT)          verifies token)
 │
 └─► NEXT_PUBLIC_* vars are always public.
     HASURA_GRAPHQL_ADMIN_SECRET must NEVER appear in a NEXT_PUBLIC_ variable.
```

**Security boundaries:**

- The Hasura admin secret grants unrestricted read/write access to the entire
  database. It belongs only in backend server-side environment variables and
  must never appear in `NEXT_PUBLIC_*` variables or in `apps/frontend/.env.local`.
- The Firebase Admin private key must never appear in frontend code.
- The Trustless Work dispute-resolver secret must never leave the backend.
- If you ever see `NEXT_PUBLIC_HASURA_ADMIN_SECRET` or similar in a frontend
  `.env` file, treat it as a security incident — remove it and rotate the
  secret immediately.

---

## Hasura access layers

The backend has two layers for talking to Hasura. Use the right one:

| Layer | File | When to use |
|---|---|---|
| `HasuraService` | `src/services/hasura.service.ts` | All new backend code that needs Hasura. Contains named domain methods (e.g. `updateEscrowStatus`, `createNotification`). |
| `hasuraRequest` | `src/lib/hasura.ts` | Transport only. Do not add new domain queries here. Some older routes (`analytics.ts`, `users.ts`, `sync-user.ts`) still call it directly — move those into `HasuraService` when touching them. |

---

## Database ownership

Postgres tables fall into two ownership categories:

| Category | Who creates/manages them | Examples |
|---|---|---|
| **Migration-owned** | SQL files in `apps/backend/src/db/migrations/`, applied with `migrate:up` | `reviews`, `events`, `ticket_listings`, `notifications`, `row_change_audit`, `refund_idempotency` |
| **Hasura-managed** | Provisioned outside this repo; Hasura tracks metadata | `users`, `refunds`, `escrow_transactions`, `escrow_transaction_users` |

The `row_change_audit` table (migration `012`) is an append-only Postgres
audit log. Database triggers fire on `UPDATE`, `DELETE`, and `TRUNCATE` for
the money-critical tables (`disputes`, `ownership_transfers`, `transfers`,
`refunds`) and write to `row_change_audit`. DML on `row_change_audit` itself
raises `ROW_CHANGE_AUDIT_IMMUTABLE`.

For the full schema reference see [`DATABASE.md`](DATABASE.md).

---

## In-memory state (current limitation)

Several backend services currently hold state in memory rather than
persisting it to Postgres:

| State | Tracking issue |
|---|---|
| Audit changelog entries (`ChangelogService` uses a `Map`) | #432 |
| Refund coordination records | #608 |
| Some refund claim `pending` records | #610 |

**Consequences:**
- State is lost on every backend restart.
- Running more than one backend replica is blocked at startup. The env var
  `ALLOW_UNSAFE_MULTI_INSTANCE=true` bypasses the startup check but does not
  fix the data loss. Do not use it.
- Do not scale the backend service (e.g. `docker compose up --scale backend=2`).

Disputes, ownership transfers, and webhook delivery deduplication use
persistent stores (issues #515, #517, #518 — resolved). The remaining
in-memory work is tracked in #608 and #610.

---

## Local development topology

The simplest local setup runs the frontend standalone — it connects to a
shared remote Hasura endpoint and Firebase project without needing a local
backend or database:

```bash
cp apps/frontend/.env.example apps/frontend/.env.local
# fill in NEXT_PUBLIC_FIREBASE_* and NEXT_PUBLIC_HASURA_GRAPHQL_URL
yarn dev   # starts frontend at http://localhost:3000
```

To run the full stack locally, use Docker Compose:

```bash
cp .env.example .env
# fill in HASURA_GRAPHQL_ADMIN_SECRET and FIREBASE_ADMIN_* values
yarn docker:up          # starts Postgres 15 (port 5432) + Hasura (port 8080) + backend (port 4000)
yarn migrate:up         # applies SQL migrations against the local Postgres
```

Then point the frontend at the local services:

```bash
# In apps/frontend/.env.local
NEXT_PUBLIC_HASURA_GRAPHQL_URL=http://localhost:8080/v1/graphql
NEXT_PUBLIC_BACKEND_URL=http://localhost:4000
BACKEND_URL=http://localhost:4000
```

**Default ports:**

| Service | Port |
|---|---|
| apps/frontend | 3000 |
| apps/backend | 4000 |
| Hasura console | 8080 |
| Postgres | 5432 |

---

## What is not wired yet

| Item | Status |
|---|---|
| `contracts/` on-chain logic | Placeholder. No production Soroban contracts are deployed by this repo. Escrow runs on Trustless Work's hosted contracts. |
| Backend in-memory state persistence | Partial — disputes and webhook dedup are persisted; changelog and refund coordination are still in memory (#608, #610). |
| `apps/backend` multi-replica support | Blocked by in-memory state (#541). |
| Mainnet escrow submission | Blocked by a safety guard in the backend until `NODE_ENV=production` and `CI` is unset (#415). |
