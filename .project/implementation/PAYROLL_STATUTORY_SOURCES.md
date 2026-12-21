# Payroll statutory values: provisional defaults and their sources

Status: **PROVISIONAL. Not approved by the owner. No compliance is claimed** (owner decision, 2026-12-12; AGENTS.md).

Research date: 2026-12-12, for wages paid in FY 2026-27 (tax year 2026-27). The research was done by a delegated research agent. Many .gov.in sites refused automated fetches (incometaxindia.gov.in and labour.gov.in returned 403). Each value is tagged:

- **P**: read in a primary text (Gazette, Finance Bill, PIB factsheet, state department site).
- **S**: secondary sources only (payroll vendors, law-firm alerts, tax portals).
- **K**: the statute as the researcher knew it, not re-read in this research.
- **C**: sources conflict. The engine stores the value used and the alternative.

The payroll engine stores each value as a versioned rule-set row with `effective_from`, `source` and this tag. Changing a value creates a new version; it never edits an old one. Since Z-20 (IMP-241, owner decision D-10) these values are the database's defaults (`app.statutory_rule_defaults`, migration 00122): a company adds its own versions on Payroll › Settings › Statutory rules, from a date after its last closed payroll month, and its payroll adviser confirms and locks each one. The owner approved the values on 2026-12-20; they show "Owner-approved; awaiting adviser confirmation" until the adviser confirms them.

## Owner verification needed before any real payroll run

1. ~~The Gazette text of S.O. 5109(E)~~ **Read in official sources on 2026-12-16** (`.project/research/KARNATAKA_POLICY_RESEARCH_2026-12-16.md`, "EPF wage ceiling verification"): ₹25,000 from 17 Sep 2026 for EPF, EPS and EDLI; September 2026 prorated by calendar days. Still for the CA: the joint-option "fifteen thousand" text in EPS para 4(2) (built as 8.33% plus 1.16% above ₹15,000, Z-21c) and the September 2026 proration. The EPF Scheme 2026 higher-wage paragraph was located and read on 2026-12-20 (para 9(4); Z-21 research section B).
2. The ESI re-notification under the Code on Social Security (reported as S.O. 6339(E), 20 Nov 2026).
3. S.O. 4710(E) and 4711(E), 25 Aug 2026 (bonus), and whether the employer's state has notified its own.
4. The Income-tax Act, 2025 sections 19, 156 and 202, the HRA rule of the Income-tax Rules, 2026, the gratuity exemption section, and how an employee opts out of the default regime.
5. The official schedules for Tamil Nadu LWF, Karnataka PT and Telangana PT.

## 1. Income tax on salary

