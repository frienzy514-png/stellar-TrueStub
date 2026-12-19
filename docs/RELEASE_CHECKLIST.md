# Release and Deployment Checklist (Staging and Production)

Use this checklist for every backend or frontend release to **staging** or
**production**. Copy the relevant sections into the release ticket and record
the commit, version, operator, and approver. Do not skip a section because it
was "unchanged" — check it and mark it done.

Related documents:

- [`DEPLOYMENT.md`](DEPLOYMENT.md) — where each workspace runs, Vercel root
  directory setup, single-replica rule, and the pre-restart checklist.
- [`MAINNET_CHECKLIST.md`](MAINNET_CHECKLIST.md) — mandatory full checklist
  before any real-money mainnet production deployment.
- [`RUNBOOKS.md`](RUNBOOKS.md) — incident procedures for refunds, double
  refunds, and lost dispute state.
- [`DATABASE.md`](DATABASE.md) — migrations, cross-environment checks, backup
  and restore drills, and row-level auditing.
- [`PIPELINE.md`](PIPELINE.md) — CI workflows, secrets, and local checks.
- [`SECRET_SCANNING.md`](SECRET_SCANNING.md) — gitleaks and bundle-secret
  scanning.
- [`GRACEFUL_SHUTDOWN.md`](GRACEFUL_SHUTDOWN.md) — shutdown behaviour during a
  restart or rollout.
- [`apps/backend/README.md`](../apps/backend/README.md) — backend environment
  variable table, health endpoints, and migration notes.
- [`apps/frontend/README.md`](../apps/frontend/README.md) and
  [`apps/frontend/docs/SETUP.md`](../apps/frontend/docs/SETUP.md) — frontend
  environment variables and Vercel setup.

> **Current contract status:** `contracts/` is a placeholder workspace and is
> not deployed. See [`contracts/DEPLOYMENT.md`](../contracts/DEPLOYMENT.md)
> before adding a contract deploy step to this checklist.

---

## 0. Release identification

Record these in the release ticket before starting:

| Field | Value |
| --- | --- |
| Environment | `staging` or `production` |
| Release/version | |
| Commit SHA on `main` | |
| PR(s) / issue(s) included | |
| Operator | |
| Approver | |
| Scheduled window (UTC) | |
| Backup/snapshot ID (production) | |

- [ ] The release commit is merged to `main` and CI is green on that commit.
- [ ] The previous known-good backend commit/image and frontend deployment are
      recorded for rollback.
- [ ] The release window has been announced to the on-call channel.

---

## 1. Pre-deploy checks (both staging and production)

### Code and CI

- [ ] Required workflows passed for the release commit:
      [`frontend-ci.yml`](../.github/workflows/frontend-ci.yml),
      [`backend-ci.yml`](../.github/workflows/backend-ci.yml),
      [`contracts-ci.yml`](../.github/workflows/contracts-ci.yml),
      [`security-and-deploy-checks.yml`](../.github/workflows/security-and-deploy-checks.yml),
      [`env-schema-check.yml`](../.github/workflows/env-schema-check.yml).
- [ ] No open `migration-collision-check` or `basename-collision` warning is
      left unaddressed.
- [ ] Secret scanning is clean — see [`SECRET_SCANNING.md`](SECRET_SCANNING.md).

Run the same core checks locally before approving a release branch:

```bash
yarn workspace @truestub/frontend lint
yarn workspace @truestub/frontend typecheck
yarn workspace @truestub/frontend test
yarn workspace @truestub/backend typecheck
yarn workspace @truestub/backend test
yarn workspace @truestub/backend test:smoke
yarn test:contracts
yarn format:check
```

The backend test suite needs `DATABASE_URL` pointing at a PostGIS-enabled
Postgres instance. Backend CI also applies, rolls back, and re-applies every
migration — see [`PIPELINE.md`](PIPELINE.md).

### Open state and restarts

