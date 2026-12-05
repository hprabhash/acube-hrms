# Legacy Migration Assessment: SQL Server to PostgreSQL

- **Date:** 2026-12-05
- **Status:** Proposed, for owner review
- **Sources:** `docs/reference/legacy/database/legacy-schema.sql`, `.project/DATABASE_INVENTORY.md`, `.project/BUSINESS_RULE_GOVERNANCE.md`, `.project/BUSINESS_RULE_DECISIONS.md`

This is a risk assessment of the legacy schema. It is the input to the database design phase. It contains analysis and recommendations only. It contains no target tables, migrations or ported procedures.

## 1. Scope, sources and labels

`FACT` The only legacy database artifact is `docs/reference/legacy/database/legacy-schema.sql`. It is a SQL Server script for the database `ACube_PRL_PROD`, generated on 17 August 2026. It is UTF-8 with a byte-order mark and contains schema and procedures but no data rows.

`FACT` No legacy application code, API documentation (BR-REF-001), data volumes or lookup table contents (BR-REF-003) are available. Every statement about data quality in this document is therefore about what the schema allows, not about what the data contains.

`FACT` Counts were produced by parsing the script with `awk` and `grep`: each column line inside a `CREATE TABLE` block was extracted (809 lines, matching the inventory), and each `FOREIGN KEY ... REFERENCES` pair was extracted (107 pairs). Procedure bodies were read in full.

This document builds on findings D-01 to D-12 in [DATABASE_INVENTORY.md](DATABASE_INVENTORY.md). Statements are labelled as defined in [BUSINESS_RULE_GOVERNANCE.md](BUSINESS_RULE_GOVERNANCE.md): `FACT`, `SOURCE`, `ASSUMPTION`, `RECOMMENDATION`, `QUESTION`. Decision register entries are cited in their `BR-` form.

Constraints set by the owner for this assessment (`SOURCE`: the assessment brief of 2026-12-05):

- The target is PostgreSQL, multi-tenant SaaS. Each customer company is a tenant. A user belongs to exactly one company. Tenant isolation is enforced in the backend.
- Employee IDs look like `ATS-000001` (six digits, approved 2026-12-05; this assessment originally said `ATS-00001`), with a prefix configurable per company, generated concurrency-safely and unique per tenant.
- Stored procedures are not translated. Their behaviour is re-specified as tested application logic where it is still needed.
- Payroll procedures are evidence of past behaviour, not approved rules.
- Legacy passwords are not migrated.

`QUESTION` BR-ORG-001 and BR-AUTH-002 still show `Open` in the decision register, although the brief states the one-tenant-per-company and one-company-per-user constraints as owner-approved. The approval log should record them.

## 2. Data type mapping risks

### 2.1 Types used

`FACT` Counted over all 809 columns. No `money`, `smallmoney`, `real`, `datetime2`, `smalldatetime`, `datetimeoffset`, `time`, `uniqueidentifier`, `varbinary`, `image`, `text`, `ntext`, `xml` or `bigint` columns exist.

| SQL Server type  | Columns | Recommended PostgreSQL type                                                               | Risk                                                                                                                                                                        |
| ---------------- | ------: | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `varchar(50)`    |     411 | Depends on meaning: `text`, `date`, `timestamptz`, `numeric` or `boolean` after profiling | High. Holds dates, amounts, codes, names and identity numbers. 50 characters may already have truncated data.                                                               |
| `int`            |     205 | `integer` for values; new keys for identifiers (see 2.6)                                  | Low for values. Two `int` columns are used as flags (`PAY.ITDeclarationSettings.IsNewRegime`, `PAY.PFContributionSettings.IsAsPerBasic`). Three hold money (`PAY.ITProof`). |
| `varchar(max)`   |      47 | `text`                                                                                    | Medium. Includes names, addresses, e-mail, bank account and passport numbers. Non-Unicode (see 2.4).                                                                        |
| `nvarchar(50)`   |      46 | `text` with a length check where the length matters                                       | Low. Unicode-safe.                                                                                                                                                          |
| `bit`            |      35 | `boolean`                                                                                 | Medium. 26 of 35 are nullable, so there are three states. NULL must be given a meaning or a default.                                                                        |
| `float`          |      30 | `numeric` with explicit scale (see 2.2)                                                   | High. Salary, payslip, tax and advance amounts (D-01).                                                                                                                      |
| `nvarchar(max)`  |       7 | `text`                                                                                    | Low.                                                                                                                                                                        |
| `datetime`       |       7 | `date` where the value is a calendar date; `timestamptz` where it is an instant           | Medium. No time zone stored. See 2.3.                                                                                                                                       |
| `decimal(18, 2)` |       5 | `numeric(18,2)`                                                                           | Low. Exact type, direct mapping.                                                                                                                                            |
| `date`           |       4 | `date`                                                                                    | Low. `EmpLeave` start and end, `EmpTimesheetEntry.EntryDate`, `EmpTimesheetMaster.Date`.                                                                                    |
| `numeric(18, 2)` |       3 | `numeric(18,2)`                                                                           | Low. `EmpLeaveMaster` balances.                                                                                                                                             |
| `varchar(250)`   |       3 | `text`                                                                                    | Low.                                                                                                                                                                        |
| `nvarchar(250)`  |       3 | `text`                                                                                    | Low.                                                                                                                                                                        |
| `varchar(400)`   |       1 | `text`                                                                                    | Low.                                                                                                                                                                        |
| `varchar(100)`   |       1 | `text`                                                                                    | Low.                                                                                                                                                                        |
| `nvarchar(500)`  |       1 | `text`                                                                                    | Low.                                                                                                                                                                        |
| **Total**        | **809** |                                                                                           |                                                                                                                                                                             |

`RECOMMENDATION` In PostgreSQL, `varchar(n)` and `text` perform the same and both store UTF-8. Prefer `text`, and add a `CHECK` on length only where a business or statutory format requires it. Validate formats (PAN, IFSC and so on) in the application, with tests.

### 2.2 Money and quantities stored as `float`

`FACT` 30 `float` columns in 18 tables (D-01): `dbo.Salaryadvance.AdvanceAmount`; `PAY.DeductionsMaxLimit.Amount`; `PAY.EmpLOP.LOPDays`, `LOPAmount`, `WorkingDays`; `PAY.Excemptions.Amount`; `PAY.ITDeductions.Amount`; `PAY.ITSlabs.TaxPercentage`; `PAY.ITStatement.Amount`; `PAY.MasterCTCSplitups.Value`, `MinVal`, `MaxVal`; `PAY.OtherIncome.Amount`; `PAY.OtherSalaryComponents.Amount`; `PAY.PaySlipComponents.Amount`; `PAY.PaySlips.NetPay`, `TotalEarnings`, `TotalDeductions`, `MonthlyCTCFraction`; `PAY.PFSlabs.TaxRupee`; `PAY.PreEmpSalary.IncomeAfterExcemption`, `PF`, `PT`, `RawTax`, `Sucharge`, `EducationalCess`; `PAY.SalaryDeductions.Amount`; `PAY.SalaryMaster.Amount`; `PAY.SalaryMasterMonthly.Amount`; `PAY.TaxHistory.MonthlyTax`.

