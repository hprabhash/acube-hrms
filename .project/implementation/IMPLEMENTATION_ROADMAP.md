# Implementation roadmap

- **Started:** 2026-12-09, under the owner's implementation instruction (IMP-001 in `IMPLEMENTATION_DECISIONS.md`).
- **Source of truth for phases:** `.project/ROADMAP.md` (approved Gate 2 baseline), `prompts/00`–`18`, ROADMAP §4 obligations, `.project/security/PROMPT06_IMPLEMENTATION_EXECUTION_PLAN.md`, frozen v16 and r5. This file adds no product scope.
- **Status values:** Not started · In progress · Implemented · Tested · Independently reviewed · Verified · Ready for manual testing · Blocked · Deferred with reason.

## 0. Baseline (2026-12-09)

Full report: `BASELINE_REPORT.md`. Summary:

- Branch `security/threat-model`, HEAD `991cd9e` (Prompt 05 merged). Prompt 06 Stages A–C (migration 00008, tests 07–17, security documents) exist **uncommitted**.
- Database: migrations 00001–00008. `db/scripts/test.sh`: ALL DATABASE TESTS PASSED (up/down/up, 17 test files, two-connection checks, 100-way concurrency).
- Static checks pass: tenant-filter (50 queries), audit names, permission codes (30), contract checks including breaking-change check against `origin/develop`.
- **No Go backend exists.** `apps/` holds only `web`, a Next.js 16.4.6 scaffold with no tests. No CI workflows exist (`.github/workflows` is empty).

## 1. Phases in execution order

| # | Phase | Source | Depends on | Status |
| --- | --- | --- | --- | --- |
| R0 | Baseline and records | IMP-001 | — | Implemented |
| P06-D | Migration 00009: delegation, approval, recovery, clearance, suspension; Stage D E8–E10 database parts | v16 §11.5–11.17, §14; r5; execution plan §4–5 | 00008 | Implemented and independently reviewed; E10 Blocked (KL-25) |
| P06-E | Remaining Prompt 06 documents: threat-model and controls sections, `INCIDENT_RESPONSE.md`, `security.yml`, `.env.example`, ADR-007, risk register | execution plan §10 | P06-D | Implemented and independently reviewed (IMP-029); scanners not yet run (KL-26) |
| P17 | Provider contracts and fakes: identity (OIDC), email, storage, queue | `prompts/17` | ADR set | Contracts, suites, fakes and the local storage adapter implemented and independently reviewed (IMP-030, CX-P17-1); vendor adapters deferred (KL-28) |
| P10/18 | Test infrastructure: Go DB integration harness, frontend unit/component tests, Playwright | `prompts/10`, `prompts/18`, `docs/testing/TEST_STRATEGY.md` | — | Implemented and independently reviewed (IMP-031, CX-P1018-1/2); journeys follow their slices |
| P12 | CI on GitHub Actions running the quality gates | `prompts/12` | P10/18 | Implemented and independently reviewed (IMP-032, CX-P12-1/2); not run on GitHub (KL-33) |
| P07-F | Go backend foundation: module layout, config, pgx pool with `bind_session`-first access and `DISCARD ALL`, identity-package signer and static analyser, HTTP server, problem+json, validation boundary (r5 §C.2a), CSRF, rate-limit mechanism, contract-generated types | `prompts/07`; ROADMAP §4 items 1–4, 9; r5 §G.6 prerequisites | P06-D, P17, P10/18 | **Done locally** (IMP-033 to IMP-040; Codex CX-P07F-1 fixed, CX-P07F-2 clean). Not run in CI (KL-33); sign-in blocked on D21 P2; no rate limit enforced until D7 values |
| P08-F | Next.js foundation: app shell, auth flows, English/Tamil, light/dark, design-system wiring | `prompts/08`; frontend standard; candidate r1 design | P07-F (API) | **In progress**: W1 (design-system wiring and shell) done locally (IMP-042; Codex CX-P08F-1); approved by the owner on 2026-12-10 (IMP-043) |
| P09 | Jobs and notifications: outbox mailer, purges, lazy expiries | `prompts/09`; v16 §13 | P07-F | Implemented 2026-12-10 (IMP-046): River schema, worker, job tokens, purges, mailer, reset request; review: see CODE_REVIEW_LOG |
| S1–S8, S11, S14 | Module slices (platform foundation, identity, roles, shell/notifications/audit, organization, employees, approval engine, holidays, projects, email and reports) | ROADMAP §2 | P07-F, P08-F | Not started |
| S21, S22 | Post-MVP slices without blocking rules (org chart, planner, announcements, saved reports; help desk, appraisals) | ROADMAP §2 | Slices above | Not started; S22 learning part blocked by BR-LRN-001 |
| S9, S10, S12, S13, S15–S20 | Attendance, leave, timesheets, assets, payroll family, tax, loans, reimbursements, exits, legacy migration | ROADMAP §2 | Open BR-* decisions | **Blocked** (IMP-007) |
| P11 | Performance and database tuning | `prompts/11` | First slices | Not started |
| P13 | Deployment and rollback (documentation and local rehearsal only) | `prompts/13` | Owner authorization for any real environment | Not started; production work blocked by design |
| P14 | Documentation and help | `prompts/14` | Continuous | Not started |
| P15 | Release readiness checklist | `prompts/15` | MVP slices | Not started |
| AUD | Final comprehensive audit | IMP-001 §14 | All | Not started |

