# Baseline report — 2026-12-09

Taken before any implementation under IMP-001. Read-only inspection plus the existing test commands.

## Repository

- Branch `security/threat-model`; HEAD `991cd9e` "merge: API-first OpenAPI contract (Prompt 05)"; 0 stashes.
- Other local branches exist for earlier prompts; `master` and `develop` untouched.
- Working tree: 38 modified tracked files and 41 untracked paths, all pre-existing Prompt 06 work and documents (migration 00008, tests 07–17, security documents, design references, r1–r5 proposals, owner review package). **Not committed; preserved as is.**

## Toolchain

Go 1.27.4; Node 26.13.1; pnpm 11.25.0; PostgreSQL 19 local server on port 54329 (running; `docs/development/LOCAL_DATABASE.md`); Docker installed but not used (owner decision 2026-12-05: no Docker for development).

## Implemented today

| Area | State | Evidence |
| --- | --- | --- |
| Database schema | Migrations 00001–00008 | `db/migrations/` |
| Database security layer (Prompt 06 Stages A–C) | 00008: tenant binding, assertions, credentials, auth and platform functions (~90 functions); Gate 1 closed by the owner 2026-12-07 | execution plan §11; `SECURITY_FINDINGS.md` |
| Database tests | 17 files plus two-connection and concurrency checks | `db/scripts/test.sh` → `ALL DATABASE TESTS PASSED` (2026-12-09) |
| Static checks | tenant filter, audit names, permission codes | all PASS (2026-12-09) |
| API contract | OpenAPI 3.1, generated TypeScript client, contract checks | `bash openapi/scripts/check.sh` → `ALL CONTRACT CHECKS PASSED` |
| Go backend | **None** | `apps/` has only `web` |
| Frontend | Next.js 16.4.6 scaffold (`layout.tsx`, `page.tsx`); `@acube/ui` package; **no tests** | `apps/web` |
| CI | **None** | `.github/workflows` empty |

## Not implemented (documented scope)

- Migration 00009 (v16 §11.5–11.17, r5 Stage D) — next phase.
- Prompt 07 Go backend and every ROADMAP §4 obligation.
- Prompt 08 frontend workflows, Prompt 09 jobs, Prompt 10/18 test suites, Prompt 12 CI, Prompts 11, 13–15.
- All 22 module slices.

## Known debt and conflicts found

1. Prompt 06 work is uncommitted (IMP-008).
2. r5 §G.9 lists U-11 as affecting "C2", which does not exist; r5's C5 row lists U-11 (recorded in the owner review package).
3. ROADMAP §4 item 4 requires the mailer to deliver **reset** tokens, while r5 §E.3 / U-14 says no password-reset outbox kind is in the approved list. To be resolved by an addendum when the outbox unit is built.
4. ROADMAP §1 shows Prompt 06 as "Not started", although Stages A–C are implemented; the status line will be corrected in the progress record rather than in the approved ROADMAP.
5. Several Prompt 07 contract operations (ROADMAP §4 item 5 and 7) do not exist in `openapi/` yet.

## Blocked by open business rules

Slices 9, 10, 12, 13, 15–20 (IMP-007).
