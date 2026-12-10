# Conflicts, missing specifications and unresolved decisions: design handoff 2026-12-08

- **Date:** 2026-12-08. **Status:** open. Nothing here is resolved.
- **Rule:** neither source was changed. Where the handoff disagrees with an approved business or security decision, the decision and design v16 (`docs/security/TENANT_CONTEXT_DESIGN.md`) govern until the owner decides otherwise. Sample values in the handoff are not rules (`KNOWN-GAPS.md` C7).
- Each conflict has an ID in [`.project/CONFLICT_REGISTER.md`](../CONFLICT_REGISTER.md), "Design handoff 2026-12-08".

## 1. Conflicts with approved decisions (blocking for the affected screens)

| ID | Screen | Handoff says | Approved source says | Needed |
| --- | --- | --- | --- | --- |
| X-23 | 02-04, 15-02 ("View as" support view) | A super admin opens any tenant in a support view, with a banner and an Exit button (`organization.md`, `settings-and-admin.md`) | D2 and design v16 11.3: the platform role has no tenant table privileges, and platform functions return no tenant personal data; PRD PLAT-006 ("without tenant personal data"); X-14 (platform and organization administrators separate) | Owner decision. Until then, not implementable. Any future support access would need its own design: consent, time limit, audit in both logs, and no write access |
| X-24 | 02-05 Companies · billing | Plans, seats, monthly amount, billing cycle, **payment method**, invoices (download), and billing states Trial, Paid up, Overdue, Lapsed | BR-PLAT-001 (trial length, licence limits, behaviour at the limit or on suspension) is unassigned. Tenant billing, invoicing and payment collection are in no approved rule, PRD requirement or contract operation. Storing payment methods would bring card-industry obligations | Business decision on SaaS billing; contract operations; payment-provider choice. What a Lapsed or Overdue state does is undecided, and is not the same as `suspended` |
| X-25 | 02-06 Companies · branding | Per-tenant logo, primary colour swatches and a **sign-in page preview** | Sign-in identifies the company only from the account (BR-AUTH-001, BR-AUTH-002; no access by domain). A tenant-branded sign-in page needs the tenant before sign-in, by subdomain, link or lookup, which can reveal which companies exist. Custom primary colours must still meet WCAG 2.2 AA contrast with the semantic tokens in both themes | Business decision on tenant discovery before sign-in, or limit branding to pages after sign-in; contrast rule for custom colours; contract operations |
| X-26 | 16-03 Account activation (new joiner) | (a) A 6-digit code sent to the **personal email on the offer letter**, valid for 10 minutes; then (b) password for the work email, (c) personal details, (d) **PAN, Aadhaar, UAN and bank account**, (e) four documents; "Save and finish later"; a public page showing joining date, manager, buddy, HR contact and a holidays dialog for all branches | Design v16 11.2 and 11.12 C, D: an invitation is a single-use token, delivered only through the encrypted outbox to the account's own email; acceptance is one transaction that sets the credential (password, or Google under BR-AUTH-003) and activates the account. Contract `inspectInvitation` and `acceptInvitation` take the token and the new password only. The invitation lifetime (`invitation_max_seconds`) is not decided; "10 minutes" is a sample. No personal-email field exists. BR-DATA-002 (Aadhaar storage) is unassigned; bank details are a sensitive code (`employees.bank.manage`), and self-entry before activation is not approved. Privileged invitees must enrol two-step (BR-SEC-001), which the flow does not show. `KNOWN-GAPS.md` C8 says the flow must be confirmed against the API before build | Owner decisions: which channel verifies the invitee; whether profile, bank, ID and document steps belong before or after activation (and under which permission); BR-DATA-002; Google acceptance; two-step enrolment in the flow; which data the pre-activation page may show. Contract changes after that |
| X-27 | 05-04 IT approvals, 11-05 Asset requests (IT admin) | IT queue for asset, **software access** and purchase requests; approval trail manager → IT → finance; budget and policy alerts; bulk approve and reject | No approved rule for asset, software or purchase approval chains, budgets or policy exceptions (assets module; PRD AST requirements are "Proposed"). The contract's approvals are generic (`requestType`). "Access requests" must never grant application permissions: that is only through 11.5 to 11.12 (delegation and approval) | Business rules for the IT approval chains; a statement that "software access" means external software, not ACUBE roles; contract request types |

## 2. Design inconsistencies inside the handoff

| ID | Subject | Statements | Recommendation |
| --- | --- | --- | --- |
| X-28 | Routes | `screen-to-feature-mapping.csv`: 08-11 `/me/payroll` but 08-14 `/payroll?tab=ytd`; 09-01 `/me/payroll` but 09-04 `/payroll?tab=proofs` | Confirm one employee payroll route with design; the mapping says routes are suggestions. **Resolved (owner decision, 2026-12-08):** `/me/payroll`, `/me/projects` |
| X-29 | Type scale | §27 page title 24px weight **650** (`typography.md`: 600; X-19 already open); §28 stat value **19px** (`typography.md` KPI: 20–24px); §28 sub-line **11.5px** and §30 caption **12.5px** (`typography.md`: never below 12px for text people read; scale steps 12 and 13) | Use `typography.md`; confirm with design |
| X-30 | Theme tokens | §22 sidebar hover: the icon tile "becomes a white card"; selected: "white icon". Implementation rule: all colours come from tokens, and the dark theme is neutral near-black | Map to tokens (for example `--ac-card` and `--ac-primary-fg`); confirm the dark-theme look |
| X-31 | Component catalogue | `component-catalog.pdf` still shows the 2026-12-02 set; §22 and §27–34 exist only in `component-specifications.md` | Treat `component-specifications.md` as authoritative (the handoff says so) |
| X-32 | Sample values (`KNOWN-GAPS.md` C7) | Personal-loan terms (₹3,00,000 limit; interest-free to ₹20,000, then 6% p.a.), a 40% net-pay guideline, a ₹38,000 laptop repair budget, leave totals 18 / 8 / 8 | Not rules. Loans, leave and payroll stay blocked until their rules are approved |