`FACT` Money is also held in other types that D-01 does not cover: `PAY.ITProof.DeclaredAmt`, `ProofAmt` and `VerifiedAmt` are `int` (no paise); `dbo.AssetsForEmployee.AssetValue`, `PAY.ITSlabs.ITSlabStart` and `ITSlabEnd`, and `PAY.PFSlabs.SlabStart` and `SlabEnd` are `varchar(50)`; `PAY.PaySlipEmpComponents.Value` is `varchar(max)` and holds mixed values.

`FACT` `usp_SalaryRegister` contains a comment that amounts drift by fractions of a rupee and applies `ROUND(Amount, 0)` on output. The stored values are therefore not always whole rupees, and the figures printed on payslips may differ from the stored values.

`RECOMMENDATION`

- Map currency amounts to `numeric` with scale 2. Fix the precision in the design phase.
- Map percentages and day counts to `numeric` with a scale chosen per column (for example, half days need at least one decimal). Do not choose the scale for `PAY.ITSlabs.TaxPercentage` from the legacy data; tax rates come only from approved configuration (BR-TAX-001).
- Convert with an explicit, documented rounding step, never by implicit cast. Keep the original `float` value in the migration audit trail.
- Reconcile converted totals against issued payslips for a sample of employees and months before accepting any payroll history. The rounding rule itself is undecided (BR-PAY-003).

### 2.3 Dates and times stored as text

`FACT` About 209 date-like columns are text (D-02). Counted by name: 143 `CreatedDateTime` or `ModifiedDateTime` columns, 33 `MonthYear` or `AssesmentEndMonthYear` columns (22 `varchar(50)`, 11 `nvarchar(50)`), and 33 business dates such as `Employee.DateOfBirth`, `EmpProfessionalDetails.DateOfJoining`, `RelievedDate`, `EmpPassports.ValidTill` and `EmpHolidays.Date`. `ActivityLog.Datetime` is `nvarchar(50)`. `ProjectMaster.EstimatedTime` is text but looks like a duration, not a date.

`FACT` The procedures treat the text differently, which suggests mixed formats:

- `usp_PayOverview` applies `month()` and `year()` to `MonthYear`, and `usp_SalaryRegister` compares it with `DATE` values. Both rely on SQL Server converting the text implicitly, which fails or misreads on formats it does not recognise.
- `usp_DeletePayRollForMonth` and `usp_SalaryExport` match `MonthYear` with `LIKE '%' + @value + '%'`, which treats it as free text.
- `PAY.usp_YTDSum` and `PAY.usp_YTDSummary` derive the month from `CreatedDateTime`, not `MonthYear`.

`FACT` The seven `datetime` columns (`EmpProjectAssignment.EffectiveDate` and `EndDate`, `PayrollDates.Date`, `ProjectMaster.StartDate` and `EndDate`, `PAY.ITProof.LastUploadedTime` and `VerifiedTime`) store no time zone.

`ASSUMPTION` Legacy times were recorded in Indian Standard Time. This needs confirmation before any conversion to `timestamptz`.

`RECOMMENDATION`

- Profile every text date column for format before choosing a parse rule (query P-2 in section 9). Treat `dd/mm` versus `mm/dd` ambiguity as a blocker for that column, not something to guess.
- Map calendar dates (birth, joining, holiday, validity) to `date`. Map audit instants to `timestamptz` with the confirmed source zone.
- Map `MonthYear` to a pay-period value (for example the first day of the month as `date`) and `AssesmentEndMonthYear` to a financial-year identifier. Do this only for data that is migrated (see section 9).
- Keep the original text in the migration audit trail for any value that was repaired.

### 2.4 Unicode, `varchar` and `nvarchar`

`FACT` 463 text columns are `varchar` (non-Unicode) and 57 are `nvarchar`. All person names and addresses are `varchar`: `Employee.Name`, `FatherName`, `SpouseName`, `CommunicationAddr`, `PermanentAddr`; `EmpFamilyDetails.Name` and `Address`; `EmpPassports` name and address lines; `EmpBankAccounts.NameInBank`; `EmpNominations.GuardianName`. `nvarchar` is used mainly in projects, timesheets, leave reasons and some `PAY` lookups.

`FACT` The script contains no `COLLATE` clause, so the database collation is not known.

`ASSUMPTION` Unless the database uses a UTF-8 collation (available from SQL Server 2019), Tamil or other non-Latin text written to a `varchar` column was replaced with `?` on save. If so, that data is already lost in the source and cannot be recovered by migration.

`RECOMMENDATION` Profile `varchar` name and address columns for `?` and for bytes outside ASCII (query P-6). Target columns are UTF-8 `text`. Report rows that look damaged to the customer for correction rather than migrating them silently.

### 2.5 Collation, case and trailing spaces

`ASSUMPTION` The legacy database uses a SQL Server default collation, which is case-insensitive and accent-sensitive. The script does not say (see 2.4).

`FACT` PostgreSQL's default collations are deterministic: comparisons, `LIKE`, `GROUP BY` and unique indexes are case-sensitive. PostgreSQL also does not ignore trailing spaces in `text` comparisons, whereas SQL Server ignores them in `=` comparisons.

`FACT` Legacy behaviour depends on case-insensitivity in places: the procedures compare `bit` columns with the strings `'True'` and `'true'`, `PAY.usp_MonthlySalStructure` pivots on component descriptions such as `Basic` and `HRA`, and the search procedures use `LIKE`.

`RECOMMENDATION`

- Normalise e-mail addresses and login names on write (trim, lower-case) and enforce uniqueness on the normalised value, or use `citext` or a case-insensitive ICU collation for those columns. Decide one approach in the design phase.
- Trim all text during migration and report values that changed.
- Detect duplicates case-insensitively and after trimming when profiling (query P-3), because values that were "equal" in SQL Server become distinct in PostgreSQL.
- Re-specify search as case-insensitive explicitly (for example `ILIKE` or full-text search), with tests.

### 2.6 Identity columns and keys

`FACT` 79 columns use `IDENTITY`: 78 are `IDENTITY(1,1)` and `Company.CompanyId` is `IDENTITY(3578,9)`. `Widget.WidgetID` is a manually assigned key. All 80 primary keys are single `int` columns. `dbo.dummy` has none.

`RECOMMENDATION`

