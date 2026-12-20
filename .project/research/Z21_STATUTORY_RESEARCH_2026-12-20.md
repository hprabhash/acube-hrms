# Z-21 statutory research: old-regime deductions, EPF higher wages, EPS membership, ESI periods, Form 130 (2026-12-20)

Status: desk research only, by a delegated research agent on 2026-12-20. **No compliance is claimed.** Every value stays a provisional, configurable, versioned default with its source until the owner and the CA approve it (AGENTS.md; owner decision 2026-12-12). No code was changed.

This file adds to `.project/implementation/PAYROLL_STATUTORY_SOURCES.md` and `.project/research/KARNATAKA_POLICY_RESEARCH_2026-12-16.md`. Items already there are not repeated except to correct or confirm them.

**Tags.**
- **P**: primary or official text read in this pass (URL and section given).
- **S**: secondary sources only (named).
- **K**: known, not re-read.
- **C**: sources conflict, or part is unverified (both readings given).

**How the texts were read.**
- incometaxindia.gov.in refuses automated fetches (403). Its section pages were read in a browser; each redirects to `wm.incometaxindia.gov.in/w/...`. The 2025 Act pages carry the "B.—Deduction..." chapter headings and the 2025 Act numbering. They are not the 1961 Act pages with the same number (for example `section-127-1` is the 1961 s.127). Whether these pages already include Finance Act 2026 amendments is **not confirmed**. Secondary sources report no Budget 2026 change to these limits.
- Gazette PDFs were downloaded from egazette.gov.in and their text extracted (PyMuPDF).

All reads were on 2026-12-20.

---

## A. Income-tax Act, 2025: old-regime deductions, professional tax, employer TDS

### A.1 Section mapping and limits (tax year 2026-27)

| 1961 Act | 2025 Act | Limit and conditions (text read) | Tag |
|---|---|---|---|
| 80C | **s.123** (confirmed) | Aggregate of the sums in Schedule XV, up to **₹1,50,000** | P: `incometaxindia.gov.in/w/section-123-96` |
| 80CCD(1B) | **s.124(3)** | Own contribution to the notified pension scheme (NPS), up to **₹50,000**. s.124(4): payments to a minor's account share the same ₹50,000. s.124(5) and (10): no double claim with s.123. s.124(1): the employer's contribution (old 80CCD(2)) is 10% of salary (14% for Central or State Government employers). s.124(2): 14% for all employers under the new regime. s.124(13)(b): "salary" is basic plus DA if the terms provide, excluding all other allowances and perquisites | P: `/w/section-124-94` |
| 80D | **s.126** | **Self and family** (spouse and dependent children, s.126(10)(b)): insurance, CGHS or notified scheme, and preventive check-up, up to **₹25,000** (s.126(2)(a)). **Parents:** up to **₹25,000** (s.126(2)(b)). Each becomes **₹50,000** where the insured person is a **senior citizen** (s.126(8)(a)). **Preventive check-up** is up to **₹5,000** within those limits (s.126(3)) and may be paid in cash (s.126(9)(a)); everything else must be non-cash (s.126(9)(b)). **Medical expenditure** on a senior citizen with **no** health insurance: up to **₹50,000** each for self/family and for parents (s.126(2)(c),(d), (7)). **Caps:** insurance plus medical expenditure for self/family together ≤ ₹50,000; for parents together ≤ ₹50,000 (s.126(4)). **Multi-year single premium:** spread evenly over the years of cover (s.126(8)(b), (10)(a)) | P: `/w/section-126-96` |
| 80DD | **s.127** | Resident individual or HUF, for a **dependant with a disability**: a **fixed deduction up to ₹75,000** for medical treatment, training and rehabilitation, or a deposit in an approved scheme (s.127(1)). Raised to **₹1,25,000 for severe disability** (80% or more, s.127(3), (9)(g)). "Dependant" means spouse, children, parents, brothers or sisters wholly or mainly dependent (s.127(9)(b)). A copy of the medical-authority certificate goes **with the return** (s.127(6)). An expired reassessment certificate stops the deduction (s.127(7)). No deduction if the dependant claims s.154 (old 80U) (s.127(8)). **C:** the 2025 text says "up to Rs. 75000", where the 1961 text gave a fixed ₹75,000 whatever was spent. The CA should say whether "up to" now caps it at actual spending | P (C on the reading) : `/w/section-127-94` |
| 80DDB | **s.128** | Resident; the amount actually paid **or ₹40,000, whichever is less**, for a prescribed disease, for self or a dependant (s.128(1)). **₹1,00,000** where the patient is a **senior citizen** (s.128(4)). Needs a specialist's prescription (s.128(2)). Reduced by insurance received or **employer reimbursement** (s.128(3)) | P: `/w/section-128-94` |
| 80E | **s.129** | Individual; **interest only** (no cap), on a loan from a financial institution or approved charitable institution, for the higher education of self, spouse, children or a student for whom the individual is legal guardian (s.129(1), (3)(e)). Allowed for the **initial tax year (the year interest payment starts) and the seven years after it (8 years in all)**, or until the interest is fully paid, whichever is earlier (s.129(2), (3)(d)) | P: `/w/section-129-94` |
| 80G | **s.133** | **100% category** (s.133(1)(a)): national funds such as PM's National Relief Fund, PM CARES, National Defence Fund and Swachh Bharat Kosh. **50% category** (s.133(1)(b)): PM's Drought Relief Fund, approved charitable institutions or funds, and others. **Qualifying limit:** donations under (a)(xxiii)-(xxiv) and (b)(ii)-(vi) count only up to **10% of adjusted gross total income** (s.133(2), (7)(a)). Money only (s.133(4)). **Over ₹2,000 must not be cash** (s.133(5)). For a 50% donation to an approved institution, the claim **in the return** is allowed only on the institution's own reporting to the department (s.133(6)) | P: `/w/section-133-94` |
| 80TTA + 80TTB | **s.153** (merged; the claims of s.140/141 or "omitted" are wrong) | **Not a senior citizen, or an HUF:** savings-account interest only (no time deposits), up to **₹10,000** (s.153(2)(a)). **Senior citizen:** interest on any deposit **including time deposits**, up to **₹50,000** (s.153(2)(b)). Deposits must be with a bank, co-operative bank or Post Office (s.153(1)) | P: `/w/section-153-90` |

