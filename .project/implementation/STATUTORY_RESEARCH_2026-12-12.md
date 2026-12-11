# Statutory research notes for payroll (2026-12-12)

Status: **RESEARCH ONLY. Not a business rule, not configuration and not a compliance claim.** These notes gather what a web search found on 2026-12-12 (about 02:20 IST), during the autonomous run. Payroll (plan rows 13 and 14) was **not started**. The reasons are under "Why payroll was not started tonight". The owner, or a qualified payroll and compliance adviser, must confirm each figure against the official notification before any of it becomes a PROVISIONAL rule in `.project/BUSINESS_RULE_DECISIONS.md`.

## Findings

| Item | What the sources say | Source quality | Open question |
| --- | --- | --- | --- |
| EPF employee share | 12% of PF wages | Official rate table, [epfindia.gov.in ContributionRate.pdf](https://www.epfindia.gov.in/site_docs/PDFs/MiscPDFs/ContributionRate.pdf); several secondary sources agree | None found |
| EPF employer share | 12%: 8.33% to EPS (on wages up to the EPS ceiling) and the rest to EPF | Official table and secondary sources | Whether the EPS ceiling moved with the wage ceiling |
| EDLI and admin charges | 0.50% each (the minimum differs for exempted establishments) | Official table | One secondary page shows other figures; it is discounted |
| **EPF wage ceiling** | **Conflict.** ₹15,000 (official PDF, undated). ₹25,000 from 17 Sep 2026 under S.O. 5109(E) under the Code on Social Security, 2020 ([taxguru](https://taxguru.in/?p=1100616), [taxaj](https://www.taxaj.com/learn/epf-contribution-rates-employer-employee/), [Razorpay](https://razorpay.com/payroll/epfo-wage-ceiling-is-now-%E2%82%B925000-what-employers-need-to-know), [SCC Online](https://www.scconline.com/blog/?p=389547)) | **Unverified from an official source** | Read the gazette notification. If confirmed, payroll needs effective-dated ceilings and a rule for months that span 17 September |
| ESI rates | 0.75% employee, 3.25% employer, from 01-07-2019 | Official, [esic.gov.in/contribution](https://esic.gov.in/contribution) | None found |
| ESI wage limit | ₹21,000 a month (₹25,000 for persons with disability); employee share exempt up to ₹176 a day | Exemption is official; the limit comes from secondary sources ([ClearTax](https://cleartax.in/s/esi-rate)) | Confirm the limit, and the contribution-period rule (eligibility fixed for the period), on ESIC |
| Income tax, new regime, FY 2026-27 | Slabs unchanged by Budget 2026: nil to ₹4 lakh, then 5/10/15/20/25%, and 30% above ₹24 lakh. Standard deduction ₹75,000. Rebate up to ₹60,000 to ₹12 lakh taxable | Secondary only ([Bajaj Finserv](https://www.bajajfinserv.in/investments/income-tax-slabs), [Business Today](https://www.businesstoday.in/personal-finance/tax/story/income-tax-slabs-fy-2026-27-will-rates-change-from-april-1-under-new-tax-rules-details-523303-2026-04-01)) | The Income-tax Act 2025 is in force from 1 Apr 2026; section numbers (for example the old 87A and 192) and the marginal relief, surcharge and cess details need the official text |
| Income tax, old regime | Standard deduction ₹50,000; rebate up to ₹12,500 to ₹5 lakh | Secondary only | Whether the 2025 Act keeps the old regime unchanged |
| Professional tax, Tamil Nadu (Chennai) | Half-yearly: nil to ₹21,000; ₹180 to ₹30,000; ₹425 to ₹45,000; ₹930 to ₹60,000; ₹1,025 to ₹75,000; ₹1,250 above. Due 30 Sep and 31 Mar | Secondary, citing a GCC circular dated 20-01-2025 ([AscentHR](https://ascent-hr.com/notification/professional-tax-slab-revision-chennai/), [DT Next](https://www.dtnext.in/news/chennai/chennai-corporation-approves-professional-tax-hike-of-35-for-fy-2024-25-817413)) | Effective half-year disputed (Apr 2024, Oct 2024, or the second half of FY 2024-25). Slabs are per local body: Coimbatore and other branches need their own tables. Karnataka (Bengaluru) and Maharashtra (Pune) branches are not researched |
| LWF, bonus, gratuity | Not researched tonight | None | All open |

## Why payroll was not started tonight

1. **Time.** Payroll is the largest module in the plan: salary structures, runs, payslips, locking, statutory exports and the engine. Each earlier unit (S9 to S14) took several hours, with TDD, the contract, screens, demo data, a review and records. About three hours remained before the 06:15 stop. A half-built payroll module is worse than none, because it could be mistaken for working pay.
2. **Unresolved sources.** The EPF wage ceiling conflict alone changes every PF figure from September 2026. The project rule "never invent statutory rules" and the directive's "do not silently invent legal obligations" both say to stop and ask, not to pick one.

## Recommended next step (owner)

- Confirm or correct each row above from the official notifications, and add LWF, bonus and gratuity.
- Decide the PT tables for each branch's state and local body.
- Then build plan row 13 (the versioned statutory engine) **before** row 14 (runs and payslips), test-first against worked examples that a payroll adviser signs off.