- Give target rows new primary keys. Do not expose or reuse legacy integer IDs as public identifiers.
- Keep a per-entity mapping from legacy ID to new ID for the life of the migration, so reconciliation and re-runs are deterministic.
- Do not carry over the `3578, 9` seed. Its purpose is unknown.

### 2.7 `bit` and integer flags

`FACT` 35 `bit` columns, 26 nullable. Seven default constraints exist, all setting `0` on `bit` or balance columns (`EmpBankAccounts.Flag`, `EmpLeave.IsApproved` and `IsRejected`, the three `EmpLeaveMaster` balances, `EmpTimesheetMaster.IsApproved`). Meaningless names occur: `Flag` (five tables), `Status` (`PaySlipComponents`, `PaySlipEmpComponents`), `Lock`, `Initial`, `IsLogin`.

`RECOMMENDATION` Map to `boolean NOT NULL` with an explicit default where the meaning is clear. Do not migrate a flag whose meaning cannot be confirmed from the application or the customer. Replace paired flags such as `IsApproved` and `IsRejected` with a single status (D-11), mapping contradictory rows to a review state.

## 3. Keys, constraints and integrity

### 3.1 What exists

`FACT`

- Primary keys: 80 of 81 tables.
- Foreign keys: 107, all `WITH CHECK`, none with `ON DELETE` or `ON UPDATE` actions. Targets: `Employee` 48, `Company` 20, `PAY.ComponentGroups` 9, `Departments` 5, `PAY.SalaryComponents` 5, and 20 others.
- Unique constraints, check constraints, secondary indexes, triggers and views: none (D-04).
- Defaults: 7 (see 2.7).
- Nullability: 598 of 809 columns are nullable.
- One foreign key name is misleading: `FK_EmpBankAccounts_Employee` references `PaymentMode`, not `Employee`.

### 3.2 Missing references

`FACT` Five integer reference columns have no foreign key (D-05): `EmpProfessionalDetails.ReportingManagerId`, `EmpLeave.ApproverEmpId`, `EmpLeaveMaster.CompanyId`, `Salaryadvance.ComapnyId` (misspelt) and `PAY.EmployeeComponents.CompanyId`.

`FACT` Further references are held as text with no foreign key, and D-05 does not list them:

- `ActivityLog.EmpId` is `nvarchar(50)`.
- `EmpTimesheetEntry.ProjectName` is text (D-10).
- `EmpLeave.Approver`, `Salaryadvance.ApproverEmpname` and `PAY.ITProof.VerifiedBy` hold names.
- 142 `CreatedUserName` or `ModifiedUserName` columns hold user names.
- `SUPPORT.Tickets.RepliedEmpId` is `NOT NULL` with a foreign key, so an unanswered ticket must still point at some employee.

### 3.3 One-to-one relationships that are not enforced

`ASSUMPTION` The application treats several tables as one row per employee or company: `EmpProfessionalDetails`, `EmpPayRollDetails`, `EmpLeaveMaster`, `EmpExitDetails`, `EmpResignationDetails`, `EmpProfilePics`, `LOGIN.LoginDetails` and `CompanySettings`. Nothing enforces this, and the list procedures use inner joins that would duplicate or hide employees if it is not true.

### 3.4 Profiling and cleaning before constraints

`RECOMMENDATION` Before any target constraint is designed, profile and resolve:

- Orphans for every missing reference in 3.2 (query P-4).
- Duplicates for every value that must become unique: employee code per company, login name, e-mail, PAN, Aadhaar, passport and bank account per employee (query P-3).
- Multiplicity for every assumed one-to-one table in 3.3.
- Nulls in columns that must become `NOT NULL`, starting with `Employee.CompanyId` (section 4).
- Contradictory states such as `IsApproved = 1 AND IsRejected = 1` (D-11).
- Partial deletions left by the delete procedures (section 7), which may have left dependants without parents in tables that the procedures do not cover.

`RECOMMENDATION` In the target, enforce at least: foreign keys for every reference, a uniqueness rule for employee ID per tenant, uniqueness for the login identifier, and `NOT NULL` tenant keys. Further unique rules (for example department name per company) need confirmation that they match the business.

## 4. Tenancy mapping

### 4.1 Legacy company ownership

`FACT` The legacy database is already multi-company: `dbo.Company` is the root, and `CompanySettings.SubscEmpCount` and `dbo.SuperUser` suggest a hosted, multi-customer design. Ownership is not consistently recorded:

| Group                              | Tables | How the company can be derived                                                                                                                                                   |
| ---------------------------------- | -----: | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Company column, no employee column |     16 | Directly from `CompanyId` (includes `Company` itself). Nullable in all except `Company` and `PAY.PaySettings`.                                                                   |
| Both company and employee columns  |      8 | `CompanyId`, cross-checked against the employee's company. Includes `Employee`, `EmpLeave`, `EmpLeaveMaster`, timesheets, `Salaryadvance`, `SUPPORT.Tickets`, `CompanySettings`. |
| Employee column only               |     41 | Through `Employee.CompanyId`, which is nullable. `ActivityLog` needs its text `EmpId` cast to an integer first.                                                                  |
| Neither                            |     16 | No path. 14 lookup tables, `SuperUser` and `dummy`.                                                                                                                              |

`FACT` The 16 tables with no path: `LOGIN.RoleType`, `EmployeeStatus`, `EmpSeperationMode`, `EmpVisaTypes`, `PaymentMode`, `Widget`, and the `PAY` lookups `ComponentGroups`, `DeductionsMaxLimit`, `ExcemptionItems`, `ITDeductionForms`, `ITSlabs`, `ITStatementComponents`, `PFSlabs`, `SalaryComponents`; plus `SuperUser` and `dummy`. These were shared by every legacy company. `Countries` and `Banks`, by contrast, have a company column.

`FACT` `Employee.CompanyId` is nullable (D-03), and 41 tables depend on it for ownership. An employee with no company makes all of that employee's records ownerless.

### 4.2 Risks in derivation

- `ASSUMPTION` Rows exist where a child's `CompanyId` differs from its employee's `CompanyId` (for example `EmpLeave` or `EmpTimesheetEntry`), since nothing prevents it.
- `FACT` Lookups referenced across companies are possible: an employee in company A can reference a `Departments`, `EmpDesignation` or `EmpGrades` row owned by company B, because the foreign keys do not include the company.
- `FACT` Shared lookups such as `EmployeeStatus` and `PAY.SalaryComponents` have IDs that procedures hard-code (section 7), so their meaning is the same for every company.

### 4.3 Recommendation

`RECOMMENDATION`

