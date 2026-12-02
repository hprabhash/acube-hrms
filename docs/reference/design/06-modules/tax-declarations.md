# Tax deduction declarations

**Who:** employees (declare, upload proofs), payroll (review, verify, lock). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-01_tax-declaration-form-124.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-02_tax-declarations-payroll.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/09-03_investment-proof-verification.png`

## Employee: Tax declaration (Form 124 · Tax Year 2026–27)

1. **Regime choice:** new (default) or old, with a side-by-side estimate (e.g. new ₹1,37,280 vs old ₹2,33,220) and a recommendation of the lower one. The choice can be changed until the declaration window closes.
2. **Sections** (old regime):
   - **HRA:** rent per month; metro/other city (metro list now includes Bengaluru, Hyderabad, Pune, Ahmedabad); landlord PAN required above ₹1 lakh a year.
   - **80C:** capped at ₹1,50,000, with a live total.
   - **80CCD(1B), 80D (self/parents), 80DD, 80DDB, 80E, 80G.**
   - **Home loan:** interest up to ₹2,00,000 for self-occupied; lender details.
   - **Other income:** savings interest, FD interest, rental income, other.
   - **Previous employer** this year (income, PF, PT, TDS).
3. **Review & submit:** a summary with a projected annual tax and monthly TDS. It autosaves as a draft.
4. **Proof submission** (Jan–Feb): upload per item; status per item (Pending / Verified / Rejected with reason). TDS uses declared amounts until verified.

## Payroll

- Declarations table: regime split, submitted/pending counts, deadline.
- **Proof verification queue:** declared vs proof vs verified amounts, documents viewer, and Verify / Partially verify / Reject with a reason.
- Locks declarations after the window closes. Changes after that are a payroll-only edit with a reason.

## Rules
- Window dates and section limits come from Payroll settings (Deduction limits tab).
- Section labels are pending CA confirmation of the new Act's numbering.
