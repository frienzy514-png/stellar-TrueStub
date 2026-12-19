# Frontend Environment Variable Reference

This document describes every environment variable used by `apps/frontend` (the Next.js application). The authoritative source for variable names and example values is `apps/frontend/.env.example`.

---

## Setup

Copy the example file and fill in your values:

```bash
cp apps/frontend/.env.example apps/frontend/.env.local
```

`.env.local` is gitignored. Never commit real credentials to `.env.example` or any committed file.

Variables prefixed with `NEXT_PUBLIC_` are bundled into the browser bundle and are visible to end users. All other variables are server-side only. Never add a secret or private hostname to a `NEXT_PUBLIC_` variable.

---

## Firebase Client SDK

These variables configure the Firebase client SDK for authentication and storage. Find them in the Firebase console under **Project settings → Your apps → SDK setup and configuration**.

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_FIREBASE_API_KEY` | Yes | Firebase web API key |
| `NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN` | Yes | Auth domain, e.g. `<project-id>.firebaseapp.com` |
| `NEXT_PUBLIC_FIREBASE_PROJECT_ID` | Yes | Firebase project ID |
| `NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET` | Yes | Storage bucket, e.g. `<project-id>.firebasestorage.app` |
| `NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID` | Yes | Messaging sender ID |
| `NEXT_PUBLIC_FIREBASE_APP_ID` | Yes | Firebase app ID |

---

## Firebase App Check

App Check adds bot protection to the Register and Login flows via reCAPTCHA v3.

**Setup:** Create a reCAPTCHA v3 site key, register it in the Firebase console under **App Check**, and enforce it for Authentication.

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_RECAPTCHA_SITE_KEY` | No | reCAPTCHA v3 site key. Leave unset to disable App Check (safe for local dev). |
| `NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN` | No | Debug token for local development. Register it in the Firebase console → App Check → Apps → Manage debug tokens. |

---

## Hasura GraphQL

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_HASURA_GRAPHQL_URL` | Yes | Hasura GraphQL endpoint, e.g. `https://<your-hasura-instance>/v1/graphql`. Used by client-side queries. |
| `HASURA_GRAPHQL_ADMIN_SECRET` | Yes (server-side) | Hasura admin secret for privileged server-side calls (`src/server/hasura.ts`). **Not** prefixed with `NEXT_PUBLIC_` — it must never reach the browser. Never set `NEXT_PUBLIC_HASURA_ADMIN_SECRET`. |

---

## Backend URLs

| Variable | Required | Description |
|----------|----------|-------------|
| `BACKEND_URL` | Yes | Backend base URL for server-to-server calls, e.g. `http://localhost:4000`. Used by the webhook pass-through (`src/app/webhooks/escrow-status/route.ts`) and other server-side calls. Keep this private — do not use a `NEXT_PUBLIC_` prefix. |
| `NEXT_PUBLIC_BACKEND_URL` | No | Browser-facing backend URL for client-side calls to safe (non-admin) backend endpoints such as saved searches and watchlists. Only put a hostname here that is safe to expose to end users. Default: `http://localhost:4000`. |

---

## Trustless Work API

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_API_KEY` | Yes | Bearer token for the Trustless Work API. Used by the axios HTTP client and the TrustlessWork SDK provider. Never hardcode this in source files. |
| `NEXT_PUBLIC_TRUSTLESS_API_URL` | Yes | Mainnet API base URL: `https://api.trustlesswork.com` |
| `NEXT_PUBLIC_TRUSTLESS_API_URL_DEV` | Yes | Testnet API base URL: `https://dev.api.trustlesswork.com`. Used automatically when `NODE_ENV=development`. |
| `NEXT_PUBLIC_TRUSTLESS_NETWORK` | Yes | Network selector: `"testnet"` or `"mainnet"`. **Must match the backend's `STELLAR_NETWORK`.** A mismatch is a serious production issue — the backend validates the two agree at startup and refuses to boot on a mismatch. |

---