- Every tenant-owned target table carries a `NOT NULL` tenant key referencing the tenant (company). No exceptions for child tables, so isolation never depends on a join.
- References between tenant-owned tables include the tenant key (composite foreign keys), so a row cannot point at another tenant's row.
- Platform-owned reference data (for example countries) is held in clearly separate tables with no tenant key and no tenant writes. Values that need approval (statutory rates, tax slabs) are not reference data and are not migrated from `PAY.ITSlabs` or `PAY.PFSlabs` (BR-PAY-001, BR-TAX-001).
- Legacy per-company copies of shared concepts (`Countries`, `Banks`) are mapped to platform reference data where the values match, and reported where they do not.
- Rows whose company cannot be derived are not migrated. They are listed for the customer to assign or discard.
- The backend enforces tenancy on every query. Database row-level security can be added as a second layer; that is a design-phase decision.

## 5. Identity and access data

`FACT` Legacy sign-in data:

- `LOGIN.LoginDetails`: `EmpId` (`NOT NULL`, foreign key to `Employee`), `RoleTypeId` (`NOT NULL`, one role per row, D-08), `UserName` (`varchar(max)`, so it cannot be indexed or made unique in SQL Server), `Password` (`varchar(50)`, D-06), `IsActive`, `IsLogin`.
- `LOGIN.RoleType`: `Description` only. Its rows are not in the script (BR-REF-003). `usp_GetUsers` hard-codes `RoleTypeId = 2`.
- `dbo.SuperUser`: `Name`, `UserName`, `Password` (`varchar(50)`), `Email`, `Phone`. No company and no link to `Employee`.
- `dbo.ActivityLog`: activity, IP address, text timestamp, text employee ID, text role. No company.

`ASSUMPTION` `SuperUser` holds platform operators who managed all companies, and `RoleTypeId = 2` is a company administrator role. Neither is documented.

`ASSUMPTION` `LoginDetails.UserName` usually equals the employee code: `usp_SalaryRegister` outputs `UserName` as `EmpCode`.

Mapping to the target model:

- `FACT` Every legacy login belongs to an employee, and through `Employee.CompanyId` to one company. This fits the one-company-per-user constraint, provided each employee has at most one login row and a non-null company (queries P-3 and P-4).
- `RECOMMENDATION` Do not migrate `Password` from either table (D-06, existing recommendation). Every migrated user sets a password through a verified invitation or uses single sign-on (BR-AUTH-001).
- `RECOMMENDATION` Do not migrate `SuperUser` rows as tenant users. Create platform operator accounts fresh, with their own controls.
- `RECOMMENDATION` Do not migrate `IsLogin`. It appears to be session state.
- `RECOMMENDATION` Map legacy roles to target roles only after `RoleType` contents are exported and each mapping is approved. Because the target allows several roles per user (D-08), a single legacy role becomes one initial role assignment.
- `RECOMMENDATION` Sign-in by e-mail or employee ID: e-mail can be a global sign-in identifier because a user belongs to one company, but only after duplicate e-mails across companies are resolved. Employee ID is unique only per tenant, so employee-ID sign-in needs a tenant discriminator (for example a company code or subdomain) to be unambiguous. This needs a design decision (section 11).
- `RECOMMENDATION` Migrate `ActivityLog` only as a read-only archive, if at all. Its IP addresses are personal data, and its text employee IDs and roles cannot be trusted as references.

## 6. PII and sensitive data

`FACT` Sensitive columns in the legacy schema. All are plain text or numbers with no encryption visible in the schema (D-07).

| Category                    | Legacy columns                                                                                                                                                                                                                                           | Recommended handling                                                                                                                                                                                |
| --------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| National identity numbers   | `Employee.AadhaarNo`, `Employee.VoterId`, `Employee.DrivingLicence`                                                                                                                                                                                      | Field-level encryption; masked display (last four characters); keyed hash for duplicate checks; HR-only access; audit every read. Whether to store Aadhaar at all is a legal question (section 11). |
| Tax and social security     | `EmpPayRollDetails.PANNumber`, `PFNumber`, `ESINumber`                                                                                                                                                                                                   | As above; payroll and HR roles only.                                                                                                                                                                |
| Travel documents            | `EmpPassports.PassportNo`, `PassportType`, `IssuePlace`, `IssueDate`, `ValidTill`, name and address lines; `EmpVisas.VisaNo`, `IssueDate`, `ValidTill`                                                                                                   | Encrypt document numbers; restrict to HR.                                                                                                                                                           |
| Bank details                | `EmpBankAccounts.AccountNo`, `IFSCCode`, `NameInBank`, `BankName`, `Branch`, `AccountType`                                                                                                                                                               | Encrypt account number; mask in the interface; payroll and HR roles only.                                                                                                                           |
| Copies inside payroll data  | `PAY.PaySlipEmpComponents.Value`, which per `usp_SalaryExport` and `usp_SalaryRegister` holds name (component 1), bank name (7), account number (8), PAN (9) and IFSC (10) for each payslip                                                              | Do not load into live tables. If payroll history is archived, the archive inherits the same encryption and access rules.                                                                            |
| Personal details            | `Employee.Name`, `FatherName`, `SpouseName`, `DateOfBirth`, `Gender`, `MaritialStatus`, `MaritialDate`, `BloodGroup`, `Mobile`, `Email`, `PersonalEmail`, `CommunicationAddr`, `PermanentAddr`, `City`, `State`, `Pincode`                               | Role-restricted; minimise what each screen and export shows. Blood group is health data.                                                                                                            |
| Family and nominees         | `EmpFamilyDetails` (name, DOB, age, gender, blood group, relation, address, mobile); `EmpNominations` (guardian, address, mobile, e-mail, `IsMinor`)                                                                                                     | Role-restricted; data of people who are not users, so retention needs a rule.                                                                                                                       |
| Salary and tax              | `PAY.SalaryMaster`, `SalaryMasterMonthly`, `PaySlips`, `PaySlipComponents`, `SalaryDeductions`, `OtherSalaryComponents`, `TaxHistory`, `PreEmpSalary`, `OtherIncome`, `ITDeductions`, `Excemptions`, `ITStatement`, `ITProof`, `EmpLOP`; `Salaryadvance` | Payroll role only; never in general exports or logs.                                                                                                                                                |
| Employment judgements       | `EmpExitDetails.Notes`, `IsFitToBeHired`; `EmpResignationDetails.Remarks`; `EmpPreviousCompany.LeavingReason`; `EmpLeave.Reason` (may contain health details)                                                                                            | HR-only; review before migration.                                                                                                                                                                   |
| Files                       | `EmpDocuments.FileName`, `EmpProfilePics.ImageName`, `PAY.ITProof.FilePath`, `Salaryadvance.AttachmentName`, `SUPPORT.Tickets.AttachmentName` (D-12)                                                                                                     | Files must be located, scanned and moved to private storage with tenant-scoped access.                                                                                                              |
| Credentials and access logs | `LOGIN.LoginDetails.Password`, `dbo.SuperUser.Password`, `ActivityLog.IP`                                                                                                                                                                                | Passwords never migrated. IP addresses only under a retention rule.                                                                                                                                 |

