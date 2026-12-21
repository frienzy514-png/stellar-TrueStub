# Branch protection verification

Branch protection on `main` is a GitHub repository setting, not something
stored in this repo. Changes to it leave no trace in git history, so it can
drift without review. This document records the expected configuration and
how it is re-verified on a schedule.

## Expected settings for `main`

- Require a pull request before merging.
- Require status checks to pass before merging, including the contracts
  checks in `.github/workflows/contracts-ci.yml` and the merge guardrails
  below.
- Require branches to be up to date before merging (`strict`).
- Block force pushes and branch deletion.

## Required merge guardrails

These checks exist because each failure mode below reached `main` while the
corresponding check was optional or missing and PRs were merged red. They have
no `paths` filter (a required check skipped by a path filter never reports and
would block unrelated PRs), so every one of them must be added as a required
status check on `main` under Settings → Branches → `main` → "Require status
checks to pass before merging":

| Required status check (job name) | Workflow | Catches |
| --- | --- | --- |
| `No unresolved merge-conflict markers (#887)` | `.github/workflows/conflict-markers.yml` | Committed `<<<<<<<` / `=======` / `>>>>>>>` lines |
| `Backend boots and serves /health (#888)` | `.github/workflows/backend-boot-smoke.yml` | A backend that cannot start (import cycles, missing modules, syntax errors) |
| `Frontend builds and serves /, /login, /register (#889)` | `.github/workflows/frontend-route-smoke.yml` | A frontend that fails to compile or 404s on every route |
| `Every env.X read exists in envSchema (#526)` | `.github/workflows/env-schema-check.yml` | `env.X` reads that are always `undefined` at runtime (#890) |

The conflict-marker, backend-boot and frontend-route jobs also run on `push`
to `main`, so a merge that bypassed protection still leaves a red check on the
commit. Do not merge with any of these failing; fix `main` first.

## Automated re-verification

`.github/workflows/branch-protection-check.yml` runs weekly (and on demand).
It calls the GitHub API for `main` and fails the run if:

- branch protection is missing or unreadable, or
- pull requests are not required before merging, or
- no required status checks are configured, or
- any of the required merge guardrails above is not a required check, or
- force pushes are allowed.

The workflow needs a repository secret named `BRANCH_PROTECTION_TOKEN`: a
token with repository administration read access. Without it the check
cannot read the settings and fails, so it never reports a false pass.

## Manual re-verification

Every quarter, or after any change to repository admins:

1. Open Settings → Branches → Branch protection rules for `main`.
2. Compare against the expected settings above.
3. Record the date and the reviewer in the team's ops log.

If the automated check fails, treat it as a drift alert and restore the
expected settings before merging anything else.
