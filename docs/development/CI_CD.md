# CI/CD

- **Status:** CI workflows written and checked locally (P12, 2026-12-10). **Neither workflow has run on GitHub yet**: nothing has been pushed (KL-33). Deployment is Prompt 13 and needs the owner's environments.
- **Related:** [Test strategy](../testing/TEST_STRATEGY.md), [Security controls §12](../security/SECURITY_CONTROLS.md), `.github/workflows/ci.yml`, `.github/workflows/security.yml`

## Branches and flow

The repository's conventions are kept: `master` is production and `develop` is integration. Neither is renamed. The proposed flow:

1. A feature branch per phase or slice, with a pull request into `develop`.
2. `develop` deploys to staging once Prompt 13 creates it.
3. A release pull request from `develop` into `master`.
4. `master` deploys to production only through a protected environment with the owner's approval.

Each image is built once and the same artifact is promoted (Prompt 13). No workflow deploys anything today, and no pull request can ever deploy.

Branch protection could not be inspected: the GitHub CLI on this machine is signed in to a different account from the private repository's owner, and the API answers 404. The protection rules below are recommendations for the owner to apply.

## Workflows

| Workflow | Triggers | Jobs |
| --- | --- | --- |
| `ci.yml` | Pull requests; pushes to `develop` and `master`; weekly; manual | `changes`, `web`, `go`, `database`, `contract`, `e2e`, `gate` |
| `security.yml` | The same, with its own weekly slot | `secrets` (gitleaks), `dependencies` (OSV-Scanner), `sast` (Semgrep), `go` (govulncheck) |

### `ci.yml` jobs

| Job | Runs when | What it does |
| --- | --- | --- |
| `changes` | Always | Compares a pull request with its base and decides which areas changed. Pushes, scheduled and manual runs run everything. Changes to workflows, `pnpm-lock.yaml`, `pnpm-workspace.yaml`, `.npmrc`, the root `package.json`, `turbo.json`, `scripts/` or the shared TypeScript and ESLint configs run everything |
| `web` | Web or API client changed | `pnpm install --frozen-lockfile`, lint, type checks, Vitest |
| `go` | Go or database changed | gofmt, vet (both build tags), tests, **race detector** (Linux has cgo; KL-29), build |
| `database` | Database or Go changed | Installs PostgreSQL 19 from PGDG, starts a throwaway cluster on `localhost:54329` under `RUNNER_TEMP`, then: guard self-test, `db/scripts/test.sh`, the three static SQL checks, sqlc, the Go template and Go integration tests with the race detector |
| `contract` | OpenAPI or API client changed | `openapi/scripts/check.sh`, including the breaking-change check against the pull request's base branch |
| `e2e` | Web changed | Production build, Playwright Chromium, the browser suite; report, traces and videos uploaded on failure (14 days) |
| `gate` | Always | Fails unless every job above succeeded or was skipped as unchanged |

The database job keeps every guard check (KL-31). On a GitHub-hosted runner both guards expect the fixed directory `/home/runner/work/_temp/acube-hrms/pgdata19`, which the job itself initialises. That needs no `LOCALAPPDATA`, plus `GITHUB_ACTIONS` exactly `true`, `RUNNER_ENVIRONMENT` exactly `github-hosted`, and `RUNNER_TEMP` exactly `/home/runner/work/_temp`. No variable chooses the path, so a self-hosted runner or a developer machine that sets these variables is refused (CX-P12-1). The server must still report a loopback address, version 19 or later and that directory. A service container would report a non-loopback address, which is why the job installs PostgreSQL natively, matching the owner's 2026-12-05 decision.

## Required checks (recommendation)

Make these two required on `develop` and `master`:

- `CI gate`: one check that covers every quality job. A job skipped because its area did not change counts as passed for required checks, so individual jobs should not be made required.
- The four `security` jobs.

Also recommended for both branches:

- Require pull requests, at least one approving review, and up-to-date branches.
- Block force-pushes and deletion.
- `master`: allow merges only from release pull requests.

## Workflow security review (2026-12-10)

| Check | `ci.yml` | `security.yml` |
| --- | --- | --- |
| Actions pinned to full commit SHAs | Yes, 16 references (checkout v7.0.1, setup-go v7.1.0, setup-node v7.2.0, pnpm/action-setup v6.1.1, upload-artifact v7.0.2, verified against upstream releases) | Yes, plus images by digest |
| Token permissions | `contents: read` only | `contents: read` only |
| Checkout keeps the token | No (`persist-credentials: false` everywhere) | No |
| Secrets used | None, so fork pull requests get nothing extra | None |
| `pull_request_target` or other privileged triggers | None | None |
| Untrusted input in `run:` | None interpolated; the base SHA and event name are passed through `env` | None |
| Deployment or cloud access | None | None |
| Frozen installs and lockfile caches | `pnpm install --frozen-lockfile`; caches keyed on `pnpm-lock.yaml` and `go.sum` | — |
| Concurrency | Cancels superseded runs per ref | Same |
| Timeouts | Every job | Every job |
| Database credentials | A random superuser password per run, masked, kept only in the runner's `~/.pgpass` for that run | — |

Not yet done (Prompt 13 or later): SBOM and provenance for built artifacts, image scanning, deployment environments and their protection rules.

Not run: actionlint. Running it locally was refused by this session's permission settings; the workflows were checked by parsing them and by a pinning and permissions script instead. Run `actionlint .github/workflows/*.yml` before the first push.

## Running the same checks locally

`bash scripts/quality.sh fast` runs the `web` and `go` checks except the race detector. `bash scripts/quality.sh pr` adds the database, contract, build and browser checks. `docs/testing/TEST_DATA.md` lists the prerequisites.