`FACT` There is no UAN column. PF is held only as `EmpPayRollDetails.PFNumber`.

`RECOMMENDATION`

- Run profiling on a protected copy of the legacy database and export only counts and patterns, never values (as BR-REF-003 already asks for anonymised results).
- Encrypt staging copies and delete them on a set date after cutover.
- Keep sensitive values out of migration logs and error reports.
- Retention periods for former employees, family members and payroll records need an approved rule. None exists (section 11).

## 7. Stored procedures

`FACT` All 17 procedures, read in full. "Hard-coded" means a literal ID whose meaning depends on lookup rows that are not in the script (BR-REF-003). "No company filter" means the procedure can return or change data of every company.

| Procedure                     | Reads / writes                                                                                                                                                       | Notable behaviour or defects                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                       | Recommendation                                                                                                                                        |
| ----------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- |
| `usp_GetCompanies`            | Reads `Company`, `CompanySettings`                                                                                                                                   | Paged search. Accepts `@CompanyId` but ignores it. Inner join duplicates a company with several settings rows.                                                                                                                                                                                                                                                                                                                                                                                                                                     | Replace with a platform-operator list query, tested.                                                                                                  |
| `usp_GetEmployees`            | Reads `Employee`, `EmpProfessionalDetails`, `EmployeeStatus`                                                                                                         | Filters by company. Searches text dates with `LIKE`. Inner joins hide employees without professional details and duplicate those with several.                                                                                                                                                                                                                                                                                                                                                                                                     | Re-specify as a tenant-scoped employee list with tests for search and paging.                                                                         |
| `usp_GetUsers`                | Reads `Company`, `Employee`, `EmpProfessionalDetails`, `LOGIN.LoginDetails`                                                                                          | No company filter. Hard-coded `RoleTypeId = 2`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | Replace with a platform-operator query based on target roles.                                                                                         |
| `uspEmpCountByDept`           | Reads `Departments`, `EmpProfessionalDetails`, `LOGIN.LoginDetails`                                                                                                  | No company parameter; returns counts for every company. Uses login `IsActive` as "active employee". Right joins can produce rows with a null department.                                                                                                                                                                                                                                                                                                                                                                                           | Replace with a tenant-scoped report query; define "active employee" from employment status.                                                           |
| `uspEmpCountByGrade`          | Reads `EmpGrades`, `EmpProfessionalDetails`, `LOGIN.LoginDetails`                                                                                                    | Same as above.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Same as above.                                                                                                                                        |
| `uspSaveUser`                 | Updates `Employee.Name`                                                                                                                                              | Accepts `@FatherName` but does not save it. No company check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      | Drop. Employee updates are re-specified in the employee module.                                                                                       |
| `uspDeleteEmployee`           | Deletes from 36 tables, then `Employee`                                                                                                                              | Hard delete. No explicit transaction, so earlier deletes stay if a later one fails. Omits 11 tables that reference `Employee` (`CompanySettings`, `EmpLearning`, `EmpNominations`, `EmpProjectAssignment`, `PAY.ITDeclarationSettings`, `PAY.ITProof`, `PAY.PFContributionSettings`, `PAY.PayError`, `Salaryadvance`, `SUPPORT.TicketHandlers`, `SUPPORT.Tickets`), so the final delete fails when any of them has rows. Deletes `EmpFamilyDetails` while `EmpNominations` still references it. Deletes payroll and tax history. No company check. | Drop. Re-specify as deactivation or exit with retention rules (BR-EXT-001); hard deletion only under an approved retention policy, atomic and tested. |
| `uspDeleteCompany`            | Deletes from `Departments`, `EmpDesignation`, `EmpGrades`, `Homewidget`, `PAY.MasterCTCSplitups`, `CompanySettings`, `Company`                                       | Hard delete without explicit transaction. Omits the other 14 tables that reference `Company` (including `Employee`) and ignores rows that reference the deleted departments, designations and grades, so it fails part-way for any company with data.                                                                                                                                                                                                                                                                                              | Drop. Re-specify tenant offboarding (export, suspension, scheduled erasure) as a platform process.                                                    |
| `usp_DeletePayRollForMonth`   | Deletes from `PAY.OtherSalaryComponents`, `SalaryDeductions`, `PaySlipComponents`, `PaySlips`, `TaxHistory`                                                          | Matches month with `LIKE '%' + @MonthYear + '%'`, which can match other months depending on format. No transaction, no company check, no lock check against `PAY.PaySettings.IsLocked`.                                                                                                                                                                                                                                                                                                                                                            | Drop. Payroll reversal is re-specified when payroll rules are approved (BR-PAY-003).                                                                  |
| `usp_PayOverview`             | Reads `PAY.PaySlipComponents`, `PAY.SalaryComponents`, `PAY.PaySlips`, `Employee`, `LOGIN.LoginDetails`                                                              | Hard-coded component 24 (gross) and 25 (deductions). Implicit text-to-date conversion on `MonthYear`. Inner join to logins inflates sums for employees with several logins and drops those with none. `NOLOCK` reads.                                                                                                                                                                                                                                                                                                                              | Replace with a report query over the target payroll model when it exists.                                                                             |
| `usp_SalaryRegister`          | Reads `PAY.PaySlipComponents`, `SalaryDeductions`, `PaySlips`, `OtherSalaryComponents`, `SalaryComponents`, `PaySlipEmpComponents`, `Employee`, `LOGIN.LoginDetails` | Recently edited (header lists optimisations). Rounds all amounts to whole rupees on output, with a comment citing a 12% PF calculation; this is evidence, not an approved rule (BR-PAY-001, BR-PAY-003). Hard-coded components 7, 8, 9 (bank, account, PAN). Uses login name as employee code. Branch 4 can repeat rows if an employee has several payslips in the month.                                                                                                                                                                          | Replace with a report query over the target payroll model; rounding comes from approved configuration.                                                |
| `usp_SalaryExport`            | Reads `PAY.PaySlipEmpComponents`, `PaySlips`, `SalaryDeductions`, `TaxHistory`, `EmpProfessionalDetails`, `Employee`                                                 | Hard-coded components 1, 7, 8, 9, 10 and 13 (professional tax). `CONVERT(varchar(12), ...)` truncates account numbers longer than 12 characters. Month matched with `LIKE`.                                                                                                                                                                                                                                                                                                                                                                        | Replace with a bank-file export specified with the customer's bank format, tested for long account numbers.                                           |
| `usp_LatestMonthlySalary`     | Reads `PAY.SalaryMasterMonthly`, `PAY.SalaryMaster`, `Employee`, `EmpProfessionalDetails`                                                                            | No company filter. Hard-coded components 1, 2, 3, 5, 6, 8.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         | Replace with a tenant-scoped salary-structure query when salary structures are approved (BR-PAY-002).                                                 |
| `PAY.usp_MonthlySalStructure` | Reads `PAY.SalaryMasterMonthly`, `SalaryComponents`, `Employee`, `EmpProfessionalDetails`, `LOGIN.LoginDetails`                                                      | Pivots on description text (`Basic`, `HRA`, `EmployeePF`, ...). Computes gross and monthly CTC as sums of named components; this is evidence of past structure, not an approved formula (BR-PAY-002). Name is `NULL` when the employee code is null. No error handling.                                                                                                                                                                                                                                                                            | Replace when salary structures are approved; formula specified and tested, not copied.                                                                |
| `PAY.usp_YTDSum`              | Reads `PAY.PaySlipComponents`, `OtherSalaryComponents`, `SalaryDeductions`, `SalaryComponents`, `ComponentGroups`                                                    | Labels months from `CreatedDateTime`, not the pay period. Orders by converting `MonthYear` text to `datetime`. Empty `CATCH` block hides errors. No company check.                                                                                                                                                                                                                                                                                                                                                                                 | Replace with a tenant-scoped year-to-date report keyed on pay period.                                                                                 |
| `PAY.usp_YTDSummary`          | Same tables as `PAY.usp_YTDSum`                                                                                                                                      | Fixed to April 2014 to March 2015. Months from `CreatedDateTime`. No company check.                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Drop. Superseded by the year-to-date report above.                                                                                                    |
| `usp_ITDYTD`                  | Reads `Employee`, `EmpProfessionalDetails`, `PAY.ITDeductions`, `PAY.Excemptions`                                                                                    | Joins two halves by employee name, so namesakes are mixed. Hard-coded group 4, exemption item 5 and forms 13 to 18 and 20. Doubles the 80G column with no documented reason. `WHERE ITD.Flag = 1` turns the left join into an inner join. No company filter (returns `CompanyId` instead).                                                                                                                                                                                                                                                         | Drop. Re-specify tax-declaration reports after BR-TAX-001 and BR-TAX-002, keyed on employee ID.                                                       |

