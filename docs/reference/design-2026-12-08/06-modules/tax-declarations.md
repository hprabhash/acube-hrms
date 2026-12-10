# Tax deduction declarations

**Who:** employees (declare, upload proofs), payroll (review, verify, lock). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-01_tax-declaration-form-124.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-02_tax-declarations-payroll.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-03_investment-proof-verification.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-04_investment-proofs-employee-upload.png`

## Employee: Tax declaration (Form 124 · Tax Year 2026–27)

Lives in My payroll › **Declaration** (09-01) and **Proofs** (09-04).

1. **Regime and PF** (two cards side by side): radio cards with the estimated tax for each regime, "Lower tax" tag, a note on the saving, Save regime; PF contribution Fixed vs 12% of basic, Save PF option. A note explains that on the new regime declarations don't reduce TDS.
2. **Investment declaration card** — a **numbered section navigator** on the left (250px; becomes a horizontal scroller below 1100px) and the form on the right:
   1. 80C investments — sub-line "₹95,600 of ₹1,50,000"
   2. Other deductions — "80DD, 80DDB, 80E, 80G"
   3. House rent — "₹25,000 a month" / "Not declared"
   4. Home loan
   5. Other income
   6. Previous employer — "Added" / "Not applicable"

   Every section uses the **same form layout**: a section heading + one-line description, then fields with label above, input, hint below, on a 2-column grid aligned to the top (18px row gap, 20px column gap).
   - **80C:** usage bar (used of ₹1,50,000, "₹54,400 more can be claimed") beside the heading; 14 items in a 2-column list, each row = number · label (+hint) · 156px rupee input. Provident Fund is a locked read-only value (dashed field with lock icon) — deducted from salary.
   - **Other deductions:** one list; each row = section code tag (80DD…) · label + limit · 200px input.
   - **House rent:** monthly rent (hint about landlord PAN above ₹1 lakh/yr), **city as two option cards** ("Metro city · 50% of basic" / "Other city · 40% of basic"), landlord name; HRA exemption summary on the right (three amounts, lowest is exempt).
   - **Home loan:** interest (Section 24(b) hint) and lender.
   - **Other income:** savings interest (80TTA hint), FD interest, rental income, any other; total row.
   - **Previous employer:** a bordered switch row; when on, income after exemptions, PF, PT, tax deducted.
   - Sticky footer: total declared · estimated tax (regime) · Previous / Next · **Save declaration**.
3. **Proofs** (Jan–Feb, 09-04):
   - Top card: progress ring (submitted of required), deadline in warning colour ("closes 15 Jan 2027 · 44 days left"), what happens if you don't upload, and three tips.
   - **One card per declared item:** status pill, Declared and Verified amounts, proof amount input, a dashed **upload drop zone** that becomes a file chip with remove, footer hint + **Submit proof** (disabled until amount and file are present).
   - **Other sections** list for undeclared sections with "Go to declaration".
   - TDS uses declared amounts until verified. Proof higher than declared → HR verifies up to the eligible limit.

## Payroll

- Declarations table: regime split, submitted/pending counts, deadline.
- **Proof verification queue:** declared vs proof vs verified amounts, documents viewer, and Verify / Partially verify / Reject with a reason.
- Locks declarations after the window closes. Changes after that are a payroll-only edit with a reason.

## Rules
- Window dates and section limits come from Payroll settings (Deduction limits tab).
- Section labels are pending CA confirmation of the new Act's numbering.
