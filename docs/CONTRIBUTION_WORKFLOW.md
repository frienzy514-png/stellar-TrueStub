# Contribution Workflow: Picking and Scoping Issues

This guide walks through how to find the right issue to work on, scope your
contribution before writing code, and move through the full workflow from
fork to merged PR. It supplements the entry-level
[`CONTRIBUTING.md`](../CONTRIBUTING.md) and the commit/branch reference in
[`GIT_GUIDELINE.md`](GIT_GUIDELINE.md).

---

## Table of Contents

- [Before you start](#before-you-start)
- [Finding an issue](#finding-an-issue)
  - [good first issue](#good-first-issue)
  - [Reading an issue before claiming it](#reading-an-issue-before-claiming-it)
  - [Signals that an issue is not ready](#signals-that-an-issue-is-not-ready)
- [Scoping your contribution](#scoping-your-contribution)
  - [Identify the workspace](#identify-the-workspace)
  - [Understand the acceptance criteria](#understand-the-acceptance-criteria)
  - [Ask before you build](#ask-before-you-build)
- [Step-by-step workflow](#step-by-step-workflow)
  - [1. Fork and clone](#1-fork-and-clone)
  - [2. Create a branch](#2-create-a-branch)
  - [3. Set up your environment](#3-set-up-your-environment)
  - [4. Make atomic commits](#4-make-atomic-commits)
  - [5. Run workspace checks before pushing](#5-run-workspace-checks-before-pushing)
  - [6. Open a pull request](#6-open-a-pull-request)
  - [7. Verify before closing](#7-verify-before-closing)
- [Commit message format](#commit-message-format)
- [Branch naming](#branch-naming)
- [Pull request expectations](#pull-request-expectations)
- [What reviewers check](#what-reviewers-check)
- [Supply-chain and security scans](#supply-chain-and-security-scans)

---

## Before you start

Make sure your local environment is working before you pick an issue:

```bash
git clone https://github.com/<your_user>/stellar-TrueStub
cd stellar-TrueStub
corepack enable          # activates Yarn 4.9.4 from the packageManager field
yarn install
cp apps/frontend/.env.example apps/frontend/.env.local
# fill in Firebase and Hasura values, then:
yarn dev                 # frontend at http://localhost:3000
```

Node 20 is required (`.nvmrc` contains `lts/iron`). Run `nvm use` if you use
nvm. See [`CONTRIBUTING.md`](../CONTRIBUTING.md) for the full setup and
[`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) if you hit errors during setup.

---

## Finding an issue

Browse [open issues](https://github.com/frienzy514-png/stellar-TrueStub/issues).

### good first issue

Issues tagged
[`good first issue`](https://github.com/frienzy514-png/stellar-TrueStub/labels/good%20first%20issue)
are the best starting point. The label is applied only when all of these are
true:

- The change is **self-contained** — it touches a small, well-bounded area and
  does not require understanding the full system.
- There are **no hard blockers** — no unresolved dependencies on other open
  issues, no pending architectural decisions, no in-progress refactors that
  would conflict.
- The definition of "done" is **clear from the issue description alone** — a
  new contributor should not need to ask many clarifying questions to begin.
- **No specialised domain knowledge** is required (e.g. deep Soroban/blockchain
  internals, complex SQL migration sequencing, nuanced Firebase Auth flows).

The label is periodically audited. If you start work on a `good first issue`
and discover hidden complexity not in the description, leave a comment
explaining what you found — this helps maintainers re-evaluate the label and
helps the next contributor.

### Reading an issue before claiming it

Before spending time on an issue, read it end to end:

- **Acceptance criteria** — the specific behaviour, output, or test that
  defines "done". If the issue has a `verify:` fenced block, that is the
  exact command you will need to run before submitting your PR.
- **Comments** — later comments often reveal scope changes, blockers, or an
  existing partial fix that your PR must build on or avoid conflicting with.
- **Linked issues and PRs** — check whether a related PR was merged and
  reverted, or whether this issue is blocked by another open one.
- **Affected workspace** — the issue template asks contributors to identify
  the workspace. Confirm it matches your reading of the description before
  starting.

### Signals that an issue is not ready

Avoid picking up an issue if any of these are true:

- It has unresolved `?` questions in the comments that only a maintainer can
  answer.
- It is labelled `blocked` or references an open blocker issue.
- Another PR is already open that addresses it (check the
  "Development" section on the right sidebar).
- The description says "needs design" or "needs discussion" without a
  resolution in the comments.
- It has accumulated scope that contradicts the original title or the
  `good first issue` label criteria above.

If you are unsure, leave a comment asking whether the issue is ready to be
picked up — this is always better than opening a PR that cannot be merged.

---

## Scoping your contribution

### Identify the workspace

This monorepo has three workspaces with different statuses:

| Workspace | Status | Notes |
|---|---|---|
| `apps/frontend` | Active, fully implemented | Most contributions land here |
| `apps/backend` | Active, growing | REST API, webhooks, migrations |
| `contracts/` | Placeholder | Soroban hello-world only; not wired to the app |

Changes that cross workspace boundaries (e.g. a new backend route consumed
by the frontend) require both workspaces' CI to pass and a clear description
in the PR of what each workspace contributes.

### Understand the acceptance criteria

Every issue should state what "done" looks like. If it does not, ask in a
comment before writing code. A contribution that is complete by your reading
but does not meet the stated criteria will not be merged, and no amount of
code volume changes that.

Some issues include a `verify:` fenced block — a specific command to run
against the current branch to confirm the fix is in place:

````
```verify
grep -r "TODO.*someFunction" apps/frontend/src/components/SomeComponent.tsx
```
A zero-match result means the fix is in place.
````

Save this command. You will need to run it before submitting your PR.

### Ask before you build

If the issue is clear but the right implementation approach is not, leave a
comment describing your planned approach and ask for a maintainer's input
before writing code. A short alignment comment costs minutes; a fully built
PR in the wrong direction costs hours for everyone.

This is especially important for:

- Changes to `apps/backend/src/db/migrations/` — migration files are
  permanent once merged; renaming or removing a file that reached `main`
  breaks the migration runner for every contributor.
- Changes that add in-memory state to a backend service — reviewers will ask
  you to justify or replace it (see [What reviewers check](#what-reviewers-check)).
- Changes to Firebase security rules or Hasura permissions — these are
  required status checks in CI and a weakened rule will block the PR.
- New dependencies — every `package.json` change triggers a maintainer review
  via CODEOWNERS and a supply-chain scan.

---

## Step-by-step workflow

### 1. Fork and clone

Fork the repository on GitHub, then clone your fork:

```bash
git clone https://github.com/<your_user>/stellar-TrueStub
cd stellar-TrueStub
```

Add the upstream remote so you can keep your fork in sync:

```bash
git remote add upstream https://github.com/frienzy514-png/stellar-TrueStub
```

### 2. Create a branch

Always branch off `main`. Never commit directly to `main`.

```bash
git checkout main
git pull upstream main
git checkout -b <type>/<kebab-case-description>
```

Branch naming follows the commit type prefixes (see
[Branch naming](#branch-naming)). Keep the description short and lowercase.

Examples:
- `feat/listing-price-filter`
- `fix/webhook-duplicate-delivery`
- `docs/testing-guide`

### 3. Set up your environment

If you have not already, copy the relevant `.env.example` file and fill in
the required values:

```bash
# Frontend (minimum: Firebase + Hasura values)
cp apps/frontend/.env.example apps/frontend/.env.local

# Backend (minimum: DATABASE_URL, HASURA_*, FIREBASE_ADMIN_*)
cp apps/backend/.env.example apps/backend/.env
```

For the full backend stack locally:

```bash
cp .env.example .env
yarn docker:up        # Postgres 15 + Hasura + backend via Docker Compose
yarn migrate:up       # apply SQL migrations
```

See [`ARCHITECTURE_OVERVIEW.md`](ARCHITECTURE_OVERVIEW.md#local-development-topology)
for port assignments and topology details, and
[`TROUBLESHOOTING.md`](TROUBLESHOOTING.md) for common setup errors.

### 4. Make atomic commits

Each commit should contain one logical change. Do not bundle unrelated
changes in a single commit — it makes review harder and rollback impossible.

Stage only what belongs to this change:

```bash
git add path/to/changed/file.ts
git commit -m "fix: resolve duplicate webhook delivery on retry"
```

The `commit-msg` Husky hook runs `commitlint` on every commit. It will reject
messages that do not follow the format (see
[Commit message format](#commit-message-format)). Fix a rejected message with:

```bash
git commit --amend -m "fix: correct message format"
```

The `pre-commit` hook scans staged files for secrets with gitleaks and blocks
staged migration files with duplicate sequence numbers. If gitleaks is not
installed, the hook prints a warning and allows the commit — CI is the hard
gate. Install gitleaks locally to catch secrets before they reach CI.

### 5. Run workspace checks before pushing

Run the checks for every workspace your branch touches. CI runs the same
checks and will block your PR if they fail.

**Frontend:**

```bash
yarn workspace @truestub/frontend lint
yarn workspace @truestub/frontend typecheck
yarn workspace @truestub/frontend test:ci
```

**Backend:**

```bash
yarn workspace @truestub/backend typecheck
yarn workspace @truestub/backend test:ci
yarn workspace @truestub/backend test:smoke
```

**Contracts:**

```bash
cd contracts
cargo fmt
cargo clippy -- -D warnings
cargo test
```

### 6. Open a pull request

Push your branch to your fork and open a PR against `main` on the upstream
repository:

```bash
git push origin <your-branch-name>
```

Then open a pull request on GitHub and **fill out the PR template completely**.
PRs with an incomplete template may be asked to revise before review begins.

The template requires:
- A summary of changes
- Loom video evidence showing behaviour before and after your fix
- Verification that you re-ran the linked issue's acceptance criteria against
  the current branch
- A completed database migration checklist if your PR touches
  `apps/backend/src/db/migrations/`
- The closing issue number (`close #NNN`)

**Link the issue.** Use `close #NNN` or `fixes #NNN` in the PR description
so the issue closes automatically when the PR merges. PRs that are not linked
to an issue are not tracked accurately for the Stellar Wave Program.

Keep your branch up to date with `main` before requesting review:

```bash
git fetch upstream
git rebase upstream/main
```

### 7. Verify before closing

This step is required, not optional.

Before submitting your PR for merge — or before marking it ready for review
— re-run the specific acceptance criteria from every linked issue **against
your current branch**, not just against your own diff. A change made earlier
on `main` may have broken the fix without your knowledge.

If the issue contains a `verify:` fenced block, run that exact command and
include the output in the PR's verification notes section.

If you cannot run a verification step (missing secrets, infrastructure
access, etc.), say so explicitly in the PR and ask a maintainer to verify on
their end. Do not leave the section blank.

This requirement exists because a recurring failure mode in this repo is
issues closed by PRs that address part of the problem, or fix it in a way
that is later reverted by a conflicting PR, without the closer re-verifying
the original criteria.

---

## Commit message format

```
<type>: <short description>
```

- All lowercase
- Under 72 characters total
- Present tense ("add", "fix", "update" — not "added", "fixed", "updated")

**Valid types:**

| Type | Use for |
|---|---|
| `feat` | A new feature |
| `fix` | A bug fix |
| `docs` | Documentation only |
| `style` | Formatting changes with no logic impact |
| `refactor` | Code restructuring with no behaviour change |
| `perf` | Performance improvements |
| `test` | Adding or fixing tests |
| `build` | Build system or dependency changes |
| `ci` | CI/CD configuration changes |
| `change` | Small tweaks that don't fit another type |
| `chore` | Maintenance tasks |
| `remove` | File or feature removals |

These are the exact types accepted by `commitlint.config.js`. Any other type
will be rejected by the `commit-msg` hook.

**Examples:**

```
feat: add price range filter to listing search
fix: resolve 401 on webhook delivery after token refresh
docs: add architecture overview for frontend-backend interactions
test: add smoke test for dispute resolution route
chore: update @trustless-work/escrow to 2.0.8
```

---

## Branch naming

Format: `<type>/<kebab-case-description>`

The type must match one of the commit types above. The description should be
short, lowercase, and hyphenated.

```
feat/listing-price-filter
fix/webhook-duplicate-delivery
docs/testing-guide
refactor/hasura-service-disputes
test/changelog-write-once-contract
ci/add-bundle-size-check
```

---

## Pull request expectations

- **One issue per PR.** A PR that closes multiple unrelated issues is harder
  to review and harder to revert cleanly.
- **Small, reviewable diffs.** Large PRs take longer to review and are more
  likely to conflict with other work. If your change is naturally large,
  discuss breaking it up with a maintainer before opening the PR.
- **No unrequested refactors.** If you spot an improvement unrelated to the
  issue you are solving, open a separate issue for it rather than bundling it
  into your PR.
- **Complete template.** Every section of the PR template must be filled in.
  Loom videos are required. Incomplete PRs may be returned for revision before
  review begins.
- **Linked issue.** Use `close #NNN` in the PR body. PRs without a linked
  issue are not tracked and may not be accepted.
- **Branch up to date.** Rebase against `main` before requesting review and
  again if `main` advances during the review cycle.

---

## What reviewers check

Beyond the correctness of your change, reviewers will specifically look for:

**In-memory state in backend services.** If your PR adds `new Map(...)` or
`new Set(...)` to a backend service for data that must survive a restart or
be shared across replicas, the reviewer will ask you to justify the choice or
replace it with a persistent store. The `in-memory-store-check.yml` workflow
leaves an advisory comment on PRs that introduce these patterns. See
[`ARCHITECTURE_OVERVIEW.md`](ARCHITECTURE_OVERVIEW.md#in-memory-state-current-limitation)
for context.

**Migration sequence numbers.** If your PR adds a migration file, the
reviewer will confirm the sequence number does not collide with any other
open PR. The `migration-collision-check.yml` workflow posts a comment when
two open PRs target the same prefix. The pre-commit hook also catches this
locally.

**Env schema coverage.** If your PR reads a new `env.VARIABLE` in backend
source code, it must also declare that variable in the Zod schema in
`src/config/env.ts`, add it to `apps/backend/.env.example`, and document it
in the backend README's env table. The `env-schema-check.yml` workflow blocks
PRs that miss this.

**Verification.** The reviewer will check that the PR template's verification
section is filled in with actual command output or a clear explanation of why
a step was skipped. A blank verification section is a reason to request
changes.

**Security-sensitive paths.** CODEOWNERS automatically requests a review from
`@frienzy514-png` on any change to `package.json`, lockfiles,
`.npmrc`/`.yarnrc.yml`, `Dockerfile`, `.github/workflows/`, migration files,
or contract files. If your PR touches any of these, expect a maintainer
review before merge regardless of CI status.

---

## Supply-chain and security scans

Every PR runs `malware-scan.yml`, which checks new and updated dependencies
for known malicious versions and reviews `package.json` changes for suspicious
install scripts (`postinstall`, `preinstall`, `prepare`).

Two things to know:

- **The scan covers your dependencies, not just your code.** If a package you
  added was recently compromised upstream, the scan will flag it. Don't just
  retry the job — verify the package version was published by the legitimate
  maintainer before continuing.
- **New install scripts always need a maintainer's eyes.** Even if you wrote
  the script yourself and know it is benign, CODEOWNERS will request
  `@frienzy514-png`'s review automatically. This is by design.

If the scan flags something you are confident is a false positive, say so in
the PR and tag a maintainer. Do not modify code to dodge the check.

The `pre-commit` hook also runs gitleaks against staged files to catch
secrets before they reach the remote. If it fires on a false positive, add
an allowlist entry in `.gitleaks.toml`. If a secret has already been
committed to history, rotate it immediately — removing it in a later commit
does not invalidate the secret.