`RECOMMENDATION` For every procedure marked "re-specify" or "replace", write the required behaviour as acceptance criteria and tests first, in the owning module. Use the legacy procedure only to find questions to ask. Do not reproduce its defects for compatibility unless BR-REF-001 shows an integration depends on them.

`FACT` No procedure calculates payroll or tax end to end (inventory). That logic was in the application, which has not been supplied (BR-REF-001).

## 8. Module-by-module mapping

`FACT` for the legacy tables listed; `RECOMMENDATION` for what transfers.

| Target module             | Legacy tables                                                                                                                                                                                                                                                                                                                                                                          | What can transfer                                                                                                                                                                                                                | No legacy source                                                                                               | Blockers                                                                                       |
| ------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| Organization and branches | `Company`, `CompanySettings`, `CompanySeal`, `CompanyPolicy`, `Departments`, `DepartmentEmails`, `EmpDesignation`, `EmpGrades`, `Banks`, `Countries`                                                                                                                                                                                                                                   | Company name, contact details, logo and seal files, departments, designations, grades. Free-text `EmpProfessionalDetails.Location` and `EmpPosHistoryLocation.Location` can seed candidate branches for the customer to confirm. | Branches as records, legal entity details                                                                      | BR-ORG-001 (approval to be recorded); duplicate lookups per company                            |
| Employees and exits       | `Employee`, `EmpProfessionalDetails`, `EmpPayRollDetails`, `EmpBankAccounts`, `EmpDocuments`, `EmpEducationalDetials`, `EmpFamilyDetails`, `EmpNominations`, `EmpPassports`, `EmpVisas`, `EmpPreviousCompany`, `EmpProfilePics`, `EmpLearning`, four `EmpPosHistory*`, `EmpResignationDetails`, `EmpExitDetails`, `EmployeeStatus`, `EmpSeperationMode`, `EmpVisaTypes`, `PaymentMode` | Personal, job, family, education, previous employment, identity documents (encrypted), bank details (encrypted), position history after date parsing. Employee code, subject to the decision in section 11.                      | Employee ID sequence state (`CompanySettings.EmpIdPrefix` exists, but no counter)                              | Date profiling (D-02); duplicate codes (D-04); file locations (D-12); BR-EXT-001 for exit data |
| Sign-in                   | `LOGIN.LoginDetails`, `LOGIN.RoleType`, `SuperUser`, `ActivityLog`                                                                                                                                                                                                                                                                                                                     | User-to-employee link, active flag, initial role (after mapping). No passwords.                                                                                                                                                  | Multiple roles, SSO identities, MFA                                                                            | BR-AUTH-001; BR-AUTH-002 (approval to be recorded); `RoleType` export (BR-REF-003)             |
| Leave and holidays        | `EmpLeave`, `EmpLeaveMaster`, `EmpHolidays`, `CompanySettings.EmpLeaves`, `CompanySettings.WeekDays`                                                                                                                                                                                                                                                                                   | Leave request history (dates are real `date` columns); holiday lists after date parsing. Balances only as a read-only opening figure if approved.                                                                                | Leave types as records (`EmpLeave.LeaveType` is free text, `EmpLeaveMaster` has none, D-09), accrual rules     | BR-LVE-001, BR-LVE-002, BR-APR-001; D-11                                                       |
| Projects and timesheets   | `ProjectMaster`, `EmpProjectAssignment`, `EmpTimesheetMaster`, `EmpTimesheetEntry`                                                                                                                                                                                                                                                                                                     | Projects, client names and contacts (clients become records), assignments, timesheet history after matching project names (D-10).                                                                                                | Clients as separate records, tasks as records                                                                  | BR-TIM-001, BR-APR-001; name matching                                                          |
| Assets                    | `AssetsForEmployee`                                                                                                                                                                                                                                                                                                                                                                    | Custody history (type, code, details, issue and return dates).                                                                                                                                                                   | Asset stock, licences, requests                                                                                | BR-AST-001, BR-APR-001; `AssetValue` is text                                                   |
| Salary advances           | `Salaryadvance`                                                                                                                                                                                                                                                                                                                                                                        | Request history as an archive. Outstanding balances only if a recovery rule is approved.                                                                                                                                         | Loan types, interest, schedules                                                                                | BR-LOAN-001, BR-TAX-002, BR-APR-001; `float` amount; free-text `Term`                          |
| Payroll and tax           | 29 `PAY` tables, `PayrollDates`                                                                                                                                                                                                                                                                                                                                                        | Issued payslips and tax history as a read-only archive at most. No slabs, rates, limits or formulas.                                                                                                                             | Approved statutory configuration, reimbursements (BR-CLM-001), gratuity (BR-GRT-001)                           | BR-PAY-001 to BR-PAY-003, BR-TAX-001, BR-TAX-002; lookup contents (BR-REF-003); D-01           |
| Help desk                 | `SUPPORT.Tickets`, `SUPPORT.TicketHandlers`                                                                                                                                                                                                                                                                                                                                            | Ticket history and handler assignments per department.                                                                                                                                                                           | Threaded replies as records (`Tickets` holds one `RepliedEmpId`; `Initial` may mark the first row of a thread) | No module spec in `docs/reference/design/06-modules/` (section 11)                             |
| Settings and widgets      | `CompanySettings`, `Widget`, `Homewidget`, `CompanyPolicy`                                                                                                                                                                                                                                                                                                                             | Policy text and home-page content per company, if the target has an equivalent.                                                                                                                                                  | Most target settings                                                                                           | `CompanySettings.IsTax`, `EmpLeaves`, `WeekDays` meaning unknown                               |