- "Senior citizen" (presumably 60 or over in the tax year) is defined in the Act's definitions section, which was **not read** (K).
- **New regime (s.202(2)(a)(xii)):** none of the Chapter VIII deductions above is allowed except **s.124(1)-(2)**, the employer's NPS contribution (also s.125(2) and s.146). In particular, **s.124(3) (80CCD(1B)) is not allowed under the new regime**. P: `/w/section-202-76`.

### A.2 Professional tax: s.19(1), Table Sl. No. 1

- The deduction exists. Section 19(1), Table Sl. No. 1: "Sum paid by the assessee as a tax on employment as per article 276(2) of the Constitution": the **entire amount**. Sl. No. 2: standard deduction of ₹75,000 under s.202(1), else ₹50,000. P: `/w/section-19-199` (also `/w/section-19-206`).
- **It is not allowed under the new regime:** s.202(2)(a)(iv) excludes "section 19(1) (Table: Sl. No. 1)". P: `/w/section-202-76`.
- **Correction to PAYROLL_STATUTORY_SOURCES §1 row "Professional tax (IMP-191)":** the tag can move from S to **P**: s.19(1) Sl.1, denied under the new regime by s.202(2)(a)(iv). The behaviour built in IMP-191 matches the text.

### A.3 What an employer may take into account for salary TDS

- **s.392(1)** (read): tax is deducted at the **average rate** on the estimated salary income for the tax year. P: `/w/section-392-6`.
- **s.392(5)(b)** (read): the employer "shall, for the purposes of estimating income... or computing tax deductible... **obtain from the assessee the evidence or proof or particulars of prescribed claims** (including claim for set off of loss)... in such form and manner as may be prescribed". This replaces 1961 s.192(2D).
- **Income-tax Rules 2026, rule 205** (read): the employee furnishes the evidence in **Form No. 124** (replaces Form 12BB). The rule's Table lists:
  - Sl.1, HRA: landlord's name, address and PAN where rent exceeds ₹1,00,000 in the year, and the relationship with the landlord.
  - Sl.2, LTC/LTA: evidence of expenditure.
  - Sl.3, house-property interest: the lender's name, address and PAN.
  - **Sl.4, "Deduction under Chapter VIII": "Evidence of investment or expenditure."**

  P: `https://www.incometaxindia.gov.in/w/rule-205-1` (`wm.` host).