| Item | Value used | Effective | Source | Tag |
| --- | --- | --- | --- | --- |
| Governing law | Income-tax Act, 2025; salary TDS under s.392 (replaces s.192) | 1 Apr 2026 | Finance Bill 2026 cl.2(10), egazette.gov.in/WriteReadData/2026/269757.pdf; CBDT press release (title only) | P |
| Default regime | New regime, s.202 (was 115BAC) | tax year 2026-27 | as above | S |
| New regime slabs | 0–4L nil; 4–8L 5%; 8–12L 10%; 12–16L 15%; 16–20L 20%; 20–24L 25%; above 24L 30% | tax year 2026-27 (unchanged from FY 2025-26) | secondary reports of Budget 2026 | S |
| Standard deduction | ₹75,000 new regime; ₹50,000 old regime | as above | secondary | S |
| Professional tax (IMP-191) | Deducted from salary income under the old regime only, in the TDS projection (the year's tax paid and projected), off-cycle and settlement TDS and the Form 130 draft; not under the new regime | tax year 2026-27 | Income-tax Act 1961 s.16(iii) (secondary); the 2025 Act's section not read | S (CA to confirm) |
| Rebate (s.156, was 87A) | New: up to ₹60,000 where total income ≤ ₹12L, with marginal relief above ₹12L. Old: up to ₹12,500 where income ≤ ₹5L | as above | secondary; one table names s.191 | C (section number only) |
| Cess | 4% Health and Education Cess on tax plus surcharge | as above | Finance Bill 2026 | P |
| Surcharge | 10% above ₹50L; 15% above ₹1Cr; 25% above ₹2Cr; 37% above ₹5Cr; capped at 25% under the new regime; marginal relief on each threshold | as above | Finance Bill 2026, First Schedule Part III Para F | P (25% cap inferred) |
| Old regime slabs (under 60) | 0–2.5L nil; 2.5–5L 5%; 5–10L 20%; above 10L 30% | as above | Finance Bill 2026, First Schedule Part III Para A | P |
| Old regime slabs (60–79; 80+) | Nil up to ₹3L; nil up to ₹5L; then as above | as above | Finance Bill 2026 (lines not read in full) | K |
| 80C (s.123) cap | ₹1,50,000 | as above | secondary | S |
| 80D (s.126) caps | ₹25,000 (₹50,000 senior), plus the same for parents | as above | secondary; s.126 read on incometaxindia.gov.in 2026-12-20 (Z-21) | S |
| Other old-regime deductions (Z-21a, IMP-242) | s.127 (80DD) ₹75,000, ₹1,25,000 severe; s.128 (80DDB) ₹40,000, ₹1,00,000 senior; s.129 (80E) interest in full; s.133 (80G) within 10% of adjusted gross total income; s.124(3) (80CCD(1B)) NPS ₹50,000; s.153 (80TTA/80TTB) ₹10,000 savings interest, ₹50,000 all deposit interest at 60 and over; old regime only | tax year 2026-27 | the 2025 Act's sections read on incometaxindia.gov.in 2026-12-20 (`.project/research/Z21_STATUTORY_RESEARCH_2026-12-20.md` section A); the site's text may predate Finance Act 2026 | S (P/C on the "up to" reading of s.127) |
| The earlier employer's salary and tax, Form No. 122 (Z-21f, IMP-247) | A mid-year joiner gives the earlier employer's salary and the tax deducted; proved like a section, and once proofs are due a run credits the tax only as verified (DEFAULT, D-10, for the adviser) | 1 Apr 2026 | Income-tax Rules 2026 rule 205 (research Z21_STATUTORY_RESEARCH_2026-12-20 A.3) | P |
| Form No. 124 particulars (Z-21e, IMP-246) | Landlord's name, address and PAN where the rent exceeds ₹1,00,000 a year, and the relationship; the lender's name, address and PAN | 1 Apr 2026 | Income-tax Rules 2026 rule 205, Table Sl. 1 and 3, read on incometaxindia.gov.in | P |
| Home-loan interest, self-occupied | ₹2,00,000 | as above | secondary; section variously s.22, 26 or 72 | C (section number only) |
| HRA exemption (old regime) | Least of HRA received; rent minus 10% of salary; 50% of salary in Mumbai, Delhi, Kolkata, Chennai, Bengaluru, Hyderabad, Pune, Ahmedabad, else 40% | 1 Apr 2026 | Income-tax Rules, 2026 (notified 20 Mar 2026), reported as Rule 279 | S |
| Opting out of the default regime | The employee declares the old regime to the employer for TDS | — | CBDT Circular 04/2023 under the 1961 Act; 2025 Act equivalent not found | K |

## 2. EPF, EPS and EDLI

| Item | Value used | Effective | Source | Tag |
| --- | --- | --- | --- | --- |
| Labour Codes in force | All four Codes | 21 Nov 2025 | PIB factsheet, static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251122702601.pdf | P |
| Wages (Code s.2(88)) | Basic + DA + retaining allowance; excluded components above 50% of total remuneration are added back | 21 Nov 2025 | PIB factsheet | P |
| Employee PF | 12% of PF wages | unchanged | secondary | S |
| Employer | 3.67% EPF + 8.33% EPS | unchanged | secondary | S |
| Wage ceiling (EPF, EPS and EDLI) | ₹25,000 a month (₹15,000 up to 16 Sep 2026) | 17 Sep 2026 (date of publication) | S.O. 5109(E), Gazette of India Extraordinary No. 4918, 17 Sep 2026 (Code on Social Security s.2(89)), supersedes S.O. 2702(E) of 29 May 2026; EPFO FAQ Q5 (scope) | P (read official, 2026-12-16) |
| EPS employer share | 8.33% of wages up to the ceiling, rounded to the rupee (50 paise up): maximum ₹2,083 a month (₹1,250 before 17 Sep 2026) | 17 Sep 2026 | EPS 2026 paras 4(1), 4(3) (G.S.R. 527(E), 29 Jun 2026); EPFO FAQ Q13; PIB 23 Sep 2026 | P |
| EPS Central Government 1.16% | base stays ₹15,000 (display and reconciliation only; the employer does not pay it) | 17 Sep 2026 | G.S.R. 890(E), 15 Oct 2026 (EPS para 4(2)) | P |
| EDLI | 0.50%, maximum ₹125 a month | 17 Sep 2026 | S.O. 5109(E) | P |
| September 2026 | prorated by calendar days: 1-16 Sep at ₹15,000 (×16/30), 17-30 Sep at ₹25,000 (×14/30); one ECR for the month | Sep 2026 | EPFO FAQ Q7-Q11 | P (CA to confirm the method) |
| EPS membership | an EPF member outside EPS whose wages on 17 Sep 2026 are at or below ₹25,000 joins EPS from that date; a new joiner above ₹25,000 does not | 17 Sep 2026 | G.S.R. 847(E), 25 Sep 2026 (EPS para 7(1)(iii)); EPFO FAQ Q9, Q13, Q29, Q31 | P |
| EPS age limit (IMP-191) | No EPS from the wage month whose first day is on or after the 58th birthday (the birthday month is charged); the employer's 12% goes to EPF. Setting `eps_age_limit` (58), versioned and lockable. **Deferred pension (Z-21c):** a member recorded as deferring contributes to EPS to the PF rule's `deferredPensionAge` (60) | — | Code on Social Security s.2(82) proviso (58 for Chapter III; egazette, read); EPS 2026 para 12(9) (deferral, contributions to 60 by the member's option; G.S.R. 527(E), read); the birthday-month charge from EPFO's circular of 26 Sep 2025 (secondary) | P (birthday month S) |
| EPS non-members (IMP-191) | Recorded per employee by HR: `joined_above_ceiling` (first joined EPF on or after setting `eps_new_member_cutoff`, 1 Sep 2014, with pay above the ceiling then; under EPS 2026 above ₹25,000) with the date, or `other`. EPS wages and contribution 0; the employer's 12% goes to EPF. The run flags a joiner above the ceiling on the joining day who is recorded in EPS (`eps_check`, Z-21c: a new EPF member above the ceiling is not in EPS, one who was a member before stays) and a non-member at or below a ceiling that rose in the month (`eps_enrol`, G.S.R. 847(E)); payroll decides, as only it knows the person's earlier EPF history. The 1 Sep 2014 cutoff is history for records before 17 Sep 2026 | 29 Jun 2026 (EPS 2026); 17 Sep 2026 (847(E)) | EPS 2026 para 7(1)(i)-(iii) (G.S.R. 527(E), G.S.R. 847(E), read); EPS 1995 para 6(a) as amended by G.S.R. 609(E) (secondary, history) | P (CA to confirm each record) |
| PF ceiling across a month's runs (IMP-193) | Per member per wage month: each run (monthly, off-cycle, settlement) charges EPF, EPS and EDLI only on the PF wages that the month's approved runs left under the ceiling; wage-class pay counts in the month that pays it (KL-170) | IMP-193 | The ceiling is a monthly figure (S.O. 5109(E)); applying it across a month's runs is an agent default | K (CA to confirm) |
| Split month as built (IMP-187) | Any wage month in which a ceiling version starts: each side's wages min(wages, ceiling) × its calendar days ÷ the month's days, rounded to the paisa, summed; contributions on the sum at the month-end version's rates; the run line keeps both parts and the government's 1.16% base (min(wages, ₹15,000) the same way; ECR totals only, never charged). Members recorded outside EPS with full-month PF wages at or below a ceiling that rose in the month are flagged `eps_enrol` for HR (KL-177) | 17 Sep 2026 and any later version | S.O. 5109(E); EPFO FAQ Q7; G.S.R. 890(E); G.S.R. 847(E) | P (method: CA to confirm) |
| Ceiling setting (IMP-187) | `statutory_output_settings.pf_wage_ceiling` (₹25,000) from `pf_wage_ceiling_from` (17 Sep 2026), area `statutory_outputs` (versioned, lockable); earlier days keep the coded versions; a change may not reach a closed payroll month (422) | 17 Sep 2026 | S.O. 5109(E) default; company setting | P (provisional, CA to confirm) |
| Higher wages / joint option (Z-21c) | Per employee: none; `employee` (the employee alone on the full wages, the employer on the ceiling, admin charges on the full wages: EPF Scheme 2026 para 19); `joint` (both shares on the full wages, the employer's above EPS to EPF; EPS and EDLI on the ceiling; admin charges on the full EPF wages: para 9(4), 18(3), 28(2); EPS para 4(1); EDLI para 5(1)). The ECR's EPF wages are the full wages. **EPS-1995 higher pension** (joint and in EPS; existing cases only): employer EPS 8.33% of the whole wage plus `higherPensionExtraPercent` (1.16%) of the part above the government limit (₹15,000) | 29 Jun 2026 (EPF Scheme 2026) | EPF Scheme 2026 paras 9(4), 18, 19, 28 (G.S.R. 525(E), read); EPS 2026 para 4(1), 4(2) second proviso (G.S.R. 527(E), read); EDLI 2026 para 5(1) (G.S.R. 526(E), read) | C: the 9.49% may be read as on the whole wage; whether para 19's admin charges fall on the employer as coded (CA to confirm) |
| PF admin charge | 0.50%, minimum ₹500 per establishment a month | 1 Jun 2018 | — | K |
| EDLI admin charge | Nil | 1 Apr 2017 | — | K |

## 3. ESI

| Item | Value used | Effective | Source | Tag |
| --- | --- | --- | --- | --- |
| Rates | Employee 0.75%; employer 3.25% | 1 Jul 2019 | secondary | S |
| Wage ceiling | ₹21,000 a month (₹25,000 for persons with disability) | re-notified 21 Nov 2026, amount unchanged | S.O. 6339(E), 20 Nov 2026, text read in a gazette copy on an unofficial host (Z-21) | P (unofficial host) |
| Contribution periods | 1 Apr–30 Sep and 1 Oct–31 Mar; coverage continues to the period's end when wages rise above the ceiling after it begins (Z-21b, IMP-243) | 21 Nov 2026 (periods); 8 May 2026 (continuation) | ESI (General) Regulations 2026 reg. 5(1); S.O. 2351(E) of 8 May 2026 under the Code's s.2(26) (egazette.gov.in) | P |
| Contribution basis and rounding | On actual wages, each share rounded up to the next rupee | 8 May 2026 | SS (Central) Rules 2026 r.19(1) (PRS copy) | P |
| Low daily wage | No employee share at an average daily wage up to ₹176; the employer pays (Z-21b) | re-notified 21 Nov 2026 | S.O. 6338(E) citing the 1950 Rules r.52 (G.S.R. 638(E), 2019); the rule number was not readable in the notification | C |
| Person with a disability, employer share | Rule 19(2): no employer share for up to three years, reimbursed by the Central Government. **DEFAULT (IMP-243):** the employer share is charged and payroll claims the reimbursement; the adviser confirms | 8 May 2026 | SS (Central) Rules 2026 r.19(2) | P (handling a default) |

## 4. Professional tax (Art. 276(2) cap ₹2,500 a year)

| State | Value used | Effective | Source | Tag |
| --- | --- | --- | --- | --- |
| Maharashtra, men | ≤ ₹7,500 nil; ₹7,501–10,000 ₹175 a month; above ₹10,000 ₹200 a month, ₹300 in February | 1 Apr 2023 | MahaGST rate schedule, Profession Tax Act 1975 | P |
| Maharashtra, women | ≤ ₹25,000 nil; above ₹25,000 ₹200 a month, ₹300 in February | 1 Apr 2023 | as above | P |
| Maharashtra, exemptions (IMP-099) | Exempt: aged 65 or over (from the date of birth, on the last day of the month); armed forces; benchmark disability; parent or guardian of a child with one. Not offered: textile badli workers, MPKBY agents, CRPF and BSF | disability clause 1 Apr 2023 | s.27A, Act on mahagst.gov.in (read 2026-12-14) | P |
| Karnataka | Below ₹25,000 nil; from ₹25,000 ₹200 a month, ₹300 in February | 1 Apr 2025 | Karnataka Act No. 33 of 2025 (copy on taxguru.in) | C (threshold < ₹25,000 or ≤ ₹24,999; equal for whole rupees) |
| Karnataka, exemption (IMP-099) | Aged 65 or over | — | s.3(2) proviso, consolidated Act on PRS (primary text, unofficial host) | P |
| Telangana | ≤ ₹15,000 nil; ₹15,001–20,000 ₹150 a month; above ₹20,000 ₹200 a month. Exempt: a disability of 40% or more (entry 39) | no date shown | First Schedule, tgct.gov.in (read 2026-12-14) | P |
| Tamil Nadu, Greater Chennai Corporation | Half-yearly income: ≤ ₹21,000 nil; ₹21,001–30,000 ₹180; ₹30,001–45,000 ₹425; ₹45,001–60,000 ₹930; ₹60,001–75,000 ₹1,025; above ₹75,000 ₹1,250 | second half of 2024-25 | GCC revenue department page, chennaicorporation.gov.in (read 2026-12-14; "Above 75,001" matches) | P |
| Tamil Nadu, other local bodies | Not configured; each local body has its own table | — | — | — |
| Gujarat (IMP-099) | ≤ ₹12,000 nil; above ₹12,000 ₹200 a month. Scope: the State's schedule where the State Government is the designated authority; municipal corporations collect in their own areas, and that they use the same table was not verified (said in Settings). Not built: the Act's exemptions (text unreadable) and Explanation II's proportionate tax on leaving mid-month | 1 Apr 2022 | Commercial Tax rate schedule, commercialtax.gujarat.gov.in (read 2026-12-14) | P |
| West Bengal (IMP-099) | ≤ ₹20,000 nil; to ₹30,000 ₹100; to ₹50,000 ₹140; to ₹1,00,000 ₹170; above ₹208 a month. Earlier periods refused (earlier schedule not researched). Section 26 exemptions not offered | 1 Oct 2026 | WB Finance Act 2026 s.3(2A) (Gazette, read); Schedule on wbxpress | C (notification 1407-F.T. of 18 Aug 2026 or 1607-F.T. of 16 Sep 2026; Schedule not read on an official host) |
| Odisha | Not configured: PT repealed | 1 Apr 2026 | Odisha PT (Repeal) Act 2026, Gazette No. 4793, 23 Oct 2026 (read) | P |

## 5. Labour Welfare Fund

| State | Value used | Periodicity | Source | Tag |
| --- | --- | --- | --- | --- |
| Maharashtra | Employee ₹25, employer ₹75 | Half-yearly, June and December wages | Deloitte alert, payroll guides | S |
| Karnataka | Employee ₹50, employer ₹100 (government ₹50) | Yearly, December wages | Karnataka LWF (Amendment) Act 2024, Gazette 10 Jan 2025 | S |
| Telangana | Employee ₹2, employer ₹5 | Yearly, December | secondary | S |
| Tamil Nadu | Employee ₹20, employer ₹40 (alternative on the official page: ₹10 and ₹20 under G.O. Ms. No. 16 of 2015) | Yearly, December, due 31 Jan | TN LWF (Amendment) Act 2021 and G.O.(Ms) No. 161 (secondary); labour.tn.gov.in (primary, possibly stale) | C |

## 6. Gratuity

| Item | Value used | Effective | Source | Tag |
| --- | --- | --- | --- | --- |
| Eligibility | 5 years' continuous service (not needed on death or disablement); fixed-term employees after 1 year, pro rata | 21 Nov 2025 | Code on Social Security s.53(1); Social Security (Central) Rules 2026 r.33(1)(a), G.S.R. 344(E) (central sphere); PIB factsheet 22 Nov 2025. Employees carry no fixed-term flag yet, so the report applies five years to everyone | P |
| Formula | 15 days' wages per completed year (part above 6 months counts as a year, exactly six does not); monthly wage ÷ 26 | 21 Nov 2025 | Code on Social Security 2020 s.53(2) and Explanation 3, Gazette CG-DL-E-29092020-222111; in force by S.O. 5319(E) of 21 Nov 2025 (research of 2026-12-14) | P |
| Payable ceiling | ₹20,00,000 per person (IMP-103) | 29 Mar 2018, carried over | S.O. 1420(E) under the 1972 Act (gazette original read 2026-12-14, https://egazette.gov.in/WriteReadData/2018/184299.pdf), kept in force by Code s.164(2)(a) and confirmed by MoLE FAQs (30 Dec 2025 Q12; 25 Oct 2026 Q129); no newer s.53(3) notification found (negative search) | P |
| Wages | Code s.2(88) with the 50% add-back | 21 Nov 2025 | PIB factsheet | P |
| Tax-free ceiling | ₹20,00,000 (a claimed rise to ₹25 lakh for private employees is treated as unreliable) | 29 Mar 2018 | old s.10(10)(iii); 2025 Act section not verified | S |

## 7. Bonus

| Item | Value used | Effective | Source | Tag |
| --- | --- | --- | --- | --- |
| Eligibility | Wages ≤ ₹21,000 a month and at least 30 days' work in the year | 21 Nov 2025 (central sphere only) | S.O. 4710(E) and 4711(E), 25 Aug 2026; Khaitan & Co alert 4 Sep 2026 | S |
| Calculation ceiling | ₹7,000 a month or the minimum wage, whichever is higher | as above | as above | S |
| Rates | Minimum 8.33% (or ₹100), maximum 20% | — | Code on Wages ss.26 and 31 | K |

## 8. Minimum wages

State-specific and schedule-specific; not configured as defaults. No national floor wage had been notified as of July 2026 (Wages (Central) Rules 2026, G.S.R. 343(E), 8 May 2026; secondary). The engine warns when an employee's configured minimum wage is above their wages, but holds no minimum-wage table.

## 9. Run computation and deposit dates (IMP-079; tag P, owner to confirm)

- **Paid days.** The period's days are the calendar days of the month, or a fixed 26 or 30 (settings; BR-PAY-003 open). Paid days are those days less the calendar days before joining or after exit and the loss-of-pay days, never below zero. Each salary component is prorated by paid days over the period's days and rounded to the rupee, half up. One-time pay is not prorated.
- **Mid-month revisions.** The revision in force on the last day employed in the month applies to the whole month; arrears for back-dated revisions are not computed yet (KL-101).
- **PF wages.** "Wages" components, plus any excess of excluded components above 50% of all remuneration (Code on Wages, section 2 above).
- **Closed months (Z-21d).** A payroll month is closed for every payroll setting and statutory rule version once any run of it is approved or paid (regular, off-cycle or settlement; IMP-245).
- **ESI coverage.** Covered in a month when the month's regular wages are within the ceiling, when the wages in force on the contribution period's first day (or the joining day, if later) were, or when an approved regular run earlier in the period charged ESI; so a rise above the ceiling keeps the person covered to 30 September or 31 March (S.O. 2351(E); Z-21b, IMP-243). The ₹25,000 ceiling applies to a person recorded with a disability (the PT class).
- **Professional tax.** Monthly schemes every month. Half-yearly schemes (Chennai) in September and March, on the half-year's gross from approved runs plus the month's gross. A woman follows the state's women's table where it has one (IMP-097; gender "other" or not recorded follows the general table). Nobody is charged where the state exempts their age or recorded class (IMP-099).
- **TDS.** Projected taxable salary = taxable pay in approved runs this tax year + this month's taxable pay + the full monthly taxable salary for each later month to March in which the employee is still employed. Tax on it, in the company's default regime (declarations are not built), less TDS already deducted, spread over the months left including this one. Without an operative PAN, the higher of that tax and 20% of taxable income (IMP-096): Income-tax Act 2025 s.397(2)(b)(i) and Rule 162(3)(c) (read 2026-12-14). Nil below the taxable limit and no cess at 20% rest only on CBDT Circular 08/2013 under the 1961 Act, not re-issued (tag C). An Aadhaar quoted in place of a PAN (s.262(7)) is treated as no PAN (owner decision pending).
- **Deposit dates shown on the run.** EPF and ESI by the 15th of the next month; TDS by the 7th of the next month, or 30 April for March. Professional tax and LWF depend on the state and show no date.

## 10. Statutory output formats (IMP-178, IMP-179; owner decision 2026-12-16 item 25 and F5; tag per format, all provisional)

Every output is generated from an approved or paid run only, is marked **"Verify before filing"** (in the file itself, its name and the screen) and claims no compliance. The formats are settings with their source (area `statutory_outputs`, migration 00085); a run's files keep the settings version its approval recorded. The research behind them is `.project/research/KARNATAKA_POLICY_RESEARCH_2026-12-16.md` section 5. On 2026-12-17 the official sources were tried again: the EPFO ECR 2.0 Introduction PDF downloaded but its text is compressed and could not be extracted with the tools installed (no `pdftoppm`); the older EPFO file-structure PDF returned 404; no ESIC upload template was found on an official host; the Karnataka PT Rules PDF failed on gst.karnataka.gov.in (certificate error) and gst.kar.nic.in (no such host). Nothing new was verified that day, so every field below rests on the 2026-12-16 reading.

| Output | Format and fields | Source | Tag | What is not verified |
|---|---|---|---|---|
| EPF ECR (text file) | ECR 2.0 regular return, one line per member, 11 fields in order: UAN, name, gross wages, EPF wages, EPS wages, EDLI wages, EE share, EPS contribution, ER share (EPF difference), NCP days, refund of advances (0); whole rupees, half up; fields joined by `#~#`; no header; LF line ends. EPS and EDLI wages are the run's own (IMP-191: EPS wages 0 for a member past the age limit, 58 by default, or recorded outside EPS; each capped at the ceiling and never above EPF wages). NCP days are the days of the month before joining and after leaving plus the loss-of-pay days, half days rounded up by default (F5; a setting: up or down), never above the month's days; no line end after the last line. A member with no UAN recorded is left out and named in a warning. | EPFO, "Introduction: Electronic Challan cum Return Version II" (epfo.gov.in, read 2026-12-16) for the fields and their rules; EPFO "Revamped ECR" page (no change in format from Sep 2025). The separator and no-header rule are from the older EPFO file-structure document as quoted by secondary sources. | C | The `#~#` separator and no header (official PDF 404); the final line end (secondary: no blank line at the end); the age rule and EPS membership (KL-163); arrear ECR lines (a separate file in the official format) are not produced. |
| ESI contribution register (CSV; not an upload file, IMP-191) | Heading lines (title and month, the notice, the format, the employer and ESI code), then IP number, IP name, employee code, days paid, total monthly wages, employee contribution, employer contribution, reason code for zero working days (0, or 2 for a leaver in the month, or blank with a warning for a zero row to choose in the portal), last working day (dd/mm/yyyy); a total line. Lines with an ESI contribution, and everyone with an ESI insurance number recorded but no contribution (a zero row; Codex review 2026-12-17). A missing IP number prints "Not set" and is named in a warning. | Secondary sources for the ESIC monthly contribution upload's column order (payroll vendors, published templates); the ESIC Employers Booklet (esic.gov.in, read 2026-12-16) has no file format. | S | The column order and headings; the reason codes; days are whole, a part day rounded up (IMP-191); the portal takes an Excel (.xls) template, not CSV, so this is a register to copy from, not an upload file. |
| ESI upload (CSV, IMP-191) | One heading row and the six columns of the ESIC monthly contribution template: IP number, IP name, number of days for which wages were paid or payable (whole days, a part day rounded up), total monthly wages, reason code for zero working days, last working day (dd/mm/yyyy). No notice line (the notice is in the file name and on the screen). People without an IP number are left out with a warning; zero rows as in the register. | The six columns of the ESIC monthly contribution template as given by secondary sources (Zoho, PocketHRMS, an MC template copy; research 2026-12-17); the ESIC Employers Booklet has no file format. | S | The template and its guidance sheet; the reason codes; the last working day with days paid (S3); paise in wages; the portal takes .xls with every column as text, so the rows are copied into its template (KL-153). |
| Professional tax monthly register (CSV) | Heading lines (title, month, state), the notice, the format, the employer and PT registration; then employee code, name, PAN (masked to the last five, or "Not furnished"), gross salary, professional tax deducted for everyone paid in the run; totals of employees and tax by amount deducted; the statement's due date: the 20th of the next month for a monthly statement, or of the month after the financial-year quarter for a quarterly one (setting `pt_statement_frequency`: by amount, the default, quarterly where the month's tax is at or below `pt_quarterly_threshold`, ₹5,000; or always monthly or quarterly; IMP-191). | Karnataka Tax on Professions, Trades, Callings and Employments Act 1976 s.6A(1), consolidated text (prsindia.org, unofficial host, read 2026-12-16). | S | The prescribed statement form (reported as Form 5-A) was not read; this register is not that form; the PT e-portal's upload layout; other states' statements. |
| Form 130 Part B/C draft (PDF) | Marked DRAFT and "Verify before filing" on every page. Part B: salary paid and tax deducted by quarter from the employee's approved runs of the tax year. Part C: the computation of income and tax on the payroll engine's rules (standard deduction by regime; old regime: professional tax paid, section 123 (80C of the 1961 Act) with PF, home-loan interest and the HRA exemption from the latest submitted declaration and proofs as at March), tax due, TDS deducted and the balance; under the new regime professional tax is shown as not deductible (IMP-191). Tax years from 2026-27 only; an earlier year is refused (Form 16 under the 1961 Act is not drafted). | Income-tax Rules 2026 rule 215 (incometaxindia.gov.in, read 2026-12-16): Form No. 130 replaces Form 16, with Parts A, B and C, generated from the department's portal (rule 215(1)); owner decision F5 (a draft in place of Form 16 Part B). | C | The layout and fields of Form No. 130 (the form page returned 403); whether an employer may issue any part outside the portal. Form 24Q (Form 138) is prepared in the CA's utility and is not produced. |

## 11. Settlement due dates (Z-27a, IMP-272; owner decisions D-14 (2) and D-10; tag S)

| Value | Default | Source | Tag |
|---|---|---|---|
| Wages to a leaver | Within 2 working days, counted from the last working day | Code on Wages 2019 s.17(2), in force 21 Nov 2025: removal, dismissal, retrenchment, resignation or closure. It adds resignation to the Payment of Wages Act 1936 s.5(2). Read 2026-12-21 from secondary sources: the advocatekhoj.com bare act, livelaw.in and taxguru.in, plus the Ministry of Labour FAQ as reported (s.17 covers wages only, not other dues). The literal text can run from the resignation itself; the setting allows the acceptance as the trigger. | S |
| Gratuity | Within 30 days of the last working day | SS Code 2020 s.56(3) (EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 4) | S |
| Service certificate and relieving letter | Within 10 days | Model Standing Orders 2026 para 14(1)(ii) (research section 6) | S |

## 12. Exit reporting (Z-27d, IMP-275; owner decision D-14 (5); tag S, secondary sources, provisional)

Read 2026-12-21. No primary EPFO or ESIC page was reachable; the ESIC user manual was read from a copy an HR software vendor hosts. Check each item on the portals before filing.

| Item | What the product does | Source | Tag |
|---|---|---|---|
| ESI: where the exit goes | The last working day and a reason code only on a row of zero days and zero wages. A leaver paid in their last month has an ordinary row that month; their exit row is in the next month's file. A leaver not paid in their last month has the exit row in that month's file. | ESIC monthly contribution upload, user manual: "Reason for 0 wages (If Wages '0') & Last Working Day ... For other reasons, last working day must be left BLANK" (greytHR-hosted copy of the ESIC manual); payrolltool.in, "ESIC MC file upload template reason codes" | S |
| ESI reason codes | 2 left service (resignation, termination, end of contract, absconding, medical), 3 retired, 5 expired (death), 10 retrenchment (a termination payroll recorded as a retrenchment in the settlement, Z-28d). | The template's codes 0 to 13 (payrolltool.in, as above); no code for dismissal or absconding apart, so 2 (inference) | S |
| ESI zero rows of people who did not leave (Z-28d, KL-155) | Payroll chooses the code for each when making the file: 0 without reason, 1 on leave, 6 non-implemented area, 7 compliance by the immediate employer, 8 suspension of work, 9 strike or lockout, 11 no work, 12 does not belong to this employer, 13 duplicate IP; no last working day. Code 4 (out of coverage) is not offered: an older guide lists it among the codes that take a last working day. Left blank with a warning when not chosen. | The template's codes as copied by vendor pages (payrolltool.in; greytHR community); an older MC template copy (scribd.com, "Copy of MC Template1": 0 without reason, 1 on leave, 2 left service); an older guide: the last working day is required for left service, retired, out of coverage, expired and retrenchment. Searched 2026-12-21; no ESIC page found | S |
| EPFO: Mark Exit | Listed for HR: Member › Member Profile, the UAN, Mark Exit; the exit reason; the date of exit for EPF and EPS (the last working day, by practice); then Member › Approval. Reasons: Cessation (Short Service), Superannuation, Retirement, Death in Service, Permanent Disablement. | hrstop.thedocs.in (EPFO employer guide, secondary); the reasons as in the old Annexure-II codes C, S, R, D, P | S |
| ECR | No exit column: the ECR 2.0 file has 11 fields per member. The product adds nothing to it. | EPFO ECR 2.0 file structure (section 10) | S |

## 13. Settlement's statutory heads (Z-27c, IMP-276; owner decisions D-14 and D-10; tag S, provisional; rule family exit_compensation)

Read 2026-12-21. The central Codes come from the PRS bill texts, not the Gazette. Telangana comes from Indian Kanoon. The adviser confirms each value.

| Value | Default | Source | Tag |
|---|---|---|---|
| Retrenchment compensation | 15 days' average pay for every completed year of continuous service, or part above 6 months, after 1 year | IR Code 2020 s.70(b); s.66 (240 days in 12 months is a year) | S |
| A day's pay | Monthly pay ÷ 26 | Practice under the Industrial Disputes Act s.25F (adviser to confirm) | S |
| Average pay | The code wages of the salary in force | s.2(d) averages the three complete calendar months before; simplified, adviser to confirm | S |
| Worker Re-skilling Fund | 15 days' last drawn wages, paid by the employer into the fund; shown as a note | IR Code s.83 | S |
| Retrenchment compensation tax-free | Rs 5,00,000 | Old s.10(10B); its carry-over into the Income-tax Act 2025 s.19 is unverified (eztax.in, secondary) | S |
| Telangana service compensation | 15 days' average wages for each year of continuous employment after 1 year (none needed on death); half a year or more counts | Telangana Shops and Establishments Act 1988 s.47(1), (3), Explanation (1)(b), (e) | S |
| Who gets it | Termination other than for misconduct, resignation, retirement, medical (infirmity), death | s.47(1), (3). Not end of contract or absconding | S |
| With gratuity | Not paid where gratuity is paid | s.47(5) names the Payment of Gratuity Act, now the SS Code (reading carried over) | S |
| Average wages a day | The previous month's earnings ÷ the days worked, otherwise fixed gross ÷ 26 | Explanation (1)(b): the 30 days before | S |
| Statutory bonus at exit | The minimum 8.33% on the calculation floor (Rs 7,000) × 12, for the share of the accounting year (April to March) to the LWD | Code on Wages ss.26, 27; bonus family (section 7) | S |
| Bonus coverage | 20 or more persons on the rolls on a day of the accounting year; 30 days worked | s.41(2), s.26(1) | S |
| Bonus disqualification | Payroll records a dismissal for misconduct | s.29 | S |

Not applied: the notice forfeiture of Telangana's Explanation (2), the minimum wage as the bonus base, and the Rs 100 minimum bonus (s.26(1), which never binds above one month on the floor).


## 14. Filing due dates (Z-28e, IMP-291; owner decisions D-10 and D-15; tag C overall, provisional; rule family filing_due)

- **TDS deposit (salary).** By the 7th of the next month; March's by 30 April. Income-tax Rules 2026 r.218, which keeps r.30 of the 1962 Rules (incometaxindia.gov.in; P).
- **TDS statement, Form 138 (was 24Q).** Q1 by 31 July, Q2 by 31 October, Q3 by 31 January, Q4 by 31 May: r.219. The Form 138 FAQ gives Q1; Q2 to Q4 come from taxguru.in (C).
- **PF.** Within 15 days of the wage month's end: EPF Scheme para 38(1), as quoted in an ITAT order and practitioner pages (S). That the month is the month wages are paid is the alternative reading.
- **ESI.** Within 15 days of the month's end: ESI (Central) Regulations reg 31, as quoted (S).
- **Professional tax.** The PT register's s.6A rule (section 10 and IMP-191).
- **LWF.** Karnataka 15 January (s.7A), Tamil Nadu 31 January (s.17), Telangana 31 January, Maharashtra 15 July and 15 January (s.6BB) (K, not re-read).
- **Not modelled.** Holidays, government deductors and TCS.
- **The run screen's deposit dates** (section 9, IMP-079) are fixed in code with the same values and do not read this family yet.
- Full note: STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md.
- **The LWF register** (Z-28f, IMP-292; format lwf_register_v1, S, provisional) prints this date for the state of the payroll settings; no state's prescribed LWF return was read.
