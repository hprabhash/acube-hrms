# Statutory output formats: check against sources (2026-12-17)

Scope: the four outputs of IMP-178 and IMP-179 (commits d392c94, 69285bb), compared field by field with the sources that could be reached on 2026-12-17. The code read:

- `apps/api/internal/payroll/filings/filings.go`
- `apps/api/internal/payroll/filings/form130.go`
- `apps/api/internal/payroll/statutory_outputs.go`
- the golden files in `apps/api/internal/payroll/filings/testdata/`
- the engine in `apps/api/internal/payroll/statutory/statutory.go` and `defaults.go`, which supplies the amounts the writers print.

Background: KL-153 to KL-158, section 10 of `.project/implementation/PAYROLL_STATUTORY_SOURCES.md`, and "IMP-178 and IMP-179: as built" in `IMPLEMENTATION_DECISIONS.md`.

**No compliance is claimed. Every verdict below is provisional.** Almost every official page was unreachable, so most findings rest on secondary sources, each labelled as such. The CA must confirm each format against the portal's own template before any file is filed or uploaded.

## Access log (all attempts on 2026-12-17)

| URL | Result |
|---|---|
| https://epfindia.gov.in/site_docs/PDFs/OnlineECR_PDFs/ECR_ForEmployers_FileStructure.pdf | Connection refused |
| https://www.epfindia.gov.in/site_docs/PDFs/EPFOUnifiedPortal/Introduction_ECR2.0.pdf | 301 to epfo.gov.in, then 404 |
| https://www.epfindia.gov.in:443/site_docs/PDFs/EPFOUnifiedPortal/FAQs_ECR2.0.pdf | 301 to epfo.gov.in, then 404 |
| https://www.epfindia.gov.in/site_docs/PDFs/OnlineECR_PDFs/ECR_ForEmployers_FileStructure--OLD.pdf | 301 to epfo.gov.in, then 404 |
| https://www.epfo.gov.in/site_docs/PDFs/OnlineECR_PDFs/ECR_ErrorCodesList_14042012.pdf | 404 |
| web.archive.org copies | Fetch tool not allowed |
| https://www.incometaxindia.gov.in/documents/d/guest/form-130-faqs | 403 |
| https://www.incometaxindia.gov.in/w/form-no.-130 | 403 |
| https://www.incometaxindia.gov.in/w/rule-215-1 | 403 |
| https://www.incometaxindia.gov.in/documents/d/guest/notification-no-121-2026-pdf | 403 |
| A direct download with a browser user agent | Refused by this session's permission policy; not tried again |
| https://pt.kar.nic.in/ptemp_pgrs/FAQ | Host not found |
| https://ptax.karnataka.gov.in/ | 403 |
| https://erajyapatra.karnataka.gov.in/2025/8459.pdf | 404 |
| https://indiacode.gov.in/bitstream/123456789/6864/1/35_of_1976_(e).pdf | Redirects to the home page; no text |
| ESIC | No upload template or reason-code list found on esic.gov.in or esic.in. The Employers Booklet, read 2026-12-16, has no file format. |

Search-engine extracts of official pages were seen for two documents, but the pages themselves could not be opened, so they count as unverified quotes:

- EPFO file-structure document (epfindia.gov.in): "The separator between fields should be #~# ( hash tilda hash)" and "plain text format and will consist of DETAILED lines (one line for each member)".
- EPFO ECR 2.0 notes: "EPF wages cannot be more than the Gross wages"; "In case the wages declared is 0 ... the NCP should be equal to the number of days of the month. Half days are not allowed"; "No decimals allowed".

## 1. EPFO ECR text file (`filings.ECR`)

**Sources**

| Source | Kind | Accessed |
|---|---|---|
| EPFO file-structure PDF and ECR 2.0 Introduction and FAQs (URLs above) | Official | 2026-12-17; unreachable (refused or 404); search-engine extracts only |
| https://docs.frappe.io/hr/india-payroll/employee-provident-fund.md | **Secondary** (Frappe HR) | 2026-12-17 |
| https://discover.oreateai.com/discover/epfo-ecr-file-format-complete-11column-structure-and-text-file-creation-guide | **Secondary**; cites EPFO's "Electronic Challan cum Return Version II" document but does not quote it | 2026-12-17 |
| https://www.scribd.com/document/411212314/Ecr-Help-File | **Secondary**, uploader-hosted; field list only | 2026-12-17 |

