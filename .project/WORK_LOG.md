# Work Log

## 2026-12-02: Repository discovery

- Created `feature/repository-discovery` from `develop` at `ff0c5e8`.
- Read the application, shared packages and configuration.
- Read the legacy SQL Server script and counted its tables, columns, constraints and procedures.
- Checked the design handoff against its screen mapping, and read the module, navigation, accessibility and implementation documents.
- Compared leave, attendance, timesheet and loan rules across the specs, prototype pages and prototype handbook.
- Ran `pnpm build`, `pnpm check-types` and `pnpm lint` without the cache. All passed.
- Ran `pnpm audit` and `pnpm outdated`. Changed nothing.
- Checked Next.js, Node.js, PostgreSQL and Go versions through web searches of official sources.
- Inspected the global `ecc-universal` package. Imported nothing.
- Wrote the discovery records in `.project/`.

Correction: an earlier check counted 14 stored procedures. The correct count is 17, because three are written with `CREATE` and `PROCEDURE` on separate lines.

## 2026-12-02 to 2026-12-05: Gate 1, tooling and remote

- Gate 1: upgraded Next.js to 16.4.6. Approved with documented security exceptions. See [security/2026-12-02-nextjs-remediation.md](security/2026-12-02-nextjs-remediation.md).
- Added `.gitattributes` for LF line endings.
- Configured the private GitHub remote and pushed `master` and `develop`.
- Engineering foundation: quality, TDD, UI and testing standards; project-local UI skills; ECC plugin (hooks off); Impeccable. Approved by the owner.

## 2026-12-05: Prompt 02, requirements and traceability

- Created `docs/requirements-traceability` from `develop`.
- Read Prompt 02, the approved supplement, the owner's Gate 2 instruction of 2026-12-02, the 15 module specs, navigation, validation, screen mapping, known gaps, the discovery records and Prompts 00, 06, 16 and 18.
- Wrote 162 requirements in `.project/REQUIREMENTS_TRACEABILITY.csv`, generated the PRD tables from the same data, and wrote the glossary, workflows, role and permission matrix and non-functional requirements in `docs/product/`.
- Renamed decision register entries with a `BR-` prefix, recorded the approved decisions in the approval log, and added 14 entries.
- Created the conflict register (X-01 to X-21), assumptions and open questions (including 18 statutory uncertainties), roadmap and module dependency map.
- A subagent wrote `LEGACY_MIGRATION_ASSESSMENT.md` from the legacy schema. Its key claims were spot-checked against the script.
- Updated project status, risk register and technology baseline.
- No code, migrations, API endpoints or dependencies were added.

## 2026-12-05: Gate 2 approved; Prompt 03, architecture

- The owner approved Gate 2 and the recommendations: platform-unique sign-in identifiers (BR-AUTH-004), Google linking only through invitation or signed-in session (BR-AUTH-003), the admin split (X-14), the release split (BR-SCOPE-001, X-22) and part of BR-SEC-001. Recorded in the approval log. Merged into `develop` and `master` and pushed (512cc30).
- Created `docs/architecture-adr` from `develop`.
- Checked current versions directly from go.dev, postgresql.org, GitHub releases and the npm registry.
- Wrote 13 ADRs, five architecture documents and the architecture baseline. Added BR-INFRA-001 (hosting), Q-27, and risks R-21 and R-22. Proposed the open BR-SEC-001 values in ADR-007.
- No code, dependencies, migrations, API endpoints or infrastructure were added.

## 2026-12-05: Architecture gate approved

- The owner accepted ADR-001 to ADR-013, approved the session and lockout values as configurable per-organization defaults (BR-SEC-001), set the employee ID format to `ATS-000001` (BR-HR-001, part), and will provide hosting (BR-INFRA-001) and the email account (mostly SES) later.
- Updated the ADRs, architecture documents, requirements (AUTH-008, AUTH-012, HR-002, HR-003), registers and status.

## 2026-12-05: Prompt 04, database and migrations

- The owner asked for no Docker and PostgreSQL 19 on the local machine. Installed PostgreSQL 19.0 from the EDB Windows zip (SHA-256 checked) into the user profile, listening on localhost:54329 only. Recorded as ADR-003 and ADR-012 amendments.
- Wrote the database tests first and showed them failing on an empty database, then wrote 7 goose migrations (38 tables, row-level security, composite tenant keys, definer lookups, employee ID function) and 85 sqlc queries.
- All database tests, the sqlc type check and the tenant-filter check pass. Query plans captured on synthetic volume.
- Wrote the ERD, data dictionary (generated), legacy mapping, migration strategy and database review.
- Committed on `db/schema-migrations` after the owner's approval; not merged.
- Owner decisions: project statuses `active`, `on_hold`, `closed`; new projects default to `billable = false`; per-assignment billability with effective-dated hourly rates and permission-restricted income (BR-PRJ-001). Added `project_assignment_rates`, test 06, billing queries, and requirements PRJ-007 and PRJ-008.
- The owner approved committing Prompt 04 and pushing only `db/schema-migrations`, without merging.

## 2026-12-05: Risk register correction (owner approved)

- Removed a malformed row (a stray regex backreference, backslash-1, in place of a table row) from `.project/RISK_REGISTER.md`, line 26, between R-19 and R-20. A faulty regex replacement added it in commit `ed884db` (Prompt 03). No risk entry was lost: R-19 and R-20 match their earlier text.

## 2026-12-05 to 2026-12-06: Prompt 05 API-first OpenAPI (owner approved the scope)

- Merged Prompt 04 into `develop` (`cdad490`) and pushed `develop`; `master` unchanged. Created `api/openapi-contract`.
- Verified tool versions against ADR-006. Found that `openapi-typescript` 7.13.0 cannot run on TypeScript 7; the owner approved pinning TypeScript 5.9.3 in `@acube/api-client` only, with isolation checks.
- Test first: wrote the contract checks (21 ACUBE rules with a self-test fixture, TypeScript isolation, reproducible bundle, generated-type check, Go generation, breaking changes) and showed them failing with no contract; proved the isolation check fails on a leak.
- Proved oapi-codegen v2.9.0 on an OpenAPI 3.1 test spec in a temporary Go module before writing the contract.
- Wrote the contract (95 operations), the example register and the API documents. The TypeScript 7 usage check found that the generator made defaulted request fields required; fixed with `defaultNonNullable: false`.
- Verified the client in a temporary Next.js page (type check and production build), then removed it; `apps/web` and the lockfile are unchanged.
- The owner approved the contract and asked to commit and push `api/openapi-contract`; not merged.

## 2026-12-06: Billing permission defaults confirmed (owner approved)

- Recorded the owner's approval of the default billing grants (BR-PRJ-001): `finance_viewer` views, `org_admin` views and manages; organizations can change them and authorization uses permission codes. Updated the decision register, role matrix, API README, data dictionary, database and API reviews, and added the Prompt 07 obligations to the roadmap.
