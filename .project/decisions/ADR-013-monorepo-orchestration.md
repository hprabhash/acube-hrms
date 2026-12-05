# ADR-013: Monorepo orchestration

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

The repository is a pnpm 11.25.0 workspace with Turborepo 2.11.13 (`apps/web`, `packages/ui`, `packages/eslint-config`, `packages/typescript-config`). `prompts/03` says to keep the workspace and package manager and add no new monorepo tool. The installed Turborepo can discover Go modules from a `go.work` file, but its documentation marks this **experimental** (`turbo/docs/guides/tools/go.mdx`).

## Options

1. **Keep pnpm and Turborepo.** Give `apps/api` a small `package.json` whose scripts call Go (`go build`, `go test`, `golangci-lint run`), so Turborepo runs Go tasks with its stable features.
2. **Keep pnpm and Turborepo with the experimental `experimentalGoWorkspaces` flag.**
3. **Add Nx, Bazel or a Makefile-driven build.**

## Decision

Option 1. Layout:

| Path                               | Contents                                                                                                          |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------- |
| `apps/web`                         | Next.js app (unchanged)                                                                                           |
| `apps/api`                         | Go module: `cmd/acube` (commands `api`, `worker`, `migrate`), `internal/`, and a `package.json` with task scripts |
| `openapi/`                         | OpenAPI 3.1 specification                                                                                         |
| `db/migrations/`                   | goose SQL migrations                                                                                              |
| `packages/api-client`              | Generated TypeScript client                                                                                       |
| `packages/ui`, `packages/*-config` | Unchanged                                                                                                         |

Turborepo task dependencies make `packages/api-client` build after the specification changes, and `apps/web` build after the client.

## Rationale

Uses only stable Turborepo features, keeps one command (`pnpm build`, `pnpm lint`, `pnpm test`) for the whole repository, and adds no tool.

## Consequences

- Go builds are cached by Turborepo through declared inputs (`**/*.go`, `go.mod`, `go.sum`).
- Developers need Go 1.27 installed. Go 1.27.4 is the current release on 2026-12-05 ([go.dev/dl](https://go.dev/dl/)); 1.26.11 is also supported.
- Turborepo configuration changes are made in Prompt 07, after reading the installed Turborepo documentation as `AGENTS.md` requires.

## Security

No effect beyond the dependencies each tool adds.

## Performance

Turborepo caching avoids rebuilding unchanged Go code.

## Revisit when

Turborepo's native Go support becomes stable.