- [ ] Check the open-dispute count on the target backend (see
      [Pre-restart checklist](DEPLOYMENT.md#pre-restart-checklist)). Record
      the count in the release ticket.
- [ ] If open disputes are **greater than 0**, do **not** restart the backend
      without explicit platform-owner sign-off. Record who approved and why.
- [ ] Confirm the backend is running **one replica** (`BACKEND_REPLICAS=1`,
      `ALLOW_UNSAFE_MULTI_INSTANCE=false`, platform autoscaling disabled).
      Refund claim/idempotency state and changelog entries are process-local;
      more than one replica would split that state (#541).

### Staging vs production at a glance

| Concern | Staging | Production |
| --- | --- | --- |
| Stellar network / Trustless Work | Testnet (`STELLAR_NETWORK=testnet`, dev API URL) | Mainnet (`STELLAR_NETWORK=mainnet`, production API URL) |
| Trustless Work credentials | Testnet API key and testnet resolver key | Production API key and a separate production resolver key |
| Webhook secret | Staging secret, can be rotated freely | Fresh high-entropy production secret agreed with Trustless Work |
| Firebase project | Dev/staging Firebase project | Dedicated production Firebase project |
| Hasura / Postgres | Staging database and Hasura instance | Production database and Hasura instance |
| Frontend target | Vercel Preview / staging deployment | Vercel Production deployment |
| Trustless Work webhook URL | Points at the staging backend | Points at the production backend |
| Mainnet checklist | Not required unless staging uses real funds | [`MAINNET_CHECKLIST.md`](MAINNET_CHECKLIST.md) **required** |
| Migrations | `migrate:up:audited`; snapshot before risky changes | `migrate:up:audited` after a verified snapshot |
| Smoke tests | Full write-path smoke tests allowed (testnet money) | Read checks plus only approved low-risk transactions |

Never reuse a production secret, production resolver key, or production
Firebase service-account key in staging, and never point staging at production
infrastructure.

---

## 2. Environment and secrets

### Required variables

- [ ] Backend variables are set in the target environment's secret store and
      match [`apps/backend/.env.example`](../apps/backend/.env.example) and the
      table in [`apps/backend/README.md`](../apps/backend/README.md):
      - `FIREBASE_ADMIN_PROJECT_ID`, `FIREBASE_ADMIN_CLIENT_EMAIL`,
        `FIREBASE_ADMIN_PRIVATE_KEY`
      - `HASURA_GRAPHQL_ADMIN_SECRET`, `HASURA_GRAPHQL_URL`, `DATABASE_URL`
      - `CORS_ORIGINS`, `LOG_LEVEL`, `PORT`, `NODE_ENV`
      - `TRUSTLESS_WORK_API_KEY`, `TRUSTLESS_WORK_DISPUTE_RESOLVER_SECRET`
      - `TRUSTLESS_WORK_WEBHOOK_SECRET`, optional
        `TRUSTLESS_WORK_WEBHOOK_ALLOWED_IPS`
      - `DISPUTE_RESOLVER_WALLET_ADDRESS`, optional
        `DISPUTE_RESOLVER_LOW_BALANCE_THRESHOLD`
      - `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX`, `SENTRY_DSN`,
        `CRITICAL_ALERT_WEBHOOK_URL`
      - `BACKEND_REPLICAS=1`, `ALLOW_UNSAFE_MULTI_INSTANCE=false`
- [ ] `STELLAR_NETWORK` matches the target: `testnet` for staging,
      `mainnet` for production (unless a staging environment explicitly uses
      real funds, in which case it must also pass the mainnet checklist).
- [ ] `TRUSTLESS_WORK_API_URL` matches the network. The backend refuses to
      submit mainnet refunds outside `NODE_ENV=production` (#415).
- [ ] `FRONTEND_TRUSTLESS_NETWORK` matches `STELLAR_NETWORK`; the backend
      refuses to boot when the two disagree (#414).
- [ ] Frontend variables for the target environment are set in Vercel
      (**Settings → Environment Variables**, scoped to Production / Preview /
      Development as appropriate), including Firebase client config, Hasura
      endpoint, Trustless Work API config, and `BACKEND_URL` /
      `NEXT_PUBLIC_BACKEND_URL`.
- [ ] Production-specific items from
      [`MAINNET_CHECKLIST.md`](MAINNET_CHECKLIST.md) are complete:
      production-only keys, CORS restricted to the production origin,
      `NODE_ENV=production`, `LOG_LEVEL=info` or `warn`, Sentry production DSN,
      alert webhook routed to on-call.
- [ ] `BACKEND_HEALTH_URL` repository variable/secret points at the target
      backend host used by
      [`backend-uptime.yml`](../.github/workflows/backend-uptime.yml) (staging
      may use a separate variable or be checked manually).

For staging, verify the backend's Vercel/Node environment is the staging
project and that Trustless Work's dashboard webhook URL points at the staging
backend. For production, confirm Trustless Work's dashboard webhook URL points
at the production backend and that the production webhook secret matches the
deployed value.

---

## 3. Database migrations

Migrations live in `apps/backend/src/db/migrations/` and run in filename order.
Use `migrate:up:audited` for every shared environment so the deploy is recorded
in `migration_audit_log` (see [`DATABASE.md`](DATABASE.md#migrateup-vs-migrateupaudited)).

### Before migrating (both environments)

- [ ] The migration files in the release are the same ones CI applied, rolled
      back, and re-applied.
- [ ] No other open PR adds the same migration sequence number.
- [ ] Check the target's current migration state and history with the
      read-only scripts:

```bash
psql "$DATABASE_URL" -f apps/backend/scripts/check-migration-state.sql
apps/backend/scripts/compare-migration-history.sh \
  staging="$STAGING_DATABASE_URL" \
  production="$PRODUCTION_DATABASE_URL"
```

- [ ] For staging, record the pre-migration state output in the release
      ticket. For production, compare the production migration history against
      staging and resolve any `not applied`, `unknown`, `recorded more than
      once`, or `out of order` findings before continuing.

### Production snapshot (required)

- [ ] Take a verified snapshot/backup of the production database before any
      migration: follow
      [`DATABASE.md`](DATABASE.md#taking-a-snapshot). Record the snapshot ID,
      timestamp, and highest applied migration.
- [ ] Confirm a restore target/drill is available. An untested backup is not a
      backup.

### Apply migrations

- [ ] Set `RELEASE_VERSION` (or rely on the backend `package.json` version) and
      run the audited migration against the target database:

```bash
RELEASE_VERSION=<version> yarn workspace @truestub/backend migrate:up:audited
```

- [ ] Confirm the run completed with no errors and record the output.
- [ ] Confirm the audit row exists and lists the migrations applied by this
      deploy:

```sql
SELECT release_version, environment, deployed_at, applied_migrations
FROM migration_audit_log
ORDER BY deployed_at DESC
LIMIT 1;
```

- [ ] Re-run `apps/backend/scripts/check-migration-state.sql` and confirm the
      `CONSISTENT` verdict (and `integrity_verdict` = `INTACT` where printed).
- [ ] Confirm the schema matches expectations (for example, new tables are
      present and Hasura metadata is reloaded/tracked when a table changed).

> **Rollback warning:** every migration has a down section, but some down
> steps are conservative or destructive. Do not run `migrate:down` in
> production without checking [`DATABASE.md`](DATABASE.md#rolling-back) and
> the individual migration's down section. If a migration cannot be reversed
> safely, restore the snapshot instead.

---

## 4. Deploy

### Frontend (Vercel)

- [ ] Deploy the release commit to Vercel for the target environment.
      Staging should use the staging/Preview environment; production should
      use the Production environment.
- [ ] Confirm the Vercel project root directory is `apps/frontend` and
      "Include files outside the Root Directory in the Build Step" is enabled
      (see [`DEPLOYMENT.md`](DEPLOYMENT.md)).
- [ ] Confirm the build completed and the deployment URL responds.
- [ ] For production, confirm the previous production deployment is still
      listed in Vercel so it can be promoted back for rollback.

### Backend (single Node process / container)

- [ ] Build the release artefact:
      `yarn workspace @truestub/backend build`.
- [ ] Deploy the recorded commit to the target backend host/container platform
      with the environment variables from section 2.
- [ ] Keep the platform instance/replica count at **1** and autoscaling off.
      Confirm `BACKEND_REPLICAS` equals the actual instance count.
- [ ] If this deploy restarts a backend with open disputes, follow the
      [Pre-restart checklist](DEPLOYMENT.md#pre-restart-checklist) and the
      [`RUNBOOKS.md`](RUNBOOKS.md) procedure if any dispute state is lost.

> **Staging vs production:** staging deploys may restart freely after recording
> the open-dispute count. Production restarts require platform-owner sign-off
> when any dispute is open, and should be scheduled in a low-dispute window.

---

## 5. Post-deploy health checks and smoke tests

Wait for the backend to report healthy before running write-path smoke tests.

### Health checks

- [ ] Liveness with database and Hasura connectivity healthy:

```bash
# Lightweight liveness — does not contact dependencies.
curl -fsS "$BASE_URL/health"
# Expected: {"status":"ok","service":"truestub-backend"}

# Dependency-aware readiness.
curl -fsS "$BASE_URL/health/deep"
# Expected status: "healthy" (HTTP 200). "degraded" (HTTP 200) means the
# process is alive but one dependency is unavailable/misconfigured.
# "down" (HTTP 503) means neither dependency is available.
```

- [ ] Check the in-memory store report and dispute-resolver balance monitor:

```bash
curl -fsS "$BASE_URL/health/stores"
curl -fsS "$BASE_URL/health/dispute-resolver-balance"
```

- [ ] Confirm `backend-uptime.yml` passes its next scheduled run (or run it
      manually with `workflow_dispatch` against the target). It checks the
      backend process and dependencies.
- [ ] Confirm application logs have no startup errors and Sentry has no new
      release-related errors.

### Smoke tests (staging)

- [ ] Sign in to staging with a staging Firebase account.
- [ ] Browse listings/events and confirm data loads from staging Hasura.
- [ ] Run the HMAC webhook smoke test against staging (needs the staging
      `TRUSTLESS_WORK_WEBHOOK_SECRET`):

```bash
yarn workspace @truestub/backend simulate:webhook \
  --url "$STAGING_BACKEND_URL/webhooks/escrow-status"
```

- [ ] Exercise at least one authenticated user route (for example refund claim
      status or saved searches) and confirm `401` without a token and a normal
      response with one.
- [ ] If the release touches escrow/refund code, run a testnet refund against
      staging and verify the claim status, changelog entry, and Stellar Expert
      transaction hash.
- [ ] If the release touches frontend, confirm sign-in, listing browse, and the
      changed page work in the staging deployment.

### Smoke tests (production)

- [ ] Sign in to production with a production test account and confirm core
      read-only flows load: sign-in, listings/events, earnings/escrow views.
- [ ] Confirm `GET /health` and `GET /health/deep` are healthy over HTTPS.
- [ ] Do **not** create fake webhooks or test refunds in production. Confirm
      real Trustless Work webhook deliveries are accepted by checking logs and
      the webhook alerting; use [`RUNBOOKS.md`](RUNBOOKS.md) if anything fails.
- [ ] For a frontend release, verify the changed page with a production-safe
      read flow. Any money-moving production smoke test needs explicit
      approval and a small controlled amount.
- [ ] Confirm `security-and-deploy-checks.yml`'s production checks pass on the
      release commit (no stack-trace leaks, no backend secrets in the frontend
      bundle, backend container builds and starts).

---

## 6. Rollback

Decide quickly and record the reason in the release ticket/incident log. Do
not leave a broken release running while investigating a fix forward.

### Frontend rollback (Vercel)

- [ ] In Vercel, open the project's **Deployments**, select the previous
      known-good production deployment, and promote/roll it back to Production.
- [ ] If the failure is caused by an environment variable, restore the
      previous value in **Settings → Environment Variables** and redeploy the
      known-good commit.
- [ ] Re-run the read-only frontend smoke checks against the rolled-back
      deployment.

### Backend rollback

- [ ] Redeploy the previous known-good backend commit/image with the previous
      environment variables.
- [ ] Keep exactly one replica during rollback.
- [ ] If open disputes exist, follow the
      [Pre-restart checklist](DEPLOYMENT.md#pre-restart-checklist).
- [ ] Verify `GET /health`, `GET /health/deep`, and the uptime workflow after
      rollback.
- [ ] If the failure is in refund/dispute handling, follow
      [`RUNBOOKS.md`](RUNBOOKS.md):
      [Stuck or failed refunds](RUNBOOKS.md#stuck-or-failed-refunds),
      [Double refund detected](RUNBOOKS.md#double-refund-detected), or
      [Lost dispute state after a restart](RUNBOOKS.md#lost-dispute-state-after-a-restart).

### Database rollback

- [ ] If the release applied a migration and the code rollback requires the
      old schema, check the migration's down section and
      [`DATABASE.md`](DATABASE.md#rolling-back) first.
- [ ] Roll back one migration at a time:

```bash
yarn workspace @truestub/backend migrate:down
```

- [ ] Re-check state with
      `psql "$DATABASE_URL" -f apps/backend/scripts/check-migration-state.sql`.
- [ ] If a migration cannot be rolled back safely (or data was changed), stop
      and restore the pre-deploy snapshot per
      [`DATABASE.md`](DATABASE.md#restoring-into-a-fresh-environment), then
      verify the restore with
      `apps/backend/scripts/verify-critical-tables-restore.sql` and the
      integrity queries.
- [ ] Record the final migration version and any manual data action in the
      incident log.

### Rollback acceptance

- [ ] Health endpoints are green on the rolled-back version.
- [ ] Uptime and error alerts have cleared (or the incident is being handled
      via [`RUNBOOKS.md`](RUNBOOKS.md)).
- [ ] Affected users have been notified if money, disputes, or account access
      was impacted.
- [ ] A follow-up issue is filed for the root cause and any missing test or
      check.

---

## 7. Sign-off

| Role | Name | Decision | Date/time (UTC) |
| --- | --- | --- | --- |
| Deploy operator | | Deployed / Rolled back | |
| Reviewer / approver | | Approved | |
| On-call / platform owner | | Informed / approved restart with open disputes | |

_Re-run this checklist for every staging and production release. If a new
environment variable, migration, health endpoint, or workflow is added, update
this document in the same PR._