**What matches**

- The 11 fields, in this order: UAN, member name, gross wages, EPF wages, EPS wages, EDLI wages, EPF contribution (EE), EPS contribution, EPF-EPS difference (ER), NCP days, refund of advances (`filings.go:189-190`). This matches every secondary source and the EPFO extract.
- The `#~#` separator (`filings.go:194`); one line per member; no header line. These match the EPFO extract and the secondary sources.
- Whole rupees, rounded half up (`filings.go:120-125`).
- ER share = EE share − EPS contribution (engine, `statutory.go:154-161`). Golden: 3000 − 2083 = 917, 1080 − 750 = 330, 1800 − 1250 = 550.
- NCP days are whole numbers with no half days (`filings.go:183-186`).
- A member with zero wages gets NCP days equal to the days in the month (`filings.go:181-182`). NCP days never exceed the days in the month (`filings.go:188`).
- EPF wages never exceed gross wages.
- The refund of advances is 0.
- EDLI wages equal EPF wages up to the ceiling. The ECR carries no EDLI contribution field, which is correct for ECR 2.0.

**Mismatches**

| # | Location | Code does | Per source | Severity |
|---|---|---|---|---|
| E1 | `filings.go:175-178`; engine `statutory.go:148-166` (EPS is charged for every PF member) | EPS wages = EPF wages whenever the run charged EPS, and the engine always charges EPS. | EPS wages must be 0, and the whole 12% employer share goes to EPF, for a member past 58 and for a non-EPS member (for example a joiner above the ceiling; see section 2 of the sources file for G.S.R. 847(E)). Secondary: the oreateai guide says "0 if the employee is over 58 or has opted out of EPS". | **High**: wrong EPS and ER amounts for those members. Already known as KL-154; open until IMP-187. |
| E2 | `filings.go:179-187`; KL-154 | NCP days are the loss-of-pay days only. | NCP days are "the number of days in the month for which wages are not due" (EPFO file-structure extract). That includes the days before joining and after leaving. | **Medium**: under-reports NCP days for joiners and leavers, which affects pensionable service. The file is not rejected. |
| E3 | `filings.go:189` (EPS and EDLI wages use `epf`, not min(epf, ceiling)) | Correct today only because the engine caps PF wages at the ceiling (`statutory.go:153`). | EPS and EDLI wages are capped at the ceiling even where EPF wages are higher (employer contributing on higher wages; secondary: Frappe, oreateai). | **Low** (latent): becomes wrong if a "PF on actual wages" option is ever added. |
| E4 | `filings.go:195` | Every line, including the last, ends with "\n". | Secondary (oreateai): "No blank lines at the end of the file". Whether a final newline counts as a blank line is not stated officially. | **Low**: unverified. Test one upload in the portal. |

**Could not be verified**

- The official file-structure PDF and the ECR 2.0 Introduction and FAQs could not be opened (404 or refused). The separator, the no-header rule, line endings, encoding and any trailing-delimiter rule therefore rest on search extracts and secondary sources. The secondary guide contradicts itself on a trailing `#~#`.
- The ₹25,000 ceiling from 17 Sep 2026 (S.O. 5109(E)) was not re-checked today. It rests on the 2026-12-16 reading recorded in section 2 of the sources file. The secondary sources still say ₹15,000 because they predate the change.
- The ECR arrear file is not produced (KL-154).

**Verdict: mismatches found** (E1 known, E2 known, E3 latent, E4 unverified). The format itself (fields, order, separator) agrees with every source reached, but no official document was read in full.

## 2. ESIC monthly contribution register (`filings.ESIRegister`)

**Sources**

