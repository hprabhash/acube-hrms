# Database Inventory

Source: `docs/reference/legacy/database/legacy-schema.sql`, a SQL Server script dated 17 August 2026 for a database named `ACube_PRL_PROD`. Only the script was read. This is an inventory, not the SQL Server-to-PostgreSQL migration assessment, which must be written before target migrations are designed.

There is no database, migration or seed data in this repository.

## Size

All `FACT`, counted from the script.

| Item                                                                      | Count                                          |
| ------------------------------------------------------------------------- | ---------------------------------------------- |
| Tables                                                                    | 81: `dbo` 48, `PAY` 29, `LOGIN` 2, `SUPPORT` 2 |
| Columns                                                                   | 809                                            |
| Stored procedures                                                         | 17                                             |
| Foreign keys                                                              | 107                                            |
| Default constraints                                                       | 7                                              |
| Unique constraints, check constraints, secondary indexes, triggers, views | 0 of each                                      |
| Tables without a primary key                                              | 1 (`dbo.dummy`)                                |
| Data rows                                                                 | None in the script                             |

A `ResHealthCare` schema exists but has no tables. The `ResHealthCare` and `PRL` users are both members of `db_owner`.

## Tables by target area

| Area                    | Legacy tables                                                                                                                                                                                                                                                                |
| ----------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company and settings    | `Company`, `CompanySettings`, `CompanySeal`, `CompanyPolicy`, `Widget`, `Homewidget`                                                                                                                                                                                         |
| Lookup lists            | `Departments`, `DepartmentEmails`, `EmpDesignation`, `EmpGrades`, `EmployeeStatus`, `EmpSeperationMode`, `Banks`, `PaymentMode`, `Countries`, `EmpVisaTypes`                                                                                                                 |
| Employee records        | `Employee`, `EmpProfessionalDetails`, `EmpPayRollDetails`, `EmpBankAccounts`, `EmpDocuments`, `EmpEducationalDetials`, `EmpFamilyDetails`, `EmpNominations`, `EmpPassports`, `EmpVisas`, `EmpPreviousCompany`, `EmpProfilePics`, `EmpLearning`, four `EmpPosHistory*` tables |
| Exits                   | `EmpResignationDetails`, `EmpExitDetails`                                                                                                                                                                                                                                    |
| Sign-in and activity    | `LOGIN.LoginDetails`, `LOGIN.RoleType`, `SuperUser`, `ActivityLog`                                                                                                                                                                                                           |
| Leave and holidays      | `EmpLeave`, `EmpLeaveMaster`, `EmpHolidays`                                                                                                                                                                                                                                  |
| Projects and timesheets | `ProjectMaster`, `EmpProjectAssignment`, `EmpTimesheetEntry`, `EmpTimesheetMaster`                                                                                                                                                                                           |
| Assets                  | `AssetsForEmployee`                                                                                                                                                                                                                                                          |
| Advances                | `Salaryadvance`                                                                                                                                                                                                                                                              |
| Payroll and tax         | 29 `PAY` tables, plus `PayrollDates`                                                                                                                                                                                                                                         |
| Help desk               | `SUPPORT.Tickets`, `SUPPORT.TicketHandlers`                                                                                                                                                                                                                                  |
| No apparent use         | `dummy`                                                                                                                                                                                                                                                                      |

## No legacy equivalent

`FACT` No table was found for attendance punches, branches, clients as separate records, leave types, reimbursements, general loans, approval steps, asset stock or software licences. Branch location is free text, and client details are columns on `ProjectMaster`.

## Findings that affect migration

| #    | Finding (`FACT`)                                                                                                       | Why it matters                                                       |
| ---- | ---------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------- |
| D-01 | 30 `float` columns in 18 tables, including salary, payslip and tax amounts                                             | Exact amounts must be reconciled during conversion                   |
| D-02 | About 209 date-like columns are stored as text, judged by column name. 143 of them are created or modified timestamps. | Formats are unknown and need profiling                               |
| D-03 | 24 tables have a company column, and it is nullable in 22                                                              | Tenant ownership must be derived through `Employee` for most records |
| D-04 | There are no unique constraints, so employee codes, usernames and identity numbers can be duplicated                   | Duplicates must be found before unique rules are added               |
| D-05 | Reporting manager, leave approver and three company columns have no foreign key                                        | Orphaned references are possible                                     |
| D-06 | `LoginDetails.Password` and `SuperUser.Password` are `varchar(50)`                                                     | How they are stored is unknown. Do not migrate them.                 |
| D-07 | Aadhaar, PAN, passport, visa, voter, driving licence, PF, ESI and bank account numbers are ordinary text columns       | They need encryption, masking and restricted access in the target    |
| D-08 | A login row has one role                                                                                               | The target needs several roles per user                              |
| D-09 | `EmpLeaveMaster` has no leave type                                                                                     | Balances cannot be split by type without a business rule             |
| D-10 | Timesheet entries store the project name as text, with no link to `ProjectMaster`                                      | Names must be matched to projects                                    |
| D-11 | Approval uses separate `IsApproved` and `IsRejected` flags                                                             | Contradictory states are possible                                    |
| D-12 | Document and image columns hold names or paths, not file contents                                                      | The files must be located separately                                 |

`RECOMMENDATION` Do not migrate passwords. Require every user to set a new one or use single sign-on.

## Stored procedures

| Group             | Procedures                                                                                                                                                                  |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Lists and counts  | `usp_GetCompanies`, `usp_GetEmployees`, `usp_GetUsers`, `uspEmpCountByDept`, `uspEmpCountByGrade`                                                                           |
| Changes           | `uspSaveUser`, `uspDeleteEmployee`, `uspDeleteCompany`, `usp_DeletePayRollForMonth`                                                                                         |
| Payroll reporting | `usp_PayOverview`, `usp_SalaryRegister`, `usp_SalaryExport`, `usp_LatestMonthlySalary`, `PAY.usp_MonthlySalStructure`, `PAY.usp_YTDSum`, `PAY.usp_YTDSummary`, `usp_ITDYTD` |

Points to note (`FACT`):

- No procedure calculates payroll or tax from start to finish. That logic was presumably in the application, which has not been supplied (REF-001).
- Payroll procedures use fixed component IDs, such as 24 for gross and 25 for deductions. The lookup rows that define them are not in the script (REF-003).
- `PAY.usp_YTDSummary` is fixed to April 2014 to March 2015.
- `usp_ITDYTD` joins employees by name and doubles the amount in its 80G column. The reason is not documented.
- The delete procedures remove records permanently, and do not use an explicit transaction.

These procedures are evidence of past behaviour. They are not approved rules.
