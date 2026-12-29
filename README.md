# TrueStub

Escrow-protected resale for event tickets, built on the Stellar network.

TrueStub lets people buy and sell tickets peer to peer without trusting each other. When a buyer pays, the funds are held in a Stellar escrow contract instead of going straight to the seller. The seller is paid only after the buyer confirms the ticket arrived, and either party can open a dispute for a resolver to decide.

## How a sale works

1. **List.** The seller lists a ticket with its event, section, row, seat and price.
2. **Pay into escrow.** The buyer pays, and the funds are locked in an escrow contract through [Trustless Work](https://docs.trustlesswork.com).
3. **Transfer.** The seller transfers the ticket to the buyer.
4. **Release.** The buyer confirms receipt and the escrow releases payment to the seller.

If the ticket never arrives or doesn't match the listing, the buyer opens a dispute before confirming. The funds stay locked until a resolver rules, and refunds are paid in the asset the buyer used. The full state machine is described in [`docs/ESCROW_LIFECYCLE.md`](docs/ESCROW_LIFECYCLE.md).

## Features

- **On-chain escrow.** Payments are held by Stellar escrow contracts, each identified by a contract ID that can be verified on-chain.
- **Non-custodial wallets.** Users sign with Freighter, Albedo or LOBSTR; the platform never handles private keys.
- **Multi-asset payments.** Escrows can be funded in USDC or XLM.
- **Dispute resolution.** Disputed escrows are resolved by a designated resolver, with refunds returned in the original asset.
- **Verified webhooks.** Escrow status updates from Trustless Work are authenticated with HMAC signatures, with support for zero-downtime secret rotation.
- **Watchlists and saved searches.** Buyers can watch listings and get notified about price changes and new matches.

## Architecture

| Component | Location | Stack | Role |
| --- | --- | --- | --- |
| Web app | [`apps/frontend`](apps/frontend) | Next.js 15, React 19, Tailwind CSS, Apollo Client | Marketplace UI, wallet connection, escrow flows |
| API | [`apps/backend`](apps/backend) | Node.js, Express, TypeScript, PostgreSQL | Listings, disputes, refunds, transfers, webhooks, analytics |
| Contracts | [`contracts`](contracts) | Rust, Soroban | Custom escrow contract (in development) |
| Data | Hasura + PostgreSQL | GraphQL | Application data and migrations |
| Auth | Firebase Authentication | | Email/password and Google sign-in, plus wallet sign-in |

Production escrow currently runs on Trustless Work's hosted contracts through the [`@trustless-work/escrow`](https://docs.trustlesswork.com) SDK. The contract in `contracts/` is not yet wired into the application. See [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) for the system diagram.

## Repository layout

```
stellar-TrueStub/
├── apps/
│   ├── frontend/          Next.js web application
│   └── backend/           Express API and database migrations
├── contracts/             Soroban smart contracts (separate Cargo workspace)
├── docs/                  Architecture, operations and contributor documentation
├── scripts/               Repository maintenance scripts
└── docker-compose.yml     Local PostgreSQL, Hasura and backend stack
```

The JavaScript workspaces are managed with Yarn 4 (`apps/*`). `contracts/` is a standalone Cargo workspace.

## Getting started

### Prerequisites

- Node.js 20 or later
- Yarn 4 (enable it with `corepack enable`)
- Docker, for the optional local database stack
- Rust and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli), only if you work on `contracts/`

### Install

```bash
git clone https://github.com/frienzy514-png/stellar-TrueStub.git
cd stellar-TrueStub
yarn install
```

### Run the web app

```bash
cp apps/frontend/.env.example apps/frontend/.env.local   # add your Firebase and Hasura values
yarn dev                                                 # http://localhost:3000
```

The app needs the `NEXT_PUBLIC_FIREBASE_*` variables to start. The full list is in [`docs/FRONTEND_ENV_VARS.md`](docs/FRONTEND_ENV_VARS.md).

GraphQL types are generated from the live Hasura schema with `yarn workspace @truestub/frontend codegen`. If Hasura isn't reachable, the app falls back to untyped documents at runtime so it still builds and runs.

### Run the API

```bash
cp apps/backend/.env.example apps/backend/.env   # add Firebase Admin credentials and secrets
yarn dev:backend                                 # http://localhost:4000
```

To run PostgreSQL, Hasura and the API together in Docker:

```bash
cp .env.example .env
yarn docker:up
yarn migrate:up
```

Stop the stack with `yarn docker:down`. Step-by-step local setup is in [`docs/LOCAL_DEV_SETUP.md`](docs/LOCAL_DEV_SETUP.md).

> **Run a single API instance.** Refund idempotency and changelog state are still held in memory and are not shared between replicas. See [`apps/backend/README.md`](apps/backend/README.md) before deploying.

## Scripts

Run from the repository root.

| Command | Description |
| --- | --- |
| `yarn dev` | Start the web app in development mode |
| `yarn dev:backend` | Start the API in development mode |
| `yarn build` | Build the web app, API and contracts |
| `yarn test` | Run the web app, API and contract test suites |
| `yarn lint` | Lint the web app and API |
| `yarn typecheck` | Type-check the web app and API |
| `yarn format` | Format the repository with Prettier |
| `yarn check:env-schema` | Verify that every `env.*` read in the API is declared in its schema |
| `yarn migrate:up` | Apply pending database migrations |
| `yarn docker:up` / `yarn docker:down` | Start or stop the local Docker stack |

## Documentation

| Topic | Document |
| --- | --- |
| System architecture | [`docs/ARCHITECTURE.md`](docs/ARCHITECTURE.md) |
| API reference | [`docs/API_REFERENCE.md`](docs/API_REFERENCE.md) |
| Escrow lifecycle | [`docs/ESCROW_LIFECYCLE.md`](docs/ESCROW_LIFECYCLE.md) |
| Webhook setup | [`docs/WEBHOOK_SETUP.md`](docs/WEBHOOK_SETUP.md) |
| Database and migrations | [`docs/DATABASE.md`](docs/DATABASE.md) |
| Testing | [`docs/TESTING.md`](docs/TESTING.md) |
| Deployment and releases | [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md), [`docs/RELEASE_CHECKLIST.md`](docs/RELEASE_CHECKLIST.md) |
| Operations runbooks | [`docs/RUNBOOKS.md`](docs/RUNBOOKS.md) |
| Troubleshooting | [`docs/TROUBLESHOOTING.md`](docs/TROUBLESHOOTING.md) |

Each workspace also has its own README: [web app](apps/frontend/README.md), [API](apps/backend/README.md), [contracts](contracts/README.md).

## Contributing

Contributions are welcome. Read [`CONTRIBUTING.md`](CONTRIBUTING.md) for the workflow, branch naming and commit conventions, and the pre-merge checks every pull request must pass.

## Security

Please report vulnerabilities privately as described in [`SECURITY.md`](SECURITY.md), not through public issues.

## License

TrueStub is open source under the [MIT License](LICENSE).