`FACT` `dbo.dummy` has one column and no key. `RECOMMENDATION` Do not migrate it.

## 9. Migration approach and profiling

### 9.1 Options (from BR-REF-003)

| Option                               | Pros                                                                                      | Cons                                                                                                                                                                  |
| ------------------------------------ | ----------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A: migrate all history               | Users keep everything in one place; no second system to keep                              | Largest cleaning effort; payroll history must be reconciled amount by amount (D-01); text dates across 209 columns; ownerless rows; legacy defects become target data |
| B: current records, archive the rest | Cleaning focuses on what is used now; historical payroll stays as issued; smaller cutover | Needs a definition of "current"; archive needs access control, tenant scoping and a retention rule; two places to look for history                                    |
| C: no migration                      | No conversion risk; cleanest start                                                        | Customers re-enter employees; history only in the old system, which must stay available and secured                                                                   |

`RECOMMENDATION` Option B, subject to profiling results and the owner's decision: migrate active employees, their master data, current lookups and open records into the target model; keep issued payroll, tax and closed history as a read-only, tenant-scoped archive that is not used by target calculations. This keeps unapproved payroll logic out of the live system. Choose per tenant if customers differ.

### 9.2 Profiling before design

`RECOMMENDATION` Run these on a protected copy of the legacy database, with a read-only login, returning counts only. All are plain `SELECT` statements against the legacy system. Each query is an example; repeat the pattern for the other columns listed.

P-1 Row counts per table:

```sql
SELECT s.name AS schema_name, t.name AS table_name, SUM(p.rows) AS row_count
FROM sys.tables t
JOIN sys.schemas s ON s.schema_id = t.schema_id
JOIN sys.partitions p ON p.object_id = t.object_id AND p.index_id IN (0, 1)
GROUP BY s.name, t.name
ORDER BY s.name, t.name;
```

P-2 Text date formats (repeat for each text date column; `TRANSLATE` needs SQL Server 2017 or later):

```sql
SELECT TRANSLATE(DateOfJoining, '0123456789', '9999999999') AS pattern, COUNT(*) AS n
FROM dbo.EmpProfessionalDetails
GROUP BY TRANSLATE(DateOfJoining, '0123456789', '9999999999')
ORDER BY n DESC;
```

P-3 Duplicates after trimming and ignoring case (repeat for login name, e-mail, PAN, Aadhaar):

```sql
SELECT d.CompanyId, COUNT(*) AS duplicate_groups
FROM (
  SELECT e.CompanyId, UPPER(LTRIM(RTRIM(p.EmployeeCode))) AS code
  FROM dbo.EmpProfessionalDetails p
  JOIN dbo.Employee e ON e.EmpId = p.EmpId
  WHERE p.EmployeeCode IS NOT NULL
  GROUP BY e.CompanyId, UPPER(LTRIM(RTRIM(p.EmployeeCode)))
  HAVING COUNT(*) > 1
) d
GROUP BY d.CompanyId;
```

P-4 Ownerless and orphaned rows:

```sql
SELECT
  (SELECT COUNT(*) FROM dbo.Employee WHERE CompanyId IS NULL) AS employees_without_company,
  (SELECT COUNT(*) FROM dbo.EmpProfessionalDetails p
     WHERE p.ReportingManagerId IS NOT NULL
       AND NOT EXISTS (SELECT 1 FROM dbo.Employee e WHERE e.EmpId = p.ReportingManagerId)) AS orphan_managers,
  (SELECT COUNT(*) FROM dbo.EmpLeave l
     WHERE NOT EXISTS (SELECT 1 FROM dbo.Employee e WHERE e.EmpId = l.ApproverEmpId)) AS orphan_leave_approvers,
  (SELECT COUNT(*) FROM dbo.EmpLeave l JOIN dbo.Employee e ON e.EmpId = l.EmpId
     WHERE l.CompanyId <> e.CompanyId) AS leave_company_mismatch,
  (SELECT COUNT(*) FROM (SELECT EmpId FROM LOGIN.LoginDetails
     GROUP BY EmpId HAVING COUNT(*) > 1) x) AS employees_with_several_logins;
```

P-5 Amounts that are not whole paise (repeat for each `float` column):

```sql
SELECT COUNT(*) AS rows_total,
       SUM(CASE WHEN ABS(Amount * 100 - ROUND(Amount * 100, 0)) > 0.0001 THEN 1 ELSE 0 END) AS sub_paise_rows
FROM PAY.PaySlipComponents;
```

P-6 Possible Unicode loss in names:

```sql
SELECT COUNT(*) AS rows_total,
       SUM(CASE WHEN Name LIKE '%?%' THEN 1 ELSE 0 END) AS names_with_question_mark
FROM dbo.Employee;
```

`RECOMMENDATION` Also check, by the same method: contradictory approval flags (D-11); timesheet project names that match zero or several projects in the same company (D-10); multiplicity of the one-to-one tables in 3.3; the database collation and SQL Server version (`SELECT SERVERPROPERTY('Collation'), SERVERPROPERTY('ProductVersion')`); and exports of the lookup tables that procedures hard-code (`PAY.SalaryComponents`, `PAY.EmployeeComponents`, `PAY.ComponentGroups`, `PAY.ITDeductionForms`, `PAY.ExcemptionItems`, `LOGIN.RoleType`, `EmployeeStatus`).

## 10. Risk register

Likelihood and impact are `ASSUMPTION`s until profiling results are available.

