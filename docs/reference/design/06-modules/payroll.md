# Indian payroll and statutory management

**Who:** payroll role (full), HR (salary structures read/write), finance (reports), employees (own payroll hub). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-01_payroll-run-november-2026.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-02_salary-structures-templates.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-03_salary-structures-employees.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-04_salary-structures-adjust-one-employee.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-05_payroll-settings-statutory-epf.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-06_payroll-settings-pay-schedule.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-07_payroll-settings-salary-components.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-08_payroll-settings-payslip-letter-templates.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-09_payroll-reports-salary-register.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-10_statutory-filings.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-11_my-payroll-overview.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-12_reimbursements-employee.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-13_reimbursements-payroll-verification.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/14-02_payroll-reports-gratuity-liability.png`

## Legal basis (as designed, Dec 2026) — confirm with ACube's CA

- **Income-tax Act, 2025, in force from Tax Year 2026–27.**
  - UI labels say "Tax Year 2026–27".
  - The TDS certificate on salary is **Form 130**; Form 16 is kept for FY 2025–26 and earlier.
  - The quarterly TDS return is **Form 138 (was 24Q)**; the declaration form is **Form 124 (was 12BB)**.
  - Deduction section numbers (80C, 80D, 24(b)…) are still shown with the old names pending confirmation of the new references.
- **Labour codes (in force 21 Nov 2025):**
  - "Wages" must be at least 50% of total pay. Templates set Basic at 50% of CTC, and the wage test shows in Salary structures.
  - Gratuity for fixed-term staff after 1 year.
- **HRA metro list (old regime)** now includes Bengaluru, Hyderabad, Pune and Ahmedabad.

## Payroll run (monthly)

- **Stepper:** Inputs (attendance, LOP, variable pay) → Compute → Statutory (EPF, ESI, PT, TDS) → Review → Approve (finance sign-off) → Disburse (bank advice and payslips).
- **Header:**
  - month badge "open for changes" / "locked · unlock needs admin approval";
  - buttons: Payroll register, Off-cycle run, Accounting journal (Tally/Zoho Books, after approval), Bank advice (after approval), **Approve run**.
- **KPIs:** gross earnings, employee deductions, net pay, employer contributions.
- **Statutory contributions table:** EPF, ESI, PT, TDS with employee/employer share and due dates.
- **Review before approval:** errors (missing bank/PAN), LOP, joiners prorated, holds, TDS proofs pending, claims added, loans recovered.
- **This month's changes** (tabs):
  - **Variable pay:** add or import overtime, commission, incentive, night shift, spot award or one-time deduction. It locks with the run.
  - **Arrears:** auto-calculated from backdated revisions. Earlier-year arrears are flagged for arrears tax relief.
  - **On hold:** held salary is computed and taxed, not paid; Release adds it to the next bank file.
  - **Variance vs last month:** joiners, revisions, variable pay, arrears, reimbursements, LOP, leavers, with the net change.
- **Employee payroll table** (register preview).

**Bank advice export** demonstrates the error/retry pattern: the first attempt times out with "Nothing was exported", Retry succeeds.

## Salary structures

- **Templates tab:**
  - 4 templates: Standard · salaried, Leadership · with benefits, Standard · ESI eligible, Interns · stipend.
  - Component rules: Basic 50% of CTC; HRA 50% of basic (metro); optional components; special allowance as the balancing figure; employer PF capped at a ₹15,000 wage; employer ESI.
  - A live preview for any CTC, and the **wage test** result.
  - **Applies to:** positions (designation · grade) with CTC range and headcount.
  - **Optional components** switches.
  - Duplicate, Publish new version (from a date; custom employees keep overrides), New template.
- **Employees tab:** template, CTC, position range check (Within/Above/Below), number of custom changes. Quick filters: Customised, Outside range.
- **Adjust one employee (editor):**
  - template, annual CTC, effective date;
  - range message, plus approval if out of range;
  - a wage-test message;
  - a component table (template amount vs this employee's amount, CUSTOM tag, Reset);
  - optional component chips;
  - "Add component for this employee" (retention, shift, relocation, joining bonus; with an until date);
  - take-home preview;
  - reason (required), then Save revision / **Send for approval** (CFO when out of range).
  - Overrides that exceed CTC block saving.

## Payroll settings (6 tabs)

1. **Statutory** (switcher):
   - **EPF:** establishment code, 12% + 12% with the EPS 8.33% split, PF wage cap, admin and EDLI 0.5% + 0.5%, employer share in CTC, pro-rata, **VPF allowed**.
   - **ESI:** code, 0.75% / 3.25%, ₹21,000 limit (₹25,000 for employees with disability), contribution periods.
   - **Professional Tax:** registrations, cycles, slab table for Tamil Nadu (half-yearly) and Karnataka (monthly, ₹300 in February).
   - **Labour Welfare Fund:** Tamil Nadu and Karnataka, ₹20 employee + ₹40 employer a year, deducted in December.
   - **Statutory bonus:** 8.33–20% on ₹7,000 or minimum wage; off by default (ACube pays a Deepavali bonus).
   - Each has an Enabled switch and an Edit drawer with a reason.
2. **Pay schedule:**
   - work week day picker (Sun–Sat);
   - salary calculation: actual days in month, or fixed days (26/30);
   - pay date: last day, or day N;
   - a preview for December: working days, per-day pay, joiner proration and the actual pay date (moved earlier for weekends and holidays).
3. **Components:** tabs for Earnings, Deductions, Benefits, **Perquisites** and Reimbursements.
   - Columns: type, calculation, consider for EPF, consider for ESI, taxable, status.
   - Statutory rows link to the Statutory tab. Reimbursement rows link to Reimbursements › Policy (single owner).
4. **Income tax slabs:** grouped by regime.
5. **Deduction limits**
6. **Templates:**
   - **Payslips:** regular and final settlement, each with show/hide options and a live paper preview.
   - **Letters:** salary certificate, revision, bonus.
   - **Joining & exit letters:** offer, appointment, relieving, experience.
   - All letters show the placeholders and a sample PDF download.

## Payroll reports
- **Salary register** (by month).
- **Salary structure.**
- **Tax declarations summary.**
- **Year to date** (per employee, grouped earnings/deductions).
- **Gratuity liability:** total, provision in books, shortfall, eligible-now and soon tabs.
- Export to Excel.

## Statutory filings
- Due / filed / all filings: PF ECR, ESI, PT, TDS deposit, **Form 138**, LWF.
- "Prepare" generates the upload file in the authority's format (ECR .txt, ESIC .xls, LWF form) and marks it ready to file.
- Challans for the month, and a compliance calendar (.ics).

## Employee payroll hub ("Payroll" in My records)

- **Tabs:**
  1. Overview
  2. Payslips (PDF password = PAN in capitals)
  3. Salary: CTC donut, revision history, **Voluntary PF** choice
  4. YTD summary
  5. **Tax declaration (Form 124)** with regime comparison and sections, incl. **Other income**
  6. Proof submission
  7. Tax statement
  8. **Form 130 / 16**
  9. Salary advance
- The tax calculator implements both regimes:
  - **New regime:** slabs, ₹75k standard deduction, rebate up to ₹12L.
  - **Old regime:** HRA, 80C up to ₹1.5L, home loan interest up to ₹2L.
  - Cess 4%.

## Reimbursements
- **Employee:** tax-free benefit cards with limits (fuel ₹1,600/month, phone & internet ₹1,000/month, LTA ₹30,000/year, books ₹6,000/year) and a claims table.
  - **New claim** drawer: blocks claims over the limit and tax-free claims without a bill.
- **Manager:** team claims with approve and bulk approve.
- **Payroll:** To verify / All claims / Policy (owner of claim limits).
