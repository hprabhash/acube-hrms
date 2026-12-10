# Loans and advances

**Who:** employees (request, track), managers and payroll (approve), payroll (recover). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/10-01_loans-advances-gratuity.png`

> **Candidate r1 (X-32):** every amount, limit, rate, balance and total on this page is an illustrative prototype value (KNOWN-GAPS C7), not an approved rule. Screens must label sample data until rules are approved.

## Employee

- Header card (§27) with 4 stats: advance you can take, personal loan limit, outstanding, gratuity earned.
- Left column:
  - **What you can borrow:** two product cards (Salary advance, Personal loan) — eligibility pill, limit, interest, recovery period, approver, and a request button that opens the drawer pre-set to that type.
  - **Plan a loan** calculator: type segmented control, amount slider, tenure chips (advance 2/3/4/6 months; loan 6/12/18/24). Output: monthly deduction, share of net pay (bar turns warning above 40%), take-home after deduction, months deducted, interest, total repaid, and **Request this advance/loan** (drawer pre-filled).
  - **Loan history:** boxed table with a recovery meter (3/3, 12/12) and period.
  - **Good to know:** four policy points (recovered from salary; one advance and one loan at a time; early payoff free; cheap-loan perquisite tax).
- Right column:
  - **Your gratuity:** amount earned to date with formula, service timeline (joined → eligible at 5 years → next milestone), "If you stay on your current basic" projection bars (today, 6, 8, 10 years), nominee row with Update.
  - **Estimate for an exit date:** the calculator (Permanent / Fixed-term, last basic, joining and exit dates) with the explanation folded under "How gratuity is worked out".
- **Request** drawer: type, amount, months, purpose; live EMI note; perquisite note for interest-free/low-interest loans above the exempt limit.
- Rules: advance ≤ one month's net pay, recovered within 6 months. Gratuity: 5 years permanent (service over 6 months in the final year counts as a full year); 1 year fixed-term, pro rata; 15/26 × basic × years, ceiling ₹20,00,000.
- Loan terms (₹3,00,000 limit, interest-free up to ₹20,000 then 6% p.a., 40% guideline) are prototype values — confirm with payroll.

## Payroll
Header card with stats (active loans, outstanding, recovered this month, pending requests); Requests table (Approve inline) and Active loans table, both boxed. Recovery schedule export feeds the payroll run (the "Loan" review line); foreclosure.