## 2. P06-D units (migration 00009)

Each unit is test-first: attack and pgTAP tests written and seen failing against version 8, then implemented, then the full suite rerun.

| Unit | Scope | v16 / r5 | Status |
| --- | --- | --- | --- |
| D1 | Catalogue: `role_permissions.grant_kind` and `scope` (PK widened, FK to `app.permission_codes`), index; `user_roles.granted_by`, `granted_at` and the null-only-in-`platform_create_tenant` trigger; `roles.permission_version`; `app.is_admin_equivalent`, `app.current_user_may_assign`; `use`-only readers; `check-queries.mjs` rule; sqlc direct writes and runtime write grants already absent (00008) | §11.5, §11.12 | Independently reviewed |
| D2 | `app.action_outcome`; refusal recording (`user.action_refused`, `security.action_refused`); `admin_revoke_user_role`, `admin_set_user_status`, dominance in `admin_revoke_user_sessions`; D-2, D-3, D-5, D-6 (IMP-010, IMP-011) | §11.5, §11.8; r5 Part F | Independently reviewed |
| D3 | `admin_grant_user_role` (D-1, D-12) with `app.approval_required` and sensitive-role approval: `role_grant_requests`, approve/reject/cancel | §11.7, §11.9, §11.12 A | Independently reviewed |
| D4 | Role editing (E8): `role_change_requests`, request/approve/reject/cancel, `permission_version` binding, stale-approval safety net | §11.12; r5 Part A | Independently reviewed |
| D5 | Invitations (E9): `admin_revoke_invitation`, open-invitation partial unique index, invitation creation and re-issue, acceptance re-checks (D-4, D-9, §11.12 D) | §11.10, §11.12; r5 Part B | Independently reviewed |
| D6 | Company creation and bootstrap: `platform_create_tenant`, `app.default_roles`, first admin, re-issue, second-admin requests | §11.10, §11.11 | Independently reviewed |
| D7 | Recovery and containment: `account_action_requests`, `recovery_restrictions`, `authentication_events`, clearance attempts, email verification, containment with U-18 decisions | §11.13–11.17; IMP-002 | Independently reviewed (IMP-020–IMP-025) |
| D8 | Company suspension requests and platform actions | §11.17 | Independently reviewed (IMP-026, IMP-027) |
| D9 | E10 platform enrolment changes; Stage D audit catalogue; notification and outbox writers | r5 Parts C–E | Catalogue: independently reviewed (IMP-028); E10: **Blocked** on P3 (KL-25) |

## 3. Completion gate (every phase)

IMP-001 §13: requirements implemented; backend and frontend TDD tests pass; integration, E2E, security and negative tests pass; static analysis and formatting pass; contracts and migrations consistent; no open Critical or High finding; review findings resolved or documented; records updated.