## 3. Carried over from earlier material (relevant to Prompt 07)

| ID | Subject | Statements |
| --- | --- | --- |
| X-33 | Password reset channel | 16-02 and PRD AUTH-009 show "forgot → one-time code → reset". Contract `confirmPasswordReset` and design v16 11.6 use a single-use emailed token, and reset is refused for any account that is not active. Not new in this handoff, but it has to be reconciled before the 16-02 build |
| — | X-12, X-14, X-19, X-20, X-21 | Still open; the handoff did not change them. X-14 also covers 15-03 (the tenant audit log shown to "Super admin") and 04-01 |

## 4. Missing specifications

The handoff has no design for any of these. Each is approved in design v16, or pending in Stage D, and each needs screens before Prompt 07 front-end work:

| Area (design v16) | Missing screens and states |
| --- | --- |
| Delegation (11.5, 11.9, 11.14) | `use` and `may_assign` per code; branch-scoped grants; why a role cannot be assigned (D-1, D-12); self-change refused (D-2); last admin-equivalent user refused (D-3). 04-01 shows only a module-by-action matrix |
| Sensitive and admin-equivalent approval (11.7, 11.12) | A grant that becomes **pending**; the approver queue; approve, reject (reason) and cancel; invalidated and stale-version states; single-admin company "waiting for a second administrator" |
| Role-change requests (11.12 B) | The role editor, a pending change, approval |
| Account recovery approval (11.13, 11.16) | Requests for reactivate, change email, reset authenticator, unlink Google and clear protection; target digest mismatch; recovery history shown to approvers |
| Restricted actors and containment (11.17) | Refusal states for restricted actors; containment requests; company suspension request (tenant side); target never shown the request |
| Recovery clearance (11.17) | Step A notice; Step B email confirmation, or email change with re-authentication; attempt expiry and cancellation; restart after suspension |
| Second administrator (11.11) | Tenant request and cancel; platform list and fulfilment; acceptance outcomes; expired, voided and repeated cycles |
| First-admin re-issue (11.10) | Platform action and its refusal states |
| Platform suspension requests (11.17) | Platform list (company, reason code, time and status only), action and dismiss |
| Invitations (11.12 C) | Re-issue, revoke and expired states for administrators; bootstrap invitations excluded |
| Platform administrator sign-in | The enrolment-token flow for platform two-step (11.6); 16-01 and 16-02 show only tenant sign-in |
| Settings (15-01) | The 2026-12-08 spec no longer lists the sections. The earlier list placed 2-step, session timeout, password policy and an IP allow-list under Security; it is now unclear which section holds the BR-SEC-001 settings, and an IP allow-list is not an approved rule |
| Notifications | Security notification types (Stage D proposal, awaiting approval) are not in `06-modules/notifications.md` |

### 4a. Candidate r1 coverage (2026-12-08)

The candidate (`docs/reference/design-2026-12-08-candidate/`, not approved) designs these areas. See its `06-modules/security-and-access.md`.

| Area | Candidate r1 |
| --- | --- |
| Delegation | Designed: 04-01-c1, 04-02-c1, 04-03-c1 |
| Sensitive and admin-equivalent approval | Designed: 04-03-c1, 04-04-c1 |
| Role-change requests | Request and approval states designed (04-01-c1, 04-04-c1). **The role editor is not designed**, and no role-editing permission code exists |
| Account recovery approval | Designed: 04-05-c1. Permission codes undecided |
| Restricted actors and containment | Designed: 04-05-c1, 04-07-c1, 02-07-c1 |
| Recovery clearance | Designed: 01-10-c1 |
| Second administrator | Designed: 04-06-c1, 02-07-c1 |
| First-admin re-issue | Designed: 02-08-c1 |
| Platform suspension requests | Designed: 02-07-c1 |
| Invitations | Acceptance and expiry designed (16-03-c1). **Administrator re-issue and revoke of ordinary invitations are not designed** |
| Platform administrator sign-in | **Not designed** (outside the 17 workflows requested) |
| Settings (15-01) | **Not designed**; section placement still unclear |
| Notifications | Designed (01-05-c1); security types still pending the Stage D proposal |

## 5. Unresolved decisions this handoff depends on

BR-PLAT-001; BR-DATA-002; tenant billing (new); tenant discovery before sign-in (new); support access (new); invitation verification channel and activation steps (new); IT approval chains (new); D21 `invitation_max_seconds` and `email_verification_seconds`; the Stage D audit-name, notification and refusal proposal (`.project/security/PROMPT06_STAGE_D_NAMING_PROPOSAL.md`); every payroll, leave, loan and statutory rule (payroll stays blocked).