- **Reading:** neither the Act nor rule 205 limits which Chapter VIII deductions an employer may allow. Any Chapter VIII deduction (ss.123-154) supported by evidence in Form 124 may be counted, under the old regime only. (P for the text; whether it covers every Chapter VIII deduction is an inference, **CA to confirm**.) Points that need care:
  - **s.153 (interest):** it is a deduction from "other income", so it needs that income. The employee must declare the interest as other income under s.392(4)(a)(iv). **s.392(4)(b)** says TDS on salary "shall not be reduced in any case" except for a house-property loss and other TDS/TCS. So declaring interest together with the s.153 deduction can never take TDS below the tax on salary alone. P (s.392(4)).
  - **s.133 (donations):** s.133(6) ties the claim in the **return** to the institution's own reporting. Whether an employer should allow 50%-category donations in TDS on a receipt alone is for the CA. The 1961-era CBDT salary circulars on this point were **not re-read** (K). No 2026-27 CBDT salary circular under s.392 was found. The last found is Circular 3/2025 under the 1961 Act (S: search of incometaxindia circulars list).
  - **s.127 (disability):** s.127(6) requires the certificate with the **return**. As evidence for Form 124, the employer should hold a copy (agent default; CA to confirm).
  - **s.128:** a specialist's prescription is required (s.128(2)), and employer reimbursement reduces the deduction (s.128(3)).
- **Form 124 content** (secondary: CAclubindia report of the official Form 124 FAQ, 18 May 2026):
  - Part A: employee details. Part B: claims with evidence.
  - Filing is optional: without it the employer computes TDS without those claims.
  - The standard deduction needs no Form 124.
  - It is given to the employer on paper or electronically and is not uploaded to the portal.
  - A mid-year joiner also gives the previous employer's salary and TDS on **Form No. 122**.

  The official FAQ and form PDFs (`incometaxindia.gov.in/documents/d/guest/fn-124`, `.../form-124-faqs`) return an HTML block page to scripts and show no text in the browser. **S.**
- **No limit on how often declarations can change:** s.392(5)(c) lets the employer increase or reduce later deductions to adjust any excess or shortfall within the year. P.

---

## B. EPF higher wages and the EPS higher-pension option

**Correction:** the "EPF Scheme 2026 higher-wage paragraph" was **located and read**. The texts:
- **EPF Scheme, 2026:** G.S.R. 525(E), 29 Jun 2026, Gazette CG-DL-E-...-273957, https://egazette.gov.in/WriteReadData/2026/273957.pdf. It supersedes the EPF Scheme 1952 and is effective on publication. A corrigendum, G.S.R. 703(E) of 4 Aug 2026, is reported (S: simpliance) and was not read.
- **EDLI Scheme, 2026:** G.S.R. 526(E), https://egazette.gov.in/WriteReadData/2026/273942.pdf.
- **EPS 2026:** G.S.R. 527(E), 273951.pdf, already in the project; its paras 4, 7, 11 and 12 were re-read.

| Point | Text | Tag |
|---|---|---|
| Who is outside EPF | Para 2(f)(i): an **"excluded employee"** is one whose wage, at the time he is otherwise entitled to become a member, **exceeds the wage ceiling** | P |
| **Joint option** (replaces EPF 1952 para 26(6)) | Para **9(4)**: "any employee and his employer may **jointly opt in writing**, to enrol such employee as a member **or allow him to contribute on such wages exceeding wage ceiling limit**". Proviso: "the employer shall pay the **administrative charges** and comply with all statutory provisions in respect of such employee" | P |
| Contribution rate | Para **18(2)**: employer 12% of wages; the employee's share equals the employer's | P |
| Ceiling rule | Para **18(3)**: contributions are subject to the notified ceiling; "subject to... sub-paragraph (4) of paragraph 9, where the monthly wage... exceeds the wage ceiling, the employer and employee's contribution shall be limited to the contribution payable on the wage ceiling". **Second proviso:** the employer may contribute **to the Pension Fund** beyond the ceiling **only** for cases "permitted for contribution on higher wages under the Employee's Pension Scheme, 1995" | P |
| Basis and rounding | Para 18(4): wages actually drawn or payable in the month. Para 18(5): each contribution to the nearest rupee, 50 paise up | P |
| Employee-only extra | Para **19**: the employee may contribute voluntarily on wages above the ceiling, at or above the statutory rate. The employer need not match (19(2)). **The employer pays additional admin charges** on those wages (19(3)). Either side may reduce or stop at any time (19(4)). Any voluntary employer contribution is credited to the **Provident Fund** (19(5)) | P |
| Employer share above the ceiling | **EPS 2026 para 4(1)**: the EPS part of the employer's share is 8.33% "of the wages of employee **up to wage ceiling**". First proviso to 4(2): where wages exceed the ceiling, the employer's contribution (to the Pension Fund) is limited to the amount on the ceiling. **So under a para 9(4) joint option, the employer's 12% on wages above the ceiling goes entirely to EPF.** EPS stays at 8.33% of the ceiling (₹2,083 from 17 Sep 2026), except for EPS-1995 higher-pension members (below) | P (two texts read together; the split is an inference, CA to confirm) |
| EDLI | EDLI 2026 para **5(1)**: contribution "on the basis of the wages as defined in clause (88) of section 2 of the Code, **subject to the wage ceiling**". The rate is notified (para 5(2)); 0.5% is reported in S.O. 5109(E) and by SCC Online (notified 1 Jul 2026). Rounded to the nearest rupee (5(3)). EDLI admin charges are payable (para 6(1)); the rate was not read | P (basis) / S (rate) |
| PF admin charges | Para 28(2): "administrative charge of such percentage of wages". Para 29(1): the Central Government fixes the percentage. Paras 9(4) and 19(3) put admin charges on the **higher or voluntary wages** too. **So the admin charge is on EPF wages (including wages above the ceiling on which EPF is paid), not on the capped wage.** The rate (0.50%, minimum ₹500 a month) and any newer notification under para 29 were **not read** | P (basis) / K (rate) |
| ECR | ECR 2.0 (already read, 2026-12-16): EPF wages are the wages on which EPF is paid (may exceed the ceiling under a joint option); EPS wages ≤ EPF wages and capped at the ceiling (0 for a non-member); EDLI wages = EPF wages capped at the ceiling | P (K here) |
| Late fee | Para 29(2): **₹500 a day** for delay in filing (capped at the admin charges payable) | P |

