# Indian payroll and statutory management

> **Candidate r1 (X-28, X-32):** payroll stays blocked until its rules are approved. All figures, rates and thresholds are illustrative (KNOWN-GAPS C4, C7). Employee payroll route: `/me/payroll` with `?tab=` (X-28, owner decision, 2026-12-08; `05-interactions/navigation-flows.md` §7).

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
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-14_my-payroll-year-to-date.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/08-15_payroll-reports-cost-by-department.png`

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

The run page is split into three cards so nothing competes for attention:

1. **Header card** (§27): title "November 2026 payroll", subtitle, then compact **meta chips** (run ID, pay date, disbursal, employees, attendance lock) and a lock chip ("Locked" — tooltip "unlock needs admin approval"). Actions: Payroll register, Off-cycle run, Approve run. **Tabs** inside the card: Review · Employees · This month's changes · Statutory.
2. **Steps card:** Inputs → Compute → Statutory → Review → Approve (finance sign-off) → Disburse, with the current step highlighted.
3. **Stats card** (§28): gross earnings, employee deductions, net pay, employer contributions.

**Tabs:**
- **Review:** an alert summarising blockers, then a grid of check cards (missing bank/PAN, LOP, joiners prorated, holds, TDS proofs pending, claims added, loans recovered). Each card has a count, a one-line explanation and an action.
- **Employees:** register preview, boxed table.
- **This month's changes:** Variable pay (add/import; locks with the run) · Arrears (auto from backdated revisions; earlier-year arrears flagged for relief) · On hold (computed and taxed, not paid; Release adds to the next bank file) · Variance vs last month.
- **Statutory:** EPF, ESI, PT, TDS with employee/employer share and due dates.

After approval: Accounting journal (Tally/Zoho Books) and Bank advice. **Bank advice export** demonstrates the error/retry pattern: the first attempt times out with "Nothing was exported", Retry succeeds.

## Salary structures

Header and tabs (Templates · Employees) in one header card (§27); the employees table is boxed (§29) with narrower columns so it fits 1440px without scrolling.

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

Header and tabs in one header card (§27); tables boxed (§29).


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

**Full-width page** (no max content width) because the tables are wide; the table runs edge to edge inside its card.

- **Report context card:** report title and description; a month segmented control (or an employee select for Year to date); export group **Excel · PDF · CSV**; 4 KPIs; a cost-mix bar and a small bar chart where relevant.
- **Tabs:** Salary register · **Cost by department** (new) · Salary structure · Tax declarations · Year to date · Gratuity liability.
  - **Cost by department:** gross, employer cost and headcount per department with share bars.
  - **Gratuity liability:** total, provision in books, shortfall; tabs All / Eligible now / Eligible within a year.

## Statutory filings
- Due / filed / all filings: PF ECR, ESI, PT, TDS deposit, **Form 138**, LWF.
- "Prepare" generates the upload file in the authority's format (ECR .txt, ESIC .xls, LWF form) and marks it ready to file.
- Challans for the month, and a compliance calendar (.ics).

## Employee payroll hub ("Payroll" in My records)

- Header and tabs in **one header card** (§27). Tabs: Overview · Payslips (count) · Salary · **YTD** · **Declaration** · **Proofs** (count) · Tax statement · Form 16 · Advance.
- **Overview:** pay card, next actions list (regime chosen, investments declared, proofs due).
- **Payslips:** PDF password = PAN in capitals.
- **Salary:** CTC donut, revision history, **Voluntary PF** choice.
- **YTD** (08-14):
  - Stats card: Earned (Apr–Nov), Deductions so far, Net received, Projected net for the year.
  - **Net pay, month by month** bar chart: paid months solid, projected months dashed outline; legend Paid / Projected.
  - **Year-to-date table** in a card: 12 month columns + Total, grouped Earnings / Deductions with totals and a highlighted Net income row. **Fits the card at ≥1200px with no horizontal scrollbar** (label column 150px, month columns equal, amounts without ₹, Total lightly shaded). Below 1200px it scrolls with the label column pinned.
- **Declaration** — see tax-declarations.md.
- **Proofs** — see tax-declarations.md.
- **Tax statement**, **Form 130 / 16**, **Advance** (salary advance).
- The tax calculator implements both regimes:
  - **New regime:** slabs, ₹75k standard deduction, rebate up to ₹12L.
  - **Old regime:** HRA, 80C up to ₹1.5L, home loan interest up to ₹2L.
  - Cess 4%.

## Reimbursements
- **Employee:** tax-free benefit cards with limits (fuel ₹1,600/month, phone & internet ₹1,000/month, LTA ₹30,000/year, books ₹6,000/year) and a claims table.
  - **New claim** drawer: blocks claims over the limit and tax-free claims without a bill.
- **Manager:** team claims with approve and bulk approve.
- **Payroll:** To verify / All claims / Policy (owner of claim limits).
