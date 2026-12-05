# Entity Relationship Diagram

- **Date:** 2026-12-05
- **Status:** For review (Prompt 04)
- **Built:** the foundation tables in `db/migrations` (versions 1 to 7), 39 tables. Column detail is in [DATA_DICTIONARY.md](DATA_DICTIONARY.md).
- **Planned, not built:** modules whose business rules are not approved (section 3).

Every tenant table carries `tenant_id`, and every relationship between tenant tables is a composite foreign key on `(tenant_id, …)`, so a row can never point into another tenant (ADR-008). The `tenant_id` edges are left out of the diagrams below to keep them readable.

## 1. Platform, identity and access

```mermaid
erDiagram
  tenants ||--|| organization_settings : "has"
  tenants ||--|| employee_id_sequences : "has"
  tenants ||--o{ users : "owns"
  platform_users ||--o{ platform_sessions : "signs in with"
  platform_users ||--o{ platform_audit_events : "acts in"
  users ||--o| password_credentials : "has"
  users ||--o{ external_identities : "linked Google identities"
  users ||--o{ sessions : "has"
  users ||--o| mfa_totp_factors : "has"
  users ||--o{ mfa_recovery_codes : "has"
  users ||--o{ trusted_devices : "has"
  users ||--o{ invitations : "invited by link"
  users ||--o{ password_reset_tokens : "has"
  roles ||--o{ role_permissions : "grants"
  users ||--o{ user_roles : "holds"
  roles ||--o{ user_roles : "assigned as"
  user_roles ||--o{ user_role_branches : "limited to"
  branches ||--o{ user_role_branches : "scopes"
```

`oidc_sign_in_flows` has no relationships: it holds short-lived Google sign-in state before the tenant is known.

## 2. Organization, people, approvals, projects, notifications and audit

```mermaid
erDiagram
  branches ||--o{ holiday_calendars : "branch calendar (optional)"
  holiday_calendars ||--o{ holidays : "lists"
  departments ||--o{ departments : "parent of"
  users ||--o| employees : "signs in as"
  employees ||--o{ employee_positions : "dated history"
  branches ||--o{ employee_positions : "at"
  departments ||--o{ employee_positions : "in"
  designations ||--o{ employee_positions : "as"
  employees ||--o{ employee_positions : "reports to (manager)"
  employees ||--o{ employee_bank_accounts : "paid into"
  employees ||--o{ employee_documents : "has"
  files ||--o| employee_documents : "stored as"
  users ||--o{ files : "uploaded"
  users ||--o{ approval_requests : "requests"
  approval_requests ||--o{ approval_steps : "has"
  users ||--o{ approval_steps : "approves"
  clients ||--o{ projects : "commissions"
  employees ||--o{ projects : "manages"
  projects ||--o{ project_assignments : "staffed by"
  employees ||--o{ project_assignments : "assigned"
  project_assignments ||--o{ project_assignment_rates : "billed at (restricted)"
  users ||--o{ notifications : "receives"
  notifications ||--o{ notification_deliveries : "delivered by"
  users ||--o{ audit_events : "acts in"
```

`approval_requests.subject_id` points to a record in the module that owns the request (for example a leave request). It has no foreign key by design: the approvals module must not depend on other modules (MODULE_BOUNDARIES.md section 4). The owning module checks the link.

## 3. Planned modules (not built in Prompt 04)

| Module                              | Planned tables                                                                                                                                                                       | Why not built yet                                                                                        |
| ----------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------- |
| Attendance                          | `attendance_days`, `check_ins`, `regularisation_requests`, `shifts`                                                                                                                  | BR-ATT-001, BR-DATA-001 (location consent)                                                               |
| Leave                               | `leave_types`, `leave_policies` (effective-dated), `leave_balances`, `leave_ledger_entries`, `leave_requests`                                                                        | BR-LVE-001, BR-LVE-002                                                                                   |
| Timesheets                          | `timesheet_periods`, `timesheet_entries` (with a plain-text Jira key, SCOPE-001)                                                                                                     | BR-TIM-001                                                                                               |
| Assets                              | `assets`, `asset_categories`, `asset_assignments`, `software_licences`, `licence_seats`, `maintenance_records`                                                                       | BR-AST-001                                                                                               |
| Payroll and statutory configuration | `salary_structures`, `salary_components`, `statutory_rule_sets` with `effective_from`, `source_reference`, `approved_by`, `approved_at`; `payroll_runs`, `payslips`, `payslip_lines` | BR-PAY-001 to BR-PAY-003; no rate, slab or threshold is entered until approved and verified by an expert |
| Tax declarations                    | `tax_declarations`, `tax_proofs`                                                                                                                                                     | BR-TAX-001, BR-TAX-002                                                                                   |
| Loans and advances                  | `loans`, `loan_repayments`                                                                                                                                                           | BR-LOAN-001                                                                                              |
| Reimbursements                      | `claims`, `claim_lines`                                                                                                                                                              | BR-CLM-001                                                                                               |
| Exits                               | `exit_cases`, `exit_clearances`                                                                                                                                                      | BR-EXT-001, BR-GRT-001                                                                                   |
| Employee sections from the design   | `employee_family_members`, `employee_education`, `employee_previous_employment`, `employee_identity_documents` (no Aadhaar until BR-DATA-002)                                        | Built with the employee slice                                                                            |

Money in those modules will use `numeric` with an explicit scale, and durations `numeric` hours or `integer` minutes, never `float`.