| Source | Kind | Accessed |
|---|---|---|
| esic.gov.in / esic.in | Official | No template or reason-code list found; the Employers Booklet (read 2026-12-16) has none |
| https://www.zoho.com/en-in/erp/help/analytic-reports/payroll-reports/statutory-reports/esic-return-report.html | **Secondary** | 2026-12-17 |
| https://docs.pockethrms.com/report-generation/esi-return-file | **Secondary** | 2026-12-17 |
| Search extracts of an old "MC Template" copy on Scribd (scribd.com/doc/48857627) and of a greytHR community post | **Secondary**; the page itself returned 404 | 2026-12-17 |
| support.paybooks.in (exit codes 2, 3, 5, 10) | **Secondary**, search extract only; the page returned 403 | 2026-12-17 |

**The upload template, per the secondary sources.** It has six columns, in this order:

1. IP number (10 digits)
2. IP name
3. Number of days for which wages were paid or payable
4. Total monthly wages
5. Reason code for zero working days (numeric; 0 for all other reasons)
6. Last working day (dd/mm/yyyy or dd-mm-yyyy)

The file is saved as Excel 97-2003 (.xls) with every column as text. The portal computes the contributions itself.

**What matches**

- The IP number, IP name, days, total monthly wages, reason code and last working day are present.
- The last-working-day format dd/mm/yyyy (`filings.go:267`).
- Reason code 0 for an ordinary row and 2 for left service (`filings.go:265-267`).
- Contributions rounded up to the next rupee (engine, `statutory.go:213-226`). This matches the ESI practice as recorded, but no official text was read today.

**Mismatches**

| # | Location | Code does | Per source | Severity |
|---|---|---|---|---|
| S1 | `filings.go:52` (format name "in the ESIC upload's column order"), `filings.go:250-251`, `273-274` | 9 columns: IP number, IP name, **employee code**, days, wages, **employee contribution**, **employer contribution**, reason code, last working day. | 6 columns in the order above. There is no employee code and there are no contribution columns: the portal computes them. | **Medium**: the CSV cannot be uploaded as it is, and the format name claims the upload's column order, which is wrong. The file is labelled a register (KL-153), so this is a naming and format issue. |
| S2 | `filings.go:222-227`, `273` (`days(m.PaidTenths)` can print "20.5") | Days paid may hold a half day. | Days must be whole numbers; fractions are rounded up (secondary: PocketHRMS). | **Medium**: the portal would reject the value. |
| S3 | `filings.go:265-267` | A leaver in the month gets reason 2 and a last working day even when days paid > 0 (golden: Chitra Menon, 20 days, reason 2). | The sources conflict. The old MC template says "Last working day should be mentioned only if 'Number of days wages paid/payable' is '0'". Zoho says the last working day applies "if the employee exited during the selected month". | **Low**: unverified; follow the template's guidance sheet. |
| S4 | `filings.go:268-272`; KL-155 | A zero row's reason code is left blank. | The secondary sources say the template has a longer list of codes: 0 without reason, 1 on leave, 2 left service, 3 retired, 4 out of coverage, 5 expired, 6 non-implemented area, 10 retrenchment, plus others. These are taken from vendor pages and the template copy. The last working day is required for 2, 3, 4, 5 and 10 (secondary: PocketHRMS, Paybooks). | **Low**: blank is deliberate and comes with a warning. The full list is unverified officially. |
| S5 | `filings.go:282` (CSV) | Writes CSV. | The portal takes .xls with every column as text (secondary). | **Low**: already in KL-153. |

**Could not be verified:** the template itself and its guidance sheet; the full list of reason codes; whether Total monthly wages takes paise; the ESIC circular on zero-day rows, reported by legalitysimplified.com (403).

**Verdict: mismatches found** (S1, S2) and **unverifiable** on any official source.

## 3. Karnataka Professional Tax register (`filings.PTRegister`)

**Sources**

