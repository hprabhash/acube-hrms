# ADR-005: Database migrations

- **Date:** 2026-12-05
- **Status:** Proposed (Prompt 03, awaiting the project owner's approval at the architecture gate)
- **Deciders:** Project owner

## Context

The schema must be reproducible, reviewed and applied the same way in every environment. Production migrations need explicit authorisation (`prompts/00`). Rollouts should not need downtime.

## Options

1. **goose v3** (`pressly/goose`, v3.30.2, 2026-11-25): plain SQL files, also usable as a Go library with embedded files.
2. **golang-migrate**: plain SQL, separate up and down files.
3. **Atlas**: declarative schema with planned diffs. Some features need a paid tier.
4. **tern**, from the pgx author.

## Decision

Option 1, goose with SQL files in `db/migrations/`, numbered sequentially. Migrations run as a separate step (`api migrate`), never automatically when the API starts in production.

## Rationale

Plain SQL that reviewers can read, one tool for local, CI and production, and the same files feed sqlc (ADR-004).

## Consequences

- **Expand and contract:** a release first adds new structures, deploys code that uses both, then removes the old ones in a later release. A migration never breaks the running version.
- Down migrations are written for development, but production rollback means rolling forward with a fix or restoring from backup. The runbook (`prompts/13`) covers this.
- CI applies every migration to an empty database and checks that sqlc output is current.

## Security

The migration role owns the schema; the application role cannot run DDL. Row-level security policies are created in migrations and tested.

## Performance

Long-running changes (index creation on large tables) use `CREATE INDEX CONCURRENTLY` in their own non-transactional migration.

## Revisit when

Declarative schema management becomes worth the switch, or goose is no longer maintained.