## Sentry Error Tracking

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_SENTRY_DSN` | No | Sentry project DSN. Leave blank to disable Sentry. |
| `NEXT_PUBLIC_SENTRY_ENVIRONMENT` | No | Human-readable environment label sent to Sentry (e.g. `staging`, `production`). Defaults to `NODE_ENV` if unset. |
| `SENTRY_ORG` | No | Sentry organization slug. Only needed in CI for source-map upload. Store in CI secrets, not in a committed file. |
| `SENTRY_PROJECT` | No | Sentry project slug. Only needed in CI. |
| `SENTRY_AUTH_TOKEN` | No | Sentry auth token for source-map upload. Only needed in CI. Never commit. |

---

## Site URL

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_SITE_URL` | No | Public origin of the deployed frontend (no trailing slash), e.g. `https://truestub.app`. Used as `metadataBase` so Open Graph and Twitter link-preview image URLs are absolute. Falls back to `VERCEL_URL`, then `http://localhost:3000`. |

---

## Images

| Variable | Required | Description |
|----------|----------|-------------|
| `NEXT_PUBLIC_LISTING_IMAGES_HOST` | No | Extra hostname that serves listing photos, e.g. `truestub-listings.s3.us-east-1.amazonaws.com`. Added to Next.js `remotePatterns` and the `img-src` CSP. Firebase Storage is allowed by default without this variable. |

---

## Feature Flags

Feature flags are read at request time (server-side), so toggling one requires only an environment change and a server restart — not a rebuild. See `src/lib/featureFlags.ts` for defaults.

| Variable | Required | Default | Description |
|----------|----------|---------|-------------|
| `FEATURE_FLAG_ESCROW_RECEIPTS` | No | Defined in code | Set to `"true"` or `"false"` to override the code default. |

---

## Local development values

A minimal `.env.local` for local development:

```env
# Firebase (get from Firebase console)
NEXT_PUBLIC_FIREBASE_API_KEY=AIza...
NEXT_PUBLIC_FIREBASE_AUTH_DOMAIN=your-project.firebaseapp.com
NEXT_PUBLIC_FIREBASE_PROJECT_ID=your-project
NEXT_PUBLIC_FIREBASE_STORAGE_BUCKET=your-project.firebasestorage.app
NEXT_PUBLIC_FIREBASE_MESSAGING_SENDER_ID=123456789
NEXT_PUBLIC_FIREBASE_APP_ID=1:123456789:web:abc123

# Hasura (local or cloud dev instance)
NEXT_PUBLIC_HASURA_GRAPHQL_URL=http://localhost:8080/v1/graphql
HASURA_GRAPHQL_ADMIN_SECRET=your-local-admin-secret

# Backend (local backend)
BACKEND_URL=http://localhost:4000
NEXT_PUBLIC_BACKEND_URL=http://localhost:4000

# Trustless Work (testnet)
NEXT_PUBLIC_API_KEY=your-trustless-work-api-key
NEXT_PUBLIC_TRUSTLESS_API_URL=https://api.trustlesswork.com
NEXT_PUBLIC_TRUSTLESS_API_URL_DEV=https://dev.api.trustlesswork.com
NEXT_PUBLIC_TRUSTLESS_NETWORK=testnet
```

Leave `NEXT_PUBLIC_RECAPTCHA_SITE_KEY`, `NEXT_PUBLIC_SENTRY_DSN`, and `NEXT_PUBLIC_APPCHECK_DEBUG_TOKEN` blank for local dev — all three features are disabled when unset.

---

## Network consistency check

The backend cross-checks `FRONTEND_TRUSTLESS_NETWORK` against its own `STELLAR_NETWORK` at startup and refuses to boot if they differ. When both apps run locally, make sure:

- Frontend: `NEXT_PUBLIC_TRUSTLESS_NETWORK=testnet`
- Backend: `STELLAR_NETWORK=testnet` (and `FRONTEND_TRUSTLESS_NETWORK=testnet`)

See [LOCAL_DEV_SETUP.md](LOCAL_DEV_SETUP.md) for the full setup walkthrough.

---

## Related documentation

- `apps/frontend/.env.example` — canonical variable list with inline comments
- [LOCAL_DEV_SETUP.md](LOCAL_DEV_SETUP.md) — full local dev setup guide
- [MAINNET_CHECKLIST.md](MAINNET_CHECKLIST.md) — production environment variable checklist
- [WEBHOOK_SETUP.md](WEBHOOK_SETUP.md) — webhook-specific variables (`BACKEND_URL`)