| Source | Kind | Accessed |
|---|---|---|
| Karnataka Act No. 33 of 2025, Gazette Extraordinary 15 Apr 2025, notification DPAL 08 SHASANA 2025 | **Primary text, secondary host**: the Gazette PDF on https://taxguru.in/wp-content/uploads/2025/04/Karnataka-PT-Amendment-Act-2025_compressed-1-4.pdf. Its text was decoded locally. The official erajyapatra copy returned 404. | 2026-12-17 |
| https://www.greythr.com/wiki/compliances/karnataka-form-5a-monthly-profession-tax-statement/ | **Secondary**; looks out of date (gives a ₹10,000 threshold) | 2026-12-17 |
| pt.kar.nic.in, ptax.karnataka.gov.in, India Code | Official | Unreachable (host not found, 403, redirect) |

**What the Act text says (read):** from 1 April 2025, serial number 1 of the Schedule, column (3), reads "(i) Rs.200-00 per month (except for the month of February); (ii) Rs.300-00 for the month of February". Only column (3) is amended, so the salary threshold in column (2) is the earlier one, which was not read today.

**What matches**

- ₹200 a month and ₹300 in February (`defaults.go:65-67`; the register prints the run's amounts). This makes ₹2,500 a year, the Art. 276(2) cap.
- The threshold of ₹25,000 and above (`defaults.go:67`, `Above: Rupees(25000) - 1` in paise). This agrees with every secondary source. Column (2) itself was not read.
- The register's monthly due date, the 20th of the next month, agrees with the secondary greytHR page and with s.6A as recorded on 2026-12-16.

**Mismatches**

| # | Location | Code does | Per source | Severity |
|---|---|---|---|---|
| P1 | `filings.go:344-346` | Always prints the 20th of the next month as the due date, and only mentions the quarterly rule in a note. | Where the month's tax is ₹5,000 or less, the statement is due within 20 days of the quarter's end (s.6A(1) as recorded; greytHR). | **Low**: the note covers it; the date is wrong for quarterly filers. |
| P2 | `filings.go:298-305`, `334-343` | Its own layout: one row per employee, then totals by amount. | Form 5-A is filed and printed on e-PRERANA. Its fields were not read: secondary pages describe it only as "salary and wages paid to employees and the amount of tax deducted". | **Low**: no rejection risk, because it is a register, not an upload (KL-153). |

**Could not be verified:** the Form 5-A layout; the e-PRERANA input; column (2) of serial 1 (the threshold) in the official text; the age-65 exemption in the official text.

**Verdict: rates verified against the Act's text on a secondary host; the format is unverifiable.**

## 4. Form 130 Part B/C draft (`filings.ComputeForm130`, `filings.Form130PDF`)

**Sources**

| Source | Kind | Accessed |
|---|---|---|
| incometaxindia.gov.in: the Form 130 FAQs, the form page, rule 215 and Notification 121/2026 | Official | 403 on every page. The project's own reading of rule 215 is dated 2026-12-16. |
| https://kpmg.com/xx/en/our-insights/gms-flash-alert/2026/flash-alert-2026-081.html | **Secondary** | 2026-12-17 |
| https://taxguru.in/?p=1029518 (rule 215 extract from the draft Rules) | **Secondary** | 2026-12-17 |
| https://taxguru.in/income-tax/form-130-tds-certificate-salary-replacing-form-16.html | **Secondary** | 2026-12-17 |
| https://www.caclubindia.com/articles/form-130-income-tax-act-2025-55768.asp | **Secondary** | 2026-12-17 |
| https://www.businesstoday.in/personal-finance/tax/story/you-may-not-receive-form-16-anymore-from-your-employer-heres-why-itr-filing-2026-522265-2026-03-25 | **Secondary** | 2026-12-17 |

**What the secondary sources agree on**

- Form 130 replaces Form 16 from tax year 2026-27. The Income-tax Rules 2026 were notified on 20 Mar 2026 (KPMG). It has three parts, where Form 16 had two.
- **Part A**: the employer's name, address, PAN and TAN; the employee's name, address and PAN; the tax year; the period of employment.
- **Part B**: the amount paid or credited; TDS deducted (with surcharge and cess); TDS deposited, by quarter, with the receipt numbers of the Form 138 statements.
- **Part C, Annexure I**: gross salary (basic, allowances, perquisites, profits in lieu of salary); exemptions (HRA, LTC); the standard deduction and professional tax; income under salaries; other heads reported by the employee; gross total income; Chapter VIII deductions (s.123 in place of 80C, and others); total income; tax with surcharge and cess; relief; net tax; TDS.
- The form is generated from the portal (TRACES) after the Form 138 statements are processed. It cannot be prepared offline. Due 15 June after the tax year (taxguru extract of rule 215).

**What matches**

- The draft is never presented as the certificate. It says the certificate is generated from the portal (`form130.go:136`, `212-213`).
- Part B is a quarterly summary of salary paid and TDS (`form130.go:236-241`).
- Part C is a computation from salary to tax, cess, TDS and balance (`form130.go:243-276`).
- Part A-type details are present: employer, PAN, TAN, employee, masked PAN (`form130.go:219-234`).

**Mismatches**

| # | Location | Code does | Per source | Severity |
|---|---|---|---|---|
| F1 | `form130.go:277` ("shown; not deducted above"); the computation at `form130.go:95-101` passes no PT; KL-156 | Professional tax is shown but not deducted from salary income under the old regime. | Part C lists professional tax with the deductions from salary (taxguru, caclubindia). Under the 1961 Act the old regime allowed it and the new regime did not. The section in the 2025 Act was not read officially. | **High** for old-regime employees: taxable income and tax are overstated by up to ₹2,500 of income. It is an open item in KL-156; the CA must confirm. |
| F2 | `statutory_outputs.go:280-284` (tax years 2000 to 2100 accepted) | Prints "Form No. 130" for any tax year, including 2025-26 and earlier. | Form 130 applies from tax year 2026-27. Earlier years are Form 16 under the 1961 Act (secondary sources; rule 215 per the project's 2026-12-16 reading). | **Medium**: the wrong form name and wrong rules for earlier years. Refuse years before 2026, or label them Form 16. |
| F3 | `form130.go:236-241` | Part B gives paid and TDS by quarter only. | Part B also shows TDS deposited and the Form 138 receipt numbers by quarter. | **Low**: a draft; the portal fills these in. |
| F4 | `form130.go:219-234` | No period of employment, employee address or tax-year field in the Part A-type block. The tax year is in the intro text. | Part A has the period of employment (from and to) and the employee's address. | **Low** |
| F5 | `form130.go:244-260` | Order: gross, not taxable, salary chargeable, standard deduction, 80C, home-loan interest, HRA exempt, then add other income. No breakdown of gross salary and no relief line. | Order: gross salary (broken down) → exemptions (HRA and others) → standard deduction and PT → income under salaries → other heads (house property) → gross total income → Chapter VIII deductions → total income → tax → relief → TDS. | **Low**: presentation in a draft. The total is unaffected apart from F1. |
| F6 | `form130.go:252` ("section 80C") | Uses the section numbers of the 1961 Act. | The 2025 Act numbers apply: s.123 in place of 80C (secondary). | **Low** |

**Could not be verified:** the notified form itself, with its rows and annexures (403); rule 215's text today (403; the project's 2026-12-16 reading stands); the 2025 Act's treatment of professional tax; whether an employer may hand out any part outside the portal.

**Verdict: mismatches found** (F1 to F6) on secondary sources only. The official form is **unverifiable** from this session.

## Summary

| Output | Verdict | Highest severity |
|---|---|---|
| EPFO ECR | Mismatches found (format agrees with every source; the official PDF was not read) | High (E1, known KL-154) |
| ESIC register | Mismatches found; no official source | Medium (S1, S2) |
| Karnataka PT register | Rates verified on the Gazette text (secondary host); format unverifiable | Low |
| Form 130 draft | Mismatches found on secondary sources; official form unverifiable | High (F1, known KL-156) |

To do: the CA checks each file against the portal's downloaded template: the EPFO file-structure PDF, the ESIC sample template with its guidance sheet, e-PRERANA's Form 5-A, and Form 130 from TRACES. Retry the official URLs from a browser; several refuse automated fetches.
