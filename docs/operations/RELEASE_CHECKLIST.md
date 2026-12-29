# Release checklist, first production release

**Status, 2026-12-29:** prepared, not released. Nothing here has been merged to `develop`, deployed, or bought. Each step marked **Owner** needs the owner's explicit go-ahead at the time.

Tick a line only when it was done, with the commit and the date beside it.

## 1. The release candidate

- [ ] The branch `security/threat-model` has every GitHub check green at the commit to be released (pull request 1, to `develop`).
- [x] The Windows picture baselines (`apps/web/e2e/visual.spec.ts`) are retaken for the screens the design session changed, and each picture was looked at (2026-12-29). They are compared on Windows only, so GitHub does not cover them.
- [x] The response to a click is measured again on the production build (2026-12-29): 80 ms at most on four key pages, desktop and phone (limit 200 ms); pages show within 1.2 s (limit 2.5 s). Server time is not in these figures.
- [x] The browser journeys against the real API, desktop and phone (2026-12-29): all 128 pass. They ran in batches, desktop partly before and phone wholly after the last fix (IMP-430); GitHub does not run them.
- [ ] **Owner:** merge pull request 1 into `develop`.
- [ ] **Owner:** a release branch or tag from `develop`, and the merge to `master`.

## 2. Decisions and sign-offs only people can give

Without these the product must not run a real payroll or hold real people's data.

- [ ] **Payroll adviser or CA:** the statutory values (PF, ESI, professional tax, labour welfare fund, gratuity, bonus, income tax, due dates) in Payroll › Statutory rules, each confirmed and locked there, and a set of sample payslips and one full-and-final settlement checked by hand. The product claims no compliance until then.
- [ ] **Legal adviser:** the privacy notice (it still has parts in square brackets), the acceptable use policy (empty), data retention periods, the Aadhaar notice.
- [ ] **Owner:** leave policy, holiday lists for each branch, notice periods and the other settings marked Provisional.

## 3. The public repository

The repository is public since 2026-12-29. No password, key or `.env` file was found in it or its history, and the secret scan runs on every push. Still open to anyone:

- the threat model and the security findings (`docs/security/`, `.project/security/`), the known limitations, and the internal decision records;
- the demo accounts, which exist only in a local demo;
- the name and work email on each commit.

- [ ] **Owner:** keep it public, or make it private again before real use.
- [ ] **Owner:** if it stays public: turn on GitHub secret scanning, push protection and Dependabot, protect `master` and `develop` (reviews and green checks required), and choose a licence. Without one, others may read the code but have no right to use it.

## 4. Hosting (docs/operations/AWS_DEPLOYMENT_RUNBOOK.md)

- [ ] **Owner:** AWS account with MFA, the monthly budget (AWS_COST_ESTIMATE.md), and the domain name.
- [ ] Terraform checked (`fmt`, `validate`, a policy scan) and the four images built and scanned. Neither has run yet: they need the Terraform command and Docker.
- [ ] PostgreSQL 19 offered by RDS in Mumbai; otherwise every database and Go test run on PostgreSQL 18 first.
- [ ] Staging applied, with fresh keys and passwords that were never used locally.
- [ ] The email domain set up (DKIM, SPF, DMARC) and SES out of its sandbox.
- [ ] On staging: file upload with the real virus scanner, a real email, the password-hash speed (about 100 ms), and Google sign-in or biometric devices if wanted.
- [ ] A backup restored to a new database, with the time taken recorded (target 4 hours).
- [ ] **Owner:** production applied, after staging is accepted.

## 5. Going live

- [ ] The first company and its administrators created in the platform console, with two-step sign-in on. No demo data and no demo account.
- [ ] Employees, bank accounts, salaries, opening leave balances and year-to-date pay imported, each checked in the import's preview first.
- [ ] One payroll month run beside the present system, and every difference explained, before payslips from ACUBE are used.

## 6. Going back

- [ ] The previous image tag is known. Redeploying it is the rollback: migrations only add, so the previous version works on the newer database.

## Open technical items to weigh before going live

- KL-182: one group of the database attack script stops early at the latest migration. The database tests that cover the same rules pass.
- A second reviewer (Codex) can read the changes from 2027-01-11, when its usage limit resets. The changes since then have not had that review.
- Every other known limit: `.project/implementation/KNOWN_LIMITATIONS.md`.