| #    | Risk                                                                                                                           | Likelihood | Impact | Mitigation                                                                                                            |
| ---- | ------------------------------------------------------------------------------------------------------------------------------ | ---------- | ------ | --------------------------------------------------------------------------------------------------------------------- |
| M-01 | `float` amounts convert to values that differ from issued payslips (D-01)                                                      | High       | High   | Explicit rounding step; reconcile samples against payslips; archive rather than load payroll history (option B)       |
| M-02 | Text dates are unparseable or ambiguous (`dd/mm` versus `mm/dd`) (D-02)                                                        | High       | High   | Profile patterns (P-2); fix one rule per column; report and do not guess ambiguous rows                               |
| M-03 | Records cannot be assigned to a tenant because `Employee.CompanyId` or a table's company is null (D-03)                        | Medium     | High   | P-4; customer assigns or discards; never default to a tenant                                                          |
| M-04 | A record's company differs from its employee's company, or an employee references another company's lookup                     | Medium     | High   | Cross-check during load; composite tenant foreign keys in the target                                                  |
| M-05 | Duplicate employee codes, logins, e-mails or identity numbers block unique constraints (D-04)                                  | High       | Medium | P-3 with case and space normalisation; resolution list for each customer before cutover                               |
| M-06 | Orphaned or text-only references (managers, approvers, project names, user names) (D-05, D-10)                                 | High       | Medium | P-4; match where unambiguous; leave others blank and report                                                           |
| M-07 | Non-Latin names already lost as `?` in `varchar` columns                                                                       | Medium     | Medium | P-6; customer corrects names; target stores UTF-8                                                                     |
| M-08 | Case and trailing-space semantics change, creating duplicate users or failed matches                                           | Medium     | Medium | Normalise on write; case-insensitive uniqueness for login identifiers; tests                                          |
| M-09 | Sensitive data exposed in staging copies, logs or profiling output (D-07)                                                      | Medium     | High   | Counts-only profiling; encrypted staging with a deletion date; no values in logs                                      |
| M-10 | Passwords migrated by mistake, or users locked out at cutover (D-06)                                                           | Low        | High   | No password columns in any extract; invitation or SSO flow tested before cutover                                      |
| M-11 | Legacy roles mapped to the wrong target permissions; `SuperUser` gains tenant access (D-08)                                    | Medium     | High   | Export `RoleType`; approved mapping table; operators created fresh                                                    |
| M-12 | Hard-coded component IDs or payroll procedures are treated as approved rules                                                   | Medium     | High   | Governance rule: evidence only; payroll stays `Blocked` until BR-PAY and BR-TAX entries are approved                  |
| M-13 | Procedure defects reappear in target logic (no company filter, name joins, 80G doubling, account truncation, partial deletes)  | Medium     | High   | Re-specify with tests; tenant-isolation tests on every query; no porting                                              |
| M-14 | Files named in the database cannot be found (D-12)                                                                             | High       | Medium | Inventory the legacy file store; report missing files per employee                                                    |
| M-15 | Leave balances cannot be split by type (D-09) and `EmpLeave.LeaveType` is free text                                            | High       | Medium | Migrate balances only as an approved opening figure, or not at all (BR-LVE-001)                                       |
| M-16 | Contradictory approval states (D-11)                                                                                           | Medium     | Low    | Map to a review status; report counts                                                                                 |
| M-17 | Partial deletions by `uspDeleteEmployee` and `uspDeleteCompany` left fragments of deleted employees or companies               | Medium     | Medium | Detect employees and companies with incomplete data; customer decides                                                 |
| M-18 | Unknown volumes make the cutover window and archive size unpredictable (BR-REF-003)                                            | Medium     | Medium | P-1 first; rehearse the migration on a full copy                                                                      |
| M-19 | Migrated employee codes clash with the new configurable ID format, or the sequence restarts below existing numbers             | Medium     | High   | Decide code policy (section 11); start each tenant's counter above the highest migrated number; uniqueness per tenant |
| M-20 | Source collation and SQL Server version are unknown, so profiling queries or conversion rules behave differently than expected | Medium     | Low    | Query server properties before profiling                                                                              |
| M-21 | Data kept longer, or deleted sooner, than the law or the customer requires                                                     | Medium     | High   | Approved retention rule before any archive or deletion                                                                |

`RECOMMENDATION` M-01 to M-21 refine R-07 in [RISK_REGISTER.md](RISK_REGISTER.md). Link them there when this assessment is approved.

## 11. Open questions

| #    | Question                                                                                                                                            | Register entry                                                         |
| ---- | --------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------- |
| Q-01 | Which migration option applies: A, B or C? Is it the same for every customer?                                                                       | BR-REF-003                                                             |
| Q-02 | What are the row counts, date formats, duplicates and lookup table contents (section 9.2)?                                                          | BR-REF-003                                                             |
| Q-03 | Is the legacy application code or API available, to explain flags such as `Flag`, `Status`, `Lock`, `Initial`, `IsTax`, `WeekDays` and `EmpLeaves`? | BR-REF-001                                                             |
| Q-04 | Can the one-tenant-per-company and one-company-per-user decisions be recorded as approved? **Answered: yes, recorded as approved on 2026-12-05.**   | BR-ORG-001, BR-AUTH-002                                                |
| Q-05 | Which sign-in methods apply at cutover for migrated users (invitation, Google, Microsoft 365)?                                                      | BR-AUTH-001                                                            |
| Q-06 | Do migrated employees keep their legacy employee codes, or receive new IDs in the configured format with the legacy code kept for reference?        | BR-HR-001                                                              |
| Q-07 | For employee-ID sign-in, how is the tenant identified (company code, subdomain or other)? Must e-mail be unique across all tenants?                 | BR-AUTH-004                                                            |
| Q-08 | How do legacy roles in `LOGIN.RoleType` map to target roles?                                                                                        | BR-MIG-001 (needs the BR-REF-003 export first)                         |
| Q-09 | May Aadhaar numbers be stored at all, and if so in what form? What legal basis and notices apply to the other identity numbers?                     | BR-DATA-002                                                            |
| Q-10 | How long must records of former employees, family members, payroll, tax proofs and activity logs be retained, and when must they be erased?         | BR-DATA-001                                                            |
| Q-11 | Should leave balances be migrated as opening figures, and under which leave type?                                                                   | BR-LVE-001                                                             |
| Q-12 | Should open salary advances be migrated with their remaining months, and how are they recovered?                                                    | BR-LOAN-001                                                            |
| Q-13 | Should payroll and tax history be shown to employees and administrators from an archive, and for how many years?                                    | BR-PAY-003, BR-TAX-001 (rules); retention in Q-10                      |
| Q-14 | What time zone were legacy timestamps recorded in?                                                                                                  | None. Technical question for the legacy maintainer (BR-REF-001 owner). |
| Q-15 | Is help desk in scope for the first release, given there is no module spec in `docs/reference/design/06-modules/`?                                  | BR-SCOPE-001                                                           |
| Q-16 | Where are the files named in `EmpDocuments`, `EmpProfilePics`, `PAY.ITProof`, `Salaryadvance` and `SUPPORT.Tickets` stored?                         | BR-REF-003 (proposed extension)                                        |
| Q-17 | Should free-text work locations become branch records?                                                                                              | BR-ATT-001 (branch-level policy option); otherwise a new entry         |