**EPS higher-pension (joint) option.**

- EPS 2026 contains **no paragraph allowing a new higher-pension joint option**. The only reference is para 4(2), second proviso: "with effect from 1st of September, 2014, in respect of members who **have exercised joint option** for contributing under the provisions of paragraph 11 of the **erstwhile** Employees' Pension Scheme, 1995 **and are found eligible**, the contribution of the employer shall be **9.49%**... applicable to wages exceeding fifteen thousand rupees per month".
- EPS 2026 para 11(3): "The maximum pensionable wages shall be limited to the notified wage ceiling per month".
- EPF Scheme para 18(3), second proviso, limits Pension Fund contributions above the ceiling to EPS-1995-permitted cases.
- **Reading:** a member who joins, or first opts, after 17 Sep 2026 **cannot** get EPS on wages above ₹25,000. Only members already permitted under EPS 1995 keep it, at 9.49% employer on wages above ₹15,000 (the literal "fifteen thousand" is unchanged). P (by the text and the absence of any new option; CA to confirm).
- **The 2022 Supreme Court judgment** (EPFO v. Sunil Kumar B., 4 Nov 2022; window for members in service on 1 Sep 2014; the 1.16% employee contribution above ₹15,000 read down and adjusted from the employer's share): **not re-read (K)**. Under EPS 2026 the 1.16% shows up as the **employer's** 9.49% (8.33% + 1.16%). Nothing in the 2026 texts brings back a 1.16% **employee** contribution. P for the 2026 text; K for the judgment.
- **Product effect:** keep the per-employee "EPS-1995 higher pension" flag for existing cases only (employer EPS 9.49% on full wages, with the 1.16% part shown above ₹15,000). Offer no new enrolments. Offer an "EPF on higher wages (para 9(4) joint option)" flag separately: EPF on full wages, EPS capped, admin charge on full EPF wages. Also an "employee voluntary (para 19)" amount: employee only, plus admin charges.

---

## C. EPS membership: G.S.R. 847(E), joiners above the ceiling, deferred pension

- **G.S.R. 847(E)** (re-read, 276595.pdf) inserts EPS 2026 para **7(1)(iii)**. It brings in a person "who has been a member of the Employees' Provident Funds Scheme, 2026, but not the member of this Scheme and whose wages **on the date of notification of the new wage ceiling** is less than or equal to wage ceiling notified". In force **17 Sep 2026**. The test is **wages on 17 Sep 2026 ≤ ₹25,000**. It covers everyone outside EPS, including the post-2014 above-ceiling joiners, but **not** people outside EPS for age. P (confirms PAYROLL_STATUTORY_SOURCES §2).
- **New joiners after the ceiling change:** EPS 2026 para **7(1)(i)** applies EPS to anyone who, on or after 29 Jun 2026, becomes an EPF member and "whose wages **on such date** is less than or equal to wage ceiling notified". From 17 Sep 2026 that means wages ≤ **₹25,000 on the date of joining EPF**. Para 7(1)(ii) keeps everyone who was, or was entitled to be, an EPS-1995 member. P.
- **The 1 Sep 2014 rule:**
  - EPS 2026 has **no separate "1 Sep 2014 / ₹15,000" membership test**. The test is now the current ceiling at the date of joining (7(1)(i)), with the 17 Sep 2026 sweep-in (7(1)(iii)). P.
  - The EPF Scheme 2026 still says "any new employee after 1st day of September, 2014 shall not be a member of this Scheme in case the salary exceeds the wage ceiling". This sits in the **Employees' Enrolment Campaign** provisions (273957.pdf, around p.95 of the gazette), not the general membership paragraph. P (scope limited to the campaign).
  - EPS 1995 para 6A / G.S.R. 609(E) of 2014 was **not re-read** (K). It is superseded by EPS 2026 except for things done before.
  - **Correction to PAYROLL_STATUTORY_SOURCES §2 "EPS non-members":** the ₹15,000 figure is **not** a current membership test. Since 17 Sep 2026 the test is ₹25,000 (7(1)(i)), and everyone outside EPS at ≤ ₹25,000 on 17 Sep 2026 joined (7(1)(iii)). Keep `eps_new_member_cutoff` (1 Sep 2014) only for history before 17 Sep 2026.
- **Age 58:** Code on Social Security s.2(82) proviso: "for the purposes of Chapter III, the age of superannuation shall be **fifty-eight years**". P (egazette 222111.pdf). EPS 2026 para 2(1)(h) Explanation and para 7(1) Explanation: membership ends "from the date of superannuation". P. This confirms the IMP-191 age rule. The charging of the birthday month is still from EPFO/vendor practice (S).
- **Deferred pension:** EPS 2026 para **12(9)** (P):
  - (a) a member at superannuation may defer drawing pension, **but not beyond sixty**.
  - (b)(i) the pension rises **4% for each completed year** after superannuation.
  - (b)(ii) "the member, **at their option**, may be allowed to **continue contributions under paragraph 4** to the Pension Fund for the period for which the drawing of pension has been deferred, if the member is continuing in employment after the age of superannuation... but not beyond the age of sixty years".
  - **So EPS can continue from 58 to 60 by the member's option.** The project's "deferred pension not offered" is a gap. It needs a per-employee option (EPS to 60) when the member chooses deferral. How the option is recorded with EPFO was not found (CA to confirm).

---

## D. ESI contribution periods and the mid-period rule

- **Contribution periods** (P): **ESI (General) Regulations, 2026**, regulation **5(1)**:
  - **1 Apr–30 Sep** feeds the benefit period **1 Jan–30 Jun** of the next year.
  - **1 Oct–31 Mar** feeds **1 Jul–31 Dec**.
  - Proviso: a first-time employee's first contribution period starts on the date of employment; the benefit period starts 9 months after it.
  - Source: Notification N-12011/1/2026-P&D, Gazette Extraordinary Part III Sec 4 No. 690, 21 Nov 2026; supersedes the 1950 Regulations. Read in the gazette copy hosted by SGCMS (https://www.sgcms.com/regulatory-updates/wp-content/uploads/2026/11/1795332766214-ESIC_Regulation_Notification_2026.pdf): a Gazette PDF on an unofficial host.
  - The Social Security (Central) Rules 2026 r.2(q) defines a contribution period as "not exceeding six consecutive months, as specified in the regulations made under section 157" (G.S.R. 344(E), 8 May 2026; PRS copy).
- **Mid-period rule** (P, official): **S.O. 2351(E), 8 May 2026**, under the first proviso to Code s.2(26), Gazette CG-DL-E-09052026-272387, https://egazette.gov.in/WriteReadData/2026/272387.pdf: "an employee whose wages exceed **at any time after, and not before, the beginning of the contribution period**, the wage ceiling... shall **continue to be an employee for the remainder of that contribution period**".
  - This replaces the old ESI Act s.2(9) proviso and the ESI (Central) Rules 1950 rule 50 proviso.
  - S.O. 6339(E), the ₹21,000 ceiling from 21 Nov 2026, supersedes rule 50 and does not repeat the proviso. S.O. 2351(E) still covers the point, so there is no gap. P.
  - **Reading:** coverage is tested at the start of each period (1 Apr, 1 Oct) or on first employment. A rise above ₹21,000 after that keeps the employee covered, with contributions, to 30 Sep or 31 Mar.
- **Contributions for the remaining months** (P): Social Security (Central) Rules 2026 **rule 19(1)**: employer **3¼%** and employee **¾%** "of the **wages payable** to an employee" for each wage period. **Each share is rounded to the next higher rupee.** There is no cap at the ceiling, so contributions run on **actual wages**. Secondary (TaxGuru, calcguru) agrees.
  - **Check for the engine:** rounding is **up** to the next rupee (not half-up).
  - Rule 19(2): no employer share for a person with disability for up to 3 years from the start of the contribution period (reimbursed by the Central Government).
  - Increment arrears: TaxGuru reports that an ESIC FAQ says no contribution on arrears for earlier months (S, unverified).
- **Daily-wage exemption** (C):
  - **S.O. 6338(E), 20 Nov 2026**, in force 21 Nov 2026 (F. No. S-38025/37/2026-SS-I(ESIC)), read in a gazette copy on the SGCMS host. It says the exempted employee is one "whose wages shall be the same as specified in rule [number not extractable from the PDF text] of the Employees' State Insurance (Central) Rules, [year]". SGCMS and AscentHR give rule 52 of the 1950 Rules.
  - **Rule 52 = average daily wage up to ₹176**, set by G.S.R. 638(E) of 2019 (S: secondary search results; rule text not re-read).
  - So **₹176 a day is still current** (S/C); the employer's 3¼% is still payable (S).
  - CA to confirm the rule number and amount from the official gazette.
- **Ceiling:** S.O. 6339(E) text read (same SGCMS-hosted gazette copy): **₹21,000 a month**, ₹25,000 for a person with disability (RPwD Act or National Trust Act), "for the purposes of becoming a member under Chapter IV", in force **21 Nov 2026**. The S tag in PAYROLL_STATUTORY_SOURCES §3 can become **P (unofficial host)**.
- **Correction to PAYROLL_STATUTORY_SOURCES §3 and §9:**
  - The "Contribution periods" row can cite Reg. 5(1) (2026) and S.O. 2351(E) (P) instead of the ESI Act s.2(9) (K).
  - §9 says "ESI coverage judged on the full monthly salary each month, not fixed for the contribution period (KL-101)". **That is contrary to S.O. 2351(E).**
- **Also read:**
  - Regulation 26: for part of a wage period, the contribution falls due on the last day of employment in it.
  - Regulation 16 (per SGCMS, S): monthly returns within 15 days of the month's end; all returns of a contribution period within 45 days of its end.

---

## E. Form No. 130 Part B: monthly declarations or the year-end position

- Rule 215 (read 2026-12-16): Form 130 is a **year-end** certificate.
  - It is due by **15 June** after the tax year.
  - It is generated from the department's portal, with Parts A, B and C.
  - With several employers, each issues Parts A and B; Part C comes from each employer or the last one, at the employee's option.
- **Part B content** (S, two readings):
  - (i) The official Form 130 FAQ, as quoted in search results: Part B is a "summary-level reconciliation of amount paid/credited and tax deducted at source" (quarter-wise). The salary computation with Chapter VIII deductions is in **Part C, Annexure I**.
  - (ii) Some vendors put the computation in Part B.
  - The official form and FAQ PDFs could not be read (scripts get an HTML block page; the browser shows no text).
- **Monthly or year-end:** not stated in anything read. Inference:
  - Part B, as a reconciliation of amounts paid and TDS by quarter, shows **actuals**: what was paid and deducted each quarter, which reflects the declarations in force when each TDS was computed.
  - Part C, the computation, shows the **final year-end position** on the evidence the employer finally accepted (s.392(5)(b)-(c) lets the employer adjust within the year).
  - Tag **C**; CA to confirm. The current Form 130 draft (latest submitted declaration and proofs as at March for Part C) fits this inference.

---

## Summary tables

### A. Income tax (old regime unless stated; tax year 2026-27, from 1 Apr 2026)

| Item | Value used | Effective | Source | Tag | What the CA must confirm |
|---|---|---|---|---|---|
| s.123 (80C) | ₹1,50,000 | 1 Apr 2026 | ITA 2025 s.123 | P | That the site text includes Finance Act 2026 |
| s.124(3) (80CCD(1B)) | ₹50,000; old regime only | 1 Apr 2026 | s.124(3)-(5); s.202(2)(a)(xii) | P | — |
| s.126 (80D) | ₹25,000 self/family + ₹25,000 parents; ₹50,000 each if senior; check-up ₹5,000 within; uninsured senior medical ₹50,000; each group capped at ₹50,000; non-cash except check-up | 1 Apr 2026 | s.126(2)-(9) | P | "Senior citizen" age definition |
| s.127 (80DD) | up to ₹75,000; ₹1,25,000 severe (≥80%) | 1 Apr 2026 | s.127(1),(3),(9) | P / C | Whether "up to" caps it at actual spending; employer evidence (certificate copy) |
| s.128 (80DDB) | lower of amount paid or ₹40,000; ₹1,00,000 senior; less insurance or employer reimbursement | 1 Apr 2026 | s.128 | P | Prescribed diseases and specialists (Rules) |
| s.129 (80E) | interest in full; initial year + 7 (8 years) | 1 Apr 2026 | s.129(2) | P | — |
| s.133 (80G) | 100% or 50% by recipient; 10% of adjusted GTI cap on qualifying-limit donations; cash ≤ ₹2,000 | 1 Apr 2026 | s.133(1),(2),(5) | P | Whether the employer may allow it in TDS on a receipt (s.133(6)) |
| s.153 (80TTA/TTB) | ₹10,000 savings interest (non-senior, HUF); ₹50,000 all deposits (senior) | 1 Apr 2026 | s.153(2) | P | Employer allows only with the interest declared as other income; s.392(4)(b) floor |
| Professional tax | Entire amount, s.19(1) Sl.1; **not** under the new regime | 1 Apr 2026 | s.19(1); s.202(2)(a)(iv) | P | — |
| Employer TDS evidence | Form No. 124 (was 12BB), rule 205; Chapter VIII: "evidence of investment or expenditure"; prior-employer details Form No. 122 | 1 Apr 2026 | s.392(5)(b); rule 205 | P (Form 124 layout S) | Form 124 fields; which Chapter VIII claims to allow |

### B. EPF higher wages

| Item | Value used | Effective | Source | Tag | What the CA must confirm |
|---|---|---|---|---|---|
| Joint option | EPF Scheme 2026 para 9(4), joint written option; employer pays admin charges | 29 Jun 2026 | G.S.R. 525(E) | P | Form and recording of the option |
| Employee voluntary | para 19; employer need not match; admin charges on those wages | 29 Jun 2026 | G.S.R. 525(E) | P | — |
| Employer share above ceiling | All to EPF; EPS 8.33% of the ceiling (₹2,083) | 17 Sep 2026 | EPS 2026 para 4(1), 4(2) 1st proviso; EPF para 18(3) | P (inference) | The split |
| EDLI | 0.5% of wages capped at the ceiling | 29 Jun 2026 | EDLI 2026 para 5(1) | P (basis) / S (rate) | Rate notification |
| PF admin charge | 0.50% (minimum ₹500) of **EPF wages incl. higher or voluntary wages** | rate 1 Jun 2018 | EPF 2026 paras 9(4), 19(3), 28(2), 29 | P (basis) / K (rate) | Rate under para 29 |
| ECR | EPF wages may exceed the ceiling; EPS and EDLI wages capped | — | ECR 2.0 | P (K) | — |
| EPS higher pension | Only existing EPS-1995 cases: 9.49% employer on wages above ₹15,000; no new options | 29 Jun 2026 | EPS 2026 para 4(2) 2nd proviso, 11(3) | P (by absence) / K (SC 2022) | That no new option exists |

### C. EPS membership

| Item | Value used | Effective | Source | Tag | What the CA must confirm |
|---|---|---|---|---|---|
| Sweep-in | EPF member outside EPS with wages ≤ ₹25,000 **on 17 Sep 2026** joins EPS | 17 Sep 2026 | G.S.R. 847(E), para 7(1)(iii) | P | Treatment of members outside EPS for age |
| New joiner | EPS if wages on the date of joining EPF ≤ ceiling (₹25,000) | 17 Sep 2026 | EPS 2026 para 7(1)(i) | P | — |
| 1 Sep 2014 / ₹15,000 test | Historical only; not a current test | — | EPS 2026 para 7; EPF 2026 campaign proviso | P / K | Old non-members still above ₹25,000 |
| Age | Membership ends at 58 | 21 Nov 2025 | Code s.2(82) proviso | P | Charging of the birthday month |
| Deferred pension | Member may defer to 60 and, at their option, continue EPS contributions 58-60; +4% a year | 29 Jun 2026 | EPS 2026 para 12(9) | P | How the option is recorded; payroll setting |

### D. ESI

| Item | Value used | Effective | Source | Tag | What the CA must confirm |
|---|---|---|---|---|---|
| Contribution periods | 1 Apr–30 Sep; 1 Oct–31 Mar | 21 Nov 2026 (same as before) | ESI (General) Regs 2026 reg. 5(1) | P (gazette copy, unofficial host) | — |
| Mid-period rule | Covered to the period's end if wages exceed the ceiling after it begins | 8 May 2026 | S.O. 2351(E) | P | — |
| Contribution basis | 3¼% employer, ¾% employee on actual wages; each **rounded up** to the next rupee | 8 May 2026 | SS (Central) Rules 2026 r.19 | P (PRS copy) | Engine rounding (up, not half-up) |
| Ceiling | ₹21,000 (₹25,000 disability) | 21 Nov 2026 | S.O. 6339(E) | P (unofficial host) | — |
| Daily-wage exemption | ≤ ₹176 a day: no employee share; employer pays | 21 Nov 2026 (re-notified) | S.O. 6338(E) → 1950 Rules r.52 (G.S.R. 638(E), 2019) | C / S | Rule number and amount |

### E. Form 130

| Item | Value used | Effective | Source | Tag | What the CA must confirm |
|---|---|---|---|---|---|
| Part B | Quarter-wise amounts paid and TDS (actuals) | TY 2026-27 | Form 130 FAQ as quoted in search; rule 215 | S / C | Form layout |
| Part C computation | Year-end position on finally accepted evidence | TY 2026-27 | Inference from rule 215 and s.392(5) | C | Whether monthly declaration history must appear |

## Not found / not read

1. The Form 124 and Form 130 official PDFs and FAQs (blocked to scripts; no text in the browser).
2. Any 2026-27 CBDT salary-TDS circular under s.392.
3. The definition of "senior citizen" in the 2025 Act.
4. Whether the incometaxindia.gov.in section pages include Finance Act 2026 amendments.
5. The PF admin-charge rate under EPF Scheme 2026 para 29.
6. The text of the EPF Scheme corrigendum G.S.R. 703(E).
7. The Supreme Court judgment of 4 Nov 2022 (not re-read).
8. ESI (Central) Rules 1950 rule 52 (₹176) text; the rule number in S.O. 6338(E) could not be extracted.
9. How a deferred-pension option is filed with EPFO.

## Sources (accessed 2026-12-20)

| # | Source | URL | Access |
|---|---|---|---|
| 1 | ITA 2025 ss.19, 123, 124, 126, 127, 128, 129, 133, 153, 202, 392 | https://www.incometaxindia.gov.in/w/section-19-199 ; /section-123-96 ; /section-124-94 ; /section-126-96 ; /section-127-94 ; /section-128-94 ; /section-129-94 ; /section-133-94 ; /section-153-90 ; /section-202-76 ; /section-392-6 | Read (browser, official) |
| 2 | Income-tax Rules 2026 rule 205 | https://www.incometaxindia.gov.in/w/rule-205-1 | Read (browser, official) |
| 3 | Form 124 FAQ summary | https://www.caclubindia.com/news/form-no-124-under-new-tax-rules-what-employees-must-submit-to-reduce-salary-tds-26529.asp | Secondary |
| 4 | EPF Scheme 2026, G.S.R. 525(E) | https://egazette.gov.in/WriteReadData/2026/273957.pdf | Read (official) |
| 5 | EDLI Scheme 2026, G.S.R. 526(E) | https://egazette.gov.in/WriteReadData/2026/273942.pdf | Read (official) |
| 6 | EPS 2026, G.S.R. 527(E) | https://egazette.gov.in/WriteReadData/2026/273951.pdf | Read (official) |
| 7 | G.S.R. 847(E) | https://egazette.gov.in/WriteReadData/2026/276595.pdf | Read (official) |
| 8 | Code on Social Security 2020 ss.2(26), 2(82), 29, 31 | https://egazette.gov.in/WriteReadData/2020/222111.pdf | Read (official) |
| 9 | S.O. 2351(E), 8 May 2026 | https://egazette.gov.in/WriteReadData/2026/272387.pdf | Read (official) |
| 10 | Social Security (Central) Rules 2026, r.2(q), r.19 | https://prsindia.org/files/bills_acts/bills_parliament/2026/Social_Security_(Central)_Rules_2026.pdf | Read (gazette copy, unofficial host) |
| 11 | ESI (General) Regulations 2026, regs 5, 26, 27 | https://www.sgcms.com/regulatory-updates/wp-content/uploads/2026/11/1795332766214-ESIC_Regulation_Notification_2026.pdf | Read (gazette copy, unofficial host) |
| 12 | S.O. 6338(E), S.O. 6339(E) | https://www.sgcms.com/regulatory-updates/wp-content/uploads/2026/11/MoLE_ESIC-exempted-employee.pdf ; .../MoLE_-Wage-ceiling-for-becoming-member-of-ESIC.pdf | Read (gazette copies, unofficial host; digits partly unextractable) |
| 13 | KPMG Flash News, social security schemes 2026 (scheme G.S.R. numbers) | https://assets.kpmg.com/content/dam/kpmgsites/in/pdf/2026/07/KPMG-Flash-News-New-Social-Security-Schemes-2026.pdf | Secondary |
| 14 | ESI contribution on actual wages; ESIC FAQ on arrears | https://taxguru.in/corporate-law/esi-contribution-salary-exceeds-rs-21-000-social-security-code.html ; https://calcguru.in/?p=9951 | Secondary |
| 15 | EPF/EPS/EDLI rates notified 1 Jul 2026 | https://www.scconline.com/blog/post/2026/07/06/epf-eps-edli-contribution-rates-notified/ | Secondary |
