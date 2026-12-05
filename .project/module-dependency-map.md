# Module Dependency Map

- **Date:** 2026-12-05
- **Status:** Approved by the project owner as the requirements baseline, 2026-12-05 (Gate 2). Individual items keep their own status.
- **Related:** [ROADMAP.md](ROADMAP.md), [BUSINESS_RULE_DECISIONS.md](BUSINESS_RULE_DECISIONS.md)

A module can start only when the modules it depends on are approved and its blocking decisions are approved. Technical dependencies come from the requirements; decision dependencies come from the decision register.

## 1. Graph

```mermaid
flowchart TD
  PLAT[Platform and tenancy] --> AUTH[Identity and sessions]
  PLAT --> ORG[Organization structure]
  AUTH --> RBAC[Roles and permissions]
  ORG --> RBAC
  RBAC --> SHELL[App shell, portal, notifications, audit]
  SHELL --> HR[Employee records and provisioning]
  ORG --> HR
  HR --> APR[Approval engine]
  ORG --> HOL[Holiday calendar]
  APR --> ATT[Attendance]
  HOL --> ATT
  APR --> LVE[Leave]
  HOL --> LVE
  HR --> PRJ[Clients, projects, assignments]
  PRJ --> TIME[Timesheets]
  APR --> TIME
  APR --> AST[Assets]
  HR --> AST
  SHELL --> RPT[Reports and email notifications]
  ATT --> PAY[Salary structures and payroll]
  LVE --> PAY
  PAY --> TAX[Tax declarations]
  PAY --> LOAN[Loans and advances]
  PAY --> CLM[Reimbursements]
  PAY --> EXIT[Exits and settlement]
  AST --> EXIT
  HR --> MIG[Legacy data migration]
```

## 2. Dependency table

| Module                                  | Depends on (technical)           | Blocking decisions                               | Unblocks                                             |
| --------------------------------------- | -------------------------------- | ------------------------------------------------ | ---------------------------------------------------- |
| Platform and tenancy                    | Architecture (03), database (04) | BR-PLAT-001 (licences only)                      | Everything                                           |
| Identity and sessions                   | Platform                         | —                                                | Roles, every signed-in feature                       |
| Organization structure                  | Platform                         | —                                                | Roles (branch scope), employees, holidays            |
| Roles and permissions                   | Identity, organization           | —                                                | App shell and all modules                            |
| App shell, portal, notifications, audit | Roles                            | —                                                | Employees, reports                                   |
| Employee records and provisioning       | App shell, organization          | BR-HR-001, BR-DATA-002                           | Approvals, projects, assets, payroll, migration      |
| Approval engine                         | Employees (reporting lines)      | BR-APR-001 for routes                            | Attendance, leave, timesheets, assets, loans, claims |
| Holiday calendar                        | Organization                     | —                                                | Attendance, leave                                    |
| Attendance                              | Approvals, holidays              | BR-ATT-001, BR-DATA-001                          | Payroll inputs                                       |
| Leave                                   | Approvals, holidays              | BR-LVE-001, BR-LVE-002                           | Payroll inputs (loss of pay)                         |
| Clients, projects, assignments          | Employees                        | —                                                | Timesheets                                           |
| Timesheets                              | Projects, approvals              | BR-TIM-001                                       | Project reports                                      |
| Assets                                  | Employees, approvals             | BR-AST-001                                       | Exit clearance                                       |
| Reports and email notifications         | App shell; data from each module | —                                                | —                                                    |
| Salary structures and payroll           | Employees, attendance, leave     | BR-PAY-001 to BR-PAY-003, BR-TAX-001, BR-TAX-002 | Tax, loans, claims, exits                            |
| Tax declarations                        | Payroll                          | BR-TAX-001, BR-TAX-002                           | —                                                    |
| Loans and advances                      | Payroll, approvals               | BR-LOAN-001, BR-TAX-002                          | Exits                                                |
| Reimbursements                          | Payroll, approvals               | BR-CLM-001                                       | —                                                    |
| Exits and settlement                    | Payroll, assets, loans           | BR-EXT-001, BR-GRT-001                           | —                                                    |
| Legacy data migration                   | Employees and each target module | BR-REF-003, BR-MIG-001, BR-DATA-002              | —                                                    |

## 3. Cross-cutting dependencies

- **Tenant isolation, audit and authorization** are part of every module's Definition of Done, not separate slices.
- **Notifications** start in-app with the app shell. Email delivery needs the email provider contract (Prompt 17).
- **File storage** (documents, proofs, photos) needs the storage contract (Prompt 17) before employee documents, tax proofs or asset photos.
- **Background jobs** (reminders, exports, emails) need the queue decision (Prompt 03).
