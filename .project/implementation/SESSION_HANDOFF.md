# Session handoff (living record)

Rewritten at the end of every unit and before any context limit, so a new session can resume from the repository alone. Earlier fixed handoffs (`HANDOFF_2026-12-12.md`) are kept as history. **Nothing here is a claim of production readiness or of legal or statutory compliance.**

## 1. Where the work is

- **Branch:** `security/threat-model`, local only. Every unit is a local commit with no attribution lines. Nothing is pushed, merged or deployed: the owner's directives forbid it without separate explicit permission.
- **HEAD:** the IMP-107 commit (tax declarations report and demo declarations); check with `git log --oneline -5`.
- **Working tree:** regenerated evidence PNGs under `.project/implementation/evidence/` are deliberately left uncommitted (layout runs re-render them). Never stage them with a unit.

## 2. How to resume

1. Read `AGENTS.md`, `.project/PROJECT_STATUS.md` (master status and the map of records), this file, and `IMPLEMENTATION_PROGRESS.md` (newest entries at the end).
2. Check `git status` and `git log --oneline -10` against section 1.
3. Take the first item of section 4 and work it as a unit: specification in `IMPLEMENTATION_DECISIONS.md` first (IMP-nnn), defaults in `.project/BUSINESS_RULE_DECISIONS.md`, RED tests, implementation, all gates, Codex review, records, local commit.

## 3. Gates (run one at a time; the machine has little memory)

From PowerShell, Git Bash by full path: `& "C:\Program Files\Git\bin\bash.exe" -lc "cd /c/Users/acube/Projects/acube-hrms && …"`.

| Gate | Command |
| --- | --- |
| Database | `bash db/scripts/test.sh` (`ACUBE_MIGRATE_TO=N` for the RED run), then `bash db/scripts/go-test-template.sh` after a migration |
| Contract | `bash openapi/scripts/bundle.sh`, `go generate ./internal/api/` in `apps/api`, `bash openapi/scripts/check.sh` |
| Go | `go test -tags integration -p 2 ./...` in `apps/api` (the whole suite, not one package) |
| Web | in `apps/web`: `npx vitest run`, `npx tsc --noEmit -p .`, `npm run lint` |
| Mock e2e | `npx playwright test e2e/payroll-pages.spec.ts e2e/payroll-setup-pages.spec.ts --workers=1` (or the module's specs) |
| Real API | `pnpm build` once, then with `E2E_SKIP_BUILD=1` run the spec files in three batches (`access activity assets attendance auth`; `employees invitation leave organisation payroll`; `projects reports security timesheets`) with `npx playwright test -c playwright.real-api.config.ts <files>`: 16 + 18 + 10 = 44 journeys. A single full run can be stopped for low memory |
| Data dictionary | after a migration: `bash db/scripts/generate-data-dictionary.sh` (then `--check`); generator tests `python -m unittest discover -s db/scripts -p "test_*.py"` |
| Review | `Get-Content prompt.txt -Raw \| codex exec -s read-only -C <repo> -` (independent); otherwise a labelled Claude self-review |

The catalogue fingerprint in `db/tests/10_platform_catalog.sql` changes with every new `app` function. Do not drop `acube_test_go_*` databases.

## 4. Next actions, in order

1. **Loans and advances screens and demo loans: IMP-109** (write the IMP-109 spec in IMPLEMENTATION_DECISIONS first).
   - **Design.** `DESIGN_SPEC_LOANS.md`, the extract of `Loans.dc.html`, at full fidelity. Use the API's figures (rule, quote, balances), never the design's.
   - **Employee view on `/loans`.**
     - Key figures, the two product cards and the calculator (`GET /me/loans/quote`).
     - The request modal (`POST /me/loans`), history with cancel, and "Good to know" (perquisite note from `rule.perquisiteThreshold`).
     - The gratuity panel from the gratuity engine, if its API exists; otherwise record what it needs.
   - **Payroll view.** Requests with approve and reject (with a reason), active loans with settle early, from `GET /payroll/loans`. For `payroll.salary.view` and `payroll.salary.manage`; the decisions for managers only, never their own.
   - **Demo loans.** In `seedDemoPayroll` through the API: an advance being recovered, a pending loan request and a closed advance, fictional.
   - **Tests.** Vitest RED first, mock e2e at three sizes in both themes, and a real-API check.
   - **Already built (IMP-108).** The API is `apps/api/internal/payroll/loans.go`; the contract is `openapi/src/paths/loans.yaml`.
2. Then the remaining modules (plan rows 16 to 20 in `PRODUCT_COMPLETION_PLAN.md`): reimbursements, exits and final settlement (blocked on HR-011), onboarding, announcements, help desk, the PM dashboard, the client directory, platform admin, Google sign-in and email delivery, document uploads (then tax proofs), shifts and absence rules, the 503 and offline pages, the performance review and the final handover reports.

Done in this session: IMP-093 (arrears), IMP-094 (mid-month revisions), IMP-095 (loss of pay from unpaid leave), IMP-096 (PAN and TDS without one), IMP-097 (gender and professional tax for women), IMP-098 (unlocking an approved run), IMP-099 (PT exemptions by age and class, Gujarat and West Bengal, statutory sources updated from the research), IMP-100 (payslip PDF), IMP-101 (stale-run warning), IMP-102 (payroll reports page), IMP-103 (gratuity liability), the BR-GRT-001 defaults (second research pass, official sources), IMP-104 (payroll demo data), IMP-105 (tax declarations API and database), IMP-106 (tax declaration screens), IMP-107 (declarations report and demo declarations) and IMP-108 (loans and advances: API, database and recovery in payroll runs). The statutory research of 2026-12-14 found no women's slab outside Maharashtra in primary sources. The data-dictionary generator was fixed (JSON extracts; policies, triggers, grants and functions added) and the dictionary regenerated at migration 00040. Absence from attendance stays manual until BR-ATT-001 (shifts and absence rules) is decided.

## 5. Open owner decisions

Every provisional default is a row in `.project/BUSINESS_RULE_DECISIONS.md` marked as a default under the owner's directive; each needs confirmation or correction by the owner or a CA before any compliance claim. Statutory figures and their sources: `PAYROLL_STATUTORY_SOURCES.md` and `STATUTORY_RESEARCH_2026-12-12.md`.
