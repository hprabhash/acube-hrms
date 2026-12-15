# Attendance, absence and shifts: statutory research and provisional defaults (2026-12-15)

For BR-ATT-001 (working hours, shifts, grace period, half-day threshold, late marks), PRD ATT-001 to ATT-007 (ATT-004 is Blocked on these rules), the absence side of payroll (LOP), BR-LVE-001/002 where they touch attendance, and BR-GRT-001 Q4 (days actually worked).

This is read-only research by an agent. It is not legal advice, and nothing in it claims compliance. Under the owner decision of 2026-12-12, every value below is a **provisional, configurable, versioned default with its source** until the owner (and, for statutory items, a legal adviser) approves it.

**Tags.** **P** means an official text was read in this pass: a Gazette of India PDF from egazette.gov.in, a Ministry of Labour and Employment (MoLE) PDF, or a state Act scan or state gazette. **S** means a secondary source: a law firm, news, an aggregator, or a statute copy on a non-official host such as Indian Kanoon or lawgist. **NV** means not verified, or a negative search. **Statute**, **Policy** and **Practice** mark where a rule comes from. Confidence is **High** (P, clear words), **Medium** (P but interpretation needed, or S from a reliable host), **Low** (S only, or an inference).

**Method.** Official PDFs were downloaded with PowerShell `Invoke-WebRequest` and their text extracted with pypdf. All dates read are 2026-12-15. State Acts and notifications were researched in two parallel read-only passes whose findings are merged in section 1.3 and section 6; their failures are listed in the source table.

**Demo branches (apps/api/internal/apitest/seed.go, read 2026-12-15).** Chennai head office and Coimbatore (Tamil Nadu), Bengaluru (Karnataka), Pune (Maharashtra). **No Telangana branch is seeded**; Telangana is covered because the brief asks for it and the company may open there. The design's holiday screen also shows a Nagercoil (Tamil Nadu) branch.

---

## 0. What the product, design and code already say

- **PRD (docs/product/PRD.md L230-240).** ATT-001 punches with source and time (Proposed). ATT-002 geofence, radius a policy value (Blocked). ATT-003 month heatmap with present, late, half day, leave, holiday, weekend, absent (Proposed). **ATT-004 "Shifts, grace period, half-day threshold, late marks and their consequences are unresolved and conflicting" (Blocked).** ATT-005 corrections in 15-minute steps with a reason, approved in the inbox or the HR queue (Proposed). ATT-006 eSSL biometric push every 5 minutes (Post-MVP, Blocked). ATT-007 WFH monthly limit conflicting, 2 vs 8 days (Blocked).
- **Decision register.** BR-ATT-001 is Open with options "A: one company policy. B: configurable per branch, with approved values". Attendance is `Blocked` on BR-ATT-001, BR-APR-001 and BR-DATA-001.
- **Design, `Attendance.dc.html` (employee view):** shift "09:30 – 18:30"; grace "15 minutes", with late defined as "Check-in after 09:45 grace time"; "Half-day below 4h 30m"; geofence 200 m; the day note "Two late arrivals this month; a third triggers a half-day deduction under the attendance policy"; a correction drawer with Missed check-in, Missed check-out, Wrong time, Location; day statuses Present, Late, Left early, WFH, Leave, Weekly off.
- **Design, `AttendanceAdmin.dc.html` ("Shifts & rules" tab, L2279-2280):** shifts General "Mon – Fri · 60 min lunch" 09:00 – 18:00; Flexi "Core hours 11:00 – 16:00", 8h a day; **US support "Mon – Fri · night allowance" 18:30 – 03:30**. Rules: late mark "After a 15-minute grace period" 09:15; Leaving early (LEO) "Over 2 hours early counts as a half day" (Handbook 7.2); geofence 200 m; WFH more than 2 days a month needs RM approval.
- **Handbook (design copy, `Handbook.dc.html`):**
  - 3.1: Monday to Friday, 09:00 to 18:00, 60-minute lunch; hours "may vary" with work exigencies.
  - 3.2: Saturday and Sunday are weekly holidays; work on a weekly off or public holiday earns a compensatory off on "any of the weekdays in the following week", with manager approval.
  - 3.3: repeated late arrival is "recorded as misconduct". 3.4 and 7.6: unauthorised absence is misconduct and LOP.
  - 7.2 LEO: leaving more than 2 hours early is a half-day leave.
  - 7.5: ten fixed public holidays a year; the company may swap a holiday for a working day "except national holidays".
  - **7.10 LOP sandwich rule:** "If LOP overlaps a weekend or holiday, those days are also considered LOP", with the Monday-to-Friday example becoming 7 days. "If the employee fails to report to duty on the specified date after sanctioned LOP, it is deemed that the employee has abandoned his/her service."
  - Timesheet policy mentions overtime "earned and taken" approved by the supervisor.
- **Conflicts inside the design (record under IMP-074):** shift 09:00 – 18:00 (handbook 3.1, admin "General") vs 09:30 – 18:30 (employee view); late after 09:15 (admin) vs after 09:45 (employee view; 09:30 + 15); the half-day rule exists twice in different forms (worked under 4h 30m; left more than 2 h early); three lates = half day appears only as a note.
- **Payroll code (read-only).** `apps/api/internal/payroll/payrun/payrun.go` counts LOP in **tenths of a day** (`LOPTenths`), so half days are already representable. Payable days use `PayableDaysBasis`: **`calendar` (provisional default, BR-PAY-003 open)**, `fixed_26` or `fixed_30` (`api.gen.go` L1163-1175). Paid days = period days − days not employed − LOP. Dated LOP from approved unpaid leave exists (IMP-095). Nothing in payroll yet reads attendance.

---

## 1. Working hours, intervals, spread-over and weekly off

### 1.1 OSH Code, 2020: in force, and what it says (Statute, P)

- **In force from 21.11.2025.** S.O. 5321(E) of 21 Nov 2025 (Gazette CG-DL-E-21112025-267884, P): "the Central Government hereby appoints the 21st day of November, 2025 as the date on which the provisions of the said Code, shall come into force". The whole Code, not parts. Confidence High. (IR Code: S.O. 5320(E), same day, egazette 267883, P.)
- **It does not repeal the state Shops and Establishments Acts.** s.143(1) repeals 13 central Acts (Factories Act, Contract Labour Act and others); no state S&E Act is in the list (P). MoLE FAQ compilation 25.10.2026 Q229 leaves the overlap to s.120 ("benefits more favourable ... shall continue") (P). Both regimes must be read together; the more favourable to the worker wins. Confidence High on the text, Medium on the result.
- **Who it covers.** "Establishment" is a place with **ten or more workers** (s.2(1)(v)(i), P). "Worker" (s.2(1)(zzl), P) covers "manual, unskilled, skilled, **technical**, operational, clerical or supervisory work" but **excludes** a person "employed mainly in a managerial or administrative capacity" and a person "employed in a supervisory capacity drawing wage exceeding eighteen thousand rupees per month". MoLE FAQ Q256 (P): the s.25 working-hour provisions "are applicable to workers as defined under section 2 (1)(zzl)". So software engineers doing technical work are likely "workers"; managers and well-paid supervisors are not. That is an inference on job content, case by case. Confidence Medium.
- **s.25(1) (P):** "No worker shall be required or allowed to work ... for more than— (a) eight hours in a day; and (b) the period of work in each day ... with such intervals and spread overs, as may be notified by the appropriate Government."
- **s.26(1) (P):** no worker "shall be allowed to work ... for more than six days in any one week". s.26(3): where an exemption deprives a worker of weekly holidays, compensatory holidays "within the month in which the holidays were due or within the two months immediately following".
- **s.28 (P), shifts past midnight:** the weekly holiday is 24 consecutive hours from the end of the shift, and "the hours he has worked after midnight shall be counted in the previous day". s.2(1)(q): a "day" is 24 hours from midnight (FAQ Q238, P).
- **s.29 (P):** no overlapping relays doing the same work at the same time, unless exempted. **s.31 (P):** display a notice of periods of work.
- **Appropriate Government.** For an IT company the appropriate Government under the OSH Code is the **State**, not the Centre (the central sphere is railways, mines, ports, banks, insurance, telecom and the like: FAQ Q222, P). So the OSH (Central) Rules below are a reference, not the governing rules, and **state OSH rules govern** where notified (section 1.3).
- **OSH (Central) Rules, 2026** (G.S.R. 345(E), 8 May 2026; MoLE copy, P):
  - r.64(1): "No worker shall be required or allowed to work in an establishment for more than forty eight hours in a week." No daily cap, interval or spread-over for general workers is stated in r.64.
  - r.67: notice of the weekly holiday, including electronic boards; staggered rest days per relay or person.
  - r.68: compensatory holidays spaced no more than two in a week; a compensatory holiday owed must be given before discharge and "shall not be reckoned as part of any period of notice".
  - FAQ Q222 and Q245 (P): "8 hours per day for daily wagers and 48 hours in a week for other than daily wager. States/UTs prescribe working hours for establishments in their jurisdiction." FAQ Q196 (P): "some flexibility to extend daily hours with the consent of workers on payment of overtime".
- **Wages (Central) Rules, 2026** (G.S.R. 343(E), egazette 272365, P), under Code on Wages s.13 (applies where minimum wages are fixed):
  - r.5: normal working day 8 hours for daily-wage employees; for others, so fixed that weekly hours do not exceed **48**.
  - **r.6(1): one rest day a week; "in case of less than six-days working week, the rest day shall include Saturday and Sunday"; "the remaining days of the week shall be paid rest days".** The Explanation counts "any leave or holiday, with or without pay" in the qualifying run of working days. (Relevant to the sandwich rule, section 5.3.)
  - r.6(2): no work on the rest day unless a substituted rest day is given "in a week immediately before or after", and never more than ten days in a row without one. r.6(4): work on a rest day is paid at the overtime rate.
  - r.7: night shifts follow the same "hours after midnight count to the previous day" rule.
- **Model Standing Orders, 2026, Schedule C (service sector)** (S.O. 2312(E), 8 May 2026, egazette 272341, P):
  - **para 4(1) proviso: "in case of IT Sector, the working hour shall be as per agreement or conditions of appointment between employer and workers."**
  - para 7: more than one shift at the employer's discretion; workers may be moved between shifts; **21 days' written notice** to start, stop or alter shift working (no notice in an emergency, by agreement, or by Government order).
  - para 9: work from home "subject to conditions of appointment or agreement".
  - Applicability: industrial establishments with **300 or more workers** (IR Code s.28, P, per the exit research). Below that, the MSO is a useful reference, not binding.

### 1.2 Reading

The statutory frame for an IT office is: **at most 48 hours a week; at most 6 days a week; one weekly rest day (Saturday and Sunday for a five-day week where the Wages Rules apply); intervals and spread-over as the State sets them.** The daily cap is 8 hours in OSH s.25(1)(a), but the central rules and MoLE read it as a daily cap for daily wagers and a weekly cap for others; the state S&E Acts still set their own daily caps, intervals and spread-over (section 1.3). The company's 09:00 – 18:00 with a 60-minute lunch is 8 working hours, 9 hours spread-over, 40 hours a week; it sits inside every limit found.

### 1.3 State Shops and Establishments Acts and IT exemptions

Every OSH Code state rule for these four States is still a **draft** as far as could be found: Karnataka draft 23.01.2026, Tamil Nadu draft 2022, Maharashtra draft "Misc-1026/C.R.14/Lab-10" of 30.04.2026, Telangana draft about 08.05.2026 (all S; no final text found, NV). An ELP note of December 2026 lists only Maharashtra's Wages, SS and IR rules as notified (S). **So today the state S&E Acts, as amended and exempted, are the working rules for hours.**

| Item | Karnataka (S&CE Act 1961) | Tamil Nadu (S&E Act 1947) | Maharashtra (S&E Act 2017, as amended by Ordinance VIII of 2025) | Telangana (S&E Act 1988, with G.O.s) |
|---|---|---|---|---|
| Daily / weekly hours | s.7(1): 9 h a day, 48 h a week (P) | s.14(1): 8 h a day, 48 h a week (P) | s.12: **10 h a day** (was 9), 48 h a week; objects: 10 h includes rest intervals (P) | s.16: 8 h / 48 h (S); **G.O.Rt.No.282 of 05.07.2025: commercial establishments other than shops exempt from ss.16-17 on condition of 10 h a day, 48 h a week** (P* copy) |
| Daily total with overtime | s.7(1): 10 h (P) | Act 27 of 2018: **10.5 h a day, 57 h a week** (P) | Not stated after amendment (NV) | G.O.282: within 10 h a day (P*) |
| Rest interval | s.9: no more than 5 h before at least **1 h** rest (P) | s.14(2): **1 h after 4 h** (P; scan garbled, same words clear in s.9(2)) | s.12: at least 30 min after at most **6 h** (was 5) (P) | s.17: 1 h after 5 h (S); G.O.282: 30 min after 6 h (P*) |
| Spread-over | s.10: 12 h (P) | s.15: 12 h (P) | s.14: **12 h** (was 10.5) (P) | s.18: 12 h (S); G.O.282: 12 h (P*) |
| Overtime rate | s.8: twice normal wages (P) | s.31: twice ordinary rate (P) | s.15: twice (P) | s.37: twice (S) |
| Overtime trigger | beyond 9 h a day or 48 h a week (s.8, P) | beyond s.14 hours (8 / 48) (P) | s.15 still reads "beyond nine hours a day" (not amended) or 48 a week (P) | Act: beyond 8 / 48 (S); G.O.282 and IT G.O.Ms.No.5: beyond **48 h a week** (P*) |
| Overtime cap | s.7(1): **50 h in three continuous months** (P) | No quarterly cap; the daily/weekly totals above (P) | s.15: **144 h in three months** (was 125) (P) | Act: 6 h a week (S); G.O.282: **144 h a quarter** (P*) |
| Weekly holiday | s.12(3): one whole day (P) | s.16(1): one whole day (P) | s.16, s.18(1): at least 24 consecutive hours; 7-day opening allowed; a lost weekly holiday compensated within 2 months; rest-day work at 2× (P) | s.19: one whole day (S) |
| Applicability | Act 38 of 2026 (gazette 04.09.2026, P): **new s.3(1)(k), the Act does not apply to an "Establishment employing ten or more workers, if already registered under the Occupational Safety, Health and Working Conditions Code, 2020"** | All establishments | Registration from 20 workers (was 10); below 20, an intimation (P) | All establishments |
| 24x7 / IT exemption | No current IT/ITES exemption from the Act found (NV). 24x7 notifications under ss.11-12 reported (02.01.2020 for 3 years; 27.09.2024), conditions 8 h / 48 h, rotational weekly off, women not beyond 8 pm normally (S; gazette NV). IT/ITES exemption from the **Standing Orders Act**, LD 328 LET 2023, 10.06.2024 to 09.06.2029 (S) | **G.O.(D) No. 207, LWSD (K2), 08.05.2025** (gazette Ex. No. 214, P): establishments with 10 or more persons exempt from ss.7(1) and 13(1) for 3 years from 05.06.2025, on conditions: rotational weekly off in Form S, 8 h / 48 h, with overtime at most 10.5 h / 57 h, women's night work (section 3) | No IT/ITES exemption under s.34 found (NV); IT/ITES Policy 2023 is about incentives (S) | **G.O.Ms.No.5, LET&F, 07.06.2024** (P* copy): IT/ITES establishments exempt from ss.15, 16, 21, 23 and 31 for 4 years from 30.05.2024, on conditions: 48 h week with overtime beyond, weekly off, compensatory holiday for work on notified holidays, women's night-work safeguards, soft-copy registers |

**Readings.**

- **Karnataka gap (important).** If the Bengaluru branch has ten or more workers and is registered under the OSH Code, Act 38 of 2026 takes it out of the Karnataka S&CE Act entirely (hours, overtime cap, women at night, leave). The OSH Code then governs, but the Karnataka OSH rules (which would set intervals, spread-over and the quarterly overtime cap) are only a draft. The product should keep the S&CE values as the Karnataka default (they are the more protective benchmark) and flag the question for the legal adviser. Confidence Medium.
- **Strictest common values** across the four States: **8 h a day** (TN), **48 h a week** (all), **1 h interval after at most 4 h** (TN), **12 h spread-over** (all), **50 h overtime a quarter** (KA). The company's 09:00 – 18:00 with a 60-minute lunch (handbook 3.1) fits all four, provided the lunch starts no later than 4 hours after the shift begins (13:00 for a 09:00 start).
- The design's "Flexi" shift (8 h a day, core 11:00 – 16:00) and the 18:30 – 03:30 US shift (9 h spread, 8 h net if it has a 1-hour break) also fit, subject to the TN 4-hour interval rule and the women's night-work conditions.

### 1.4 Provisional defaults (hours)

| Setting | Default | Source | Confidence |
|---|---|---|---|
| `workweek.days` | Monday to Friday | Handbook 3.1, 3.2 (Policy) | High (as policy) |
| `workweek.weekly_off` | Saturday, Sunday | Handbook 3.2; Wages (Central) Rules r.6(1) | High |
| `shift.general` | 09:00 – 18:00, 60-minute unpaid break, 8 h net | Handbook 3.1, admin design (Policy) | Medium (design conflict with 09:30 – 18:30) |
| `hours.max_daily_normal` (per branch state) | TN 8 h; KA 9 h; MH 10 h; TG 10 h (G.O.282; 8 h if the G.O. lapses) | Section 1.3 | Medium-High |
| `hours.max_daily_with_ot` (per branch state) | TN 10.5 h; KA 10 h; MH not stated (use 12 h spread-over); TG 10 h | Section 1.3 | Medium |
| `hours.max_weekly` | 48 h normal; TN 57 h including overtime | OSH s.25 reading, Central Rules r.64, Wages Rules r.5, state Acts | High |
| `hours.max_spread_over` | 12 h (all four States) | KA s.10, TN s.15, MH s.14 (amended), TG s.18 / G.O.282 | High (KA, TN, MH) / Medium (TG) |
| `hours.rest_interval` (per branch state) | TN: 60 min after at most 4 h; KA: 60 min after at most 5 h; MH: 30 min after at most 6 h; TG: 30 min after at most 6 h (G.O.282). Company default: one 60-min break starting no later than 4 h into the shift | Section 1.3 | Medium-High |
| `hours.max_consecutive_days` | 6 (a rest day at least once in 7 days; substituted rest day within the week before or after; never more than 10 days in a row) | OSH s.26(1); Wages Rules r.6(2) | High |
| `shift.change_notice_days` | 21 days (as a default for all branches, binding only where the MSO applies) | MSO Sch. C para 7 | High (text) / Medium (applicability) |
| Per-branch override | Allowed; every rule is effective-dated and versioned per branch (BR-ATT-001 option B) | Decision register | — |

---

## 2. Overtime

### 2.1 Central law (Statute, P)

- **OSH s.27 (P):** "There shall be paid wages at the rate of **twice the rate of wages** in respect of overtime work, where a worker works ... for more than such hours of work in any day or in any week as may be prescribed ... and the period of overtime work shall be calculated on a **daily basis or weekly basis, whichever is more favourable** to such worker: Provided that a worker shall be required to work overtime by the employer **subject to the consent of such worker**: Provided further that the appropriate Government may prescribe the total number of hours of overtime."
- **Code on Wages s.14 (P):** for an employee whose minimum wage is fixed, hours beyond a normal working day are paid at "not less than twice the normal rate of wages".
- **OSH (Central) Rules r.69 (P):** overtime beyond 8 hours a day (daily wager) or 48 hours a week (others); twice the rate; paid "at the end of each wage period"; **fraction rounding: 15 to 30 minutes counts as 30 minutes, more than 30 minutes counts as an hour**; for monthly-paid workers the **daily wage is 1/26 of monthly wages**; and "no worker shall be allowed to work overtime exceeding **one hundred forty-four hours in any quarter**". (In the printed rule the 144-hour proviso follows sub-rule (4), which lists exceptional circumstances for docks, mines and construction; MoLE FAQ Q231 and Q246 read it as the general central-sphere cap.) The 1/26 divisor is for overtime only.
- **MoLE FAQ (P):** Q43, overtime is due to an "Employee, including worker, whose minimum rate of wages is fixed"; Q214, twice the normal rate beyond 8 hours a day or 48 a week; Q231 and Q246, **"States have to prescribe quarterly overtime hour's limit for the establishments in the State sphere"**; Q230, the overtime base is OSH "wages" s.2(1)(zzj) including the 50% add-back; Q149, the employer must ensure working hours, intervals and overtime for remote workers too (MSO para 9).
- **Who is excluded.** Managers and administrators, and supervisors drawing over ₹18,000 a month, are not OSH "workers" (s.2(1)(zzl), P), so the OSH overtime rule does not bind for them. There is **no general salary ceiling** for IT staff in the OSH Code; a well-paid engineer doing technical work is still a "worker". State S&E Acts have their own exclusions (section 1.3). Confidence Medium.

### 2.2 Provisional defaults (overtime)

| Setting | Default | Source | Confidence |
|---|---|---|---|
| `ot.enabled` | Off by company default; on per shift or per eligible employee category | Policy (an IT salaried workforce rarely pays OT; the law requires it for "workers" who actually work beyond the limits) | Medium |
| `ot.eligibility` | Employees whose role category is not "managerial/administrative" and not "supervisory above the notified wage"; HR marks the category per designation | OSH s.2(1)(zzl) | Medium (role judgement) |
| `ot.threshold` (per branch state) | Daily or weekly, whichever gives more: TN beyond 8 h / 48 h; KA beyond 9 h / 48 h; MH beyond 9 h / 48 h (literal s.15, not amended); TG beyond 48 h a week (G.O.282, G.O.Ms.No.5) | OSH s.27; section 1.3 | Medium |
| `ot.rate_multiplier` | 2.0 | OSH s.27; CoW s.14 | High |
| `ot.base` | OSH "wages" (basic + DA + retaining allowance, with the 50% add-back) ÷ 26 ÷ normal daily hours | OSH s.2(1)(zzj), FAQ Q230; Central Rules r.69(3) | Medium (state rules may differ) |
| `ot.rounding` | 15-30 min → 0.5 h; over 30 min → 1 h; under 15 min → 0 | Central Rules r.69(2), FAQ Q247 | Medium (central rule as reference) |
| `ot.quarterly_cap_hours` (per branch state) | KA 50 h per three months; MH 144 h; TG 144 h; TN no quarterly cap, but 10.5 h a day and 57 h a week including overtime; company-wide default for a new State: 50 h (the lowest found) | KA s.7(1), MH s.15, TG G.O.282, TN Act 27 of 2018; Central Rules r.69 (144, reference) | High (KA, MH) / Medium (TG, TN) |
| `ot.requires_consent` | Yes: written consent captured per request or per standing agreement, revocable | OSH s.27 first proviso | High |
| `ot.pre_approval` | Manager pre-approves; timesheet approval confirms actual hours (handbook timesheet policy) | Policy | — |
| `ot.payment` | In the wage period in which it is worked | Central Rules r.69(1) | Medium |
| `holiday_work.compensation` | Compensatory off within the statutory window (section 6), or twice wages where the state holiday Act requires; employee may not lose both | State holiday Acts; Wages Rules r.6(4) | Medium |

---

## 3. Night shifts and women at night

- **OSH s.43 (P):** "Women shall be entitled to be employed in all establishments for all types of work under this Code and they may also be employed, **with their consent before 6 a.m. and beyond 7 p.m.** subject to such conditions relating to safety, holidays and working hours or any other condition ... as may be prescribed by the appropriate Government."
- **OSH (Central) Rules r.83 (P)**, conditions for women "during night or before 6.00 a.m. and beyond 7.00 p.m":
  - (a) **written consent**;
  - (b) no employment against the maternity benefit provisions of the SS Code;
  - (c) **"adequate transportation facilities ... to pick-up and drop such employee at her residence"**;
  - (d) well-lit workplace and passages; toilets, washrooms and drinking water near the workplace; **CCTV** on the way to them;
  - (e) safe, secure and healthy working conditions;
  - (f) **dedicated emergency telephone numbers displayed** at the establishment and inside vehicles;
  - (h) compliance with the POSH Act, 2013.
  - MoLE FAQ Q197 and Q227 (P) restate these. Central-sphere rule; the State's own rules and the S&E Act govern an IT office (section 1.3).
- **Shifts past midnight:** OSH s.28 and Wages Rules r.7 (P): hours after midnight belong to the previous day; the rest day is 24 hours from the end of the shift. The design's "US support" shift (18:30 – 03:30) is therefore one working day dated to its start.
- **Night allowance.** No statute found that fixes a night or shift allowance for IT offices (NV). The design's "night allowance" is policy. MoLE FAQ (compilation item listing exclusions, L266) treats shift allowance as a pay component, not a statutory entitlement (P).

**State rules on women at night.**

| State | Window and rule | Conditions | Tag |
|---|---|---|---|
| Karnataka | S&CE s.25 as substituted by Act 40 of 2020: night work for a woman "who is so willing" | Written willingness; free transport with GPS and adequate security; rotation; security guards; separate rest rooms; crèche cost on the employer; ss.7-10 and 12 still apply; breach can cancel registration. Act 38 of 2026 omitted conditions (h) to (o) (driver checks, routes, control room, emergency app) | P |
| Tamil Nadu | Act silent on women at night (s.18 restricts only young persons). G.O.(D) No. 207 of 08.05.2025: women not beyond 8 pm "in normal circumstances"; with written consent, 8 pm – 6 am | "adequate protection of their dignity, honour and safety"; transport for women on shifts, with a notice at the entrance; rest rooms and lockers; Internal Complaints Committee under the POSH Act | P |
| Maharashtra | S&E 2017 s.13(2): women 7 am – 9.30 pm; 9.30 pm – 7 am only with consent | Dignity, safety, anti-harassment protection, doorstep transport. Rules 2018 r.13(2) (read in MCGM's official undertaking form): consent in Form "L"; at least 3 women per night shift; police-verified drivers and guards; one extra day's leave per 2 months of night work; 12-hour gap when switching day/night; no night shift for 24 weeks around childbirth | P (Act) / P, machine-read scan (rule) |
| Telangana | Act s.23: women not before 6 am or after 8.30 pm (S). G.O.Rt.No.476 of 13.10.2022 exempts all establishments from s.23 with consent, transport and guards (S; G.O. text NV). IT/ITES: G.O.Ms.No.5 of 07.06.2024 exempts from s.23 | IT G.O.: security and to-and-fro transport from home; driver background checks; weekly route plan; **no woman picked up first or dropped last**; control room; security for pickups and drops before 6 am and after 8 pm | P* (IT G.O.) / S |

The strictest common rule set: written consent, home pick-up and drop with GPS and verified drivers and guards, no woman first-pick or last-drop, at least 3 women per night shift (MH), CCTV and lighting, emergency numbers, an ICC, and a maternity block (24 weeks around childbirth in MH).

**Provisional defaults (night work).**

| Setting | Default | Source | Confidence |
|---|---|---|---|
| `night.women_window` (per branch state) | Company default 19:00 – 07:00 (covers every rule found); per state: TN 20:00 – 06:00; MH 21:30 – 07:00; TG 20:30 – 06:00 (Act) / 20:00 – 06:00 (IT G.O. security); KA "night" undefined, use the OSH 19:00 – 06:00 | OSH s.43; section 3 state table | High (OSH, MH, TN) / Medium (KA, TG) |
| `night.allowance_window` | 22:00 – 06:00 for the night-allowance flag | Policy | Low |
| `night.min_women_per_shift` | 3 in Maharashtra branches; off elsewhere | MH Rules 2018 r.13(2) | Medium |
| `night.day_night_switch_gap_hours` | 12 h between a day and a night shift, all branches (MH rule applied everywhere as good practice) | MH Rules 2018 r.13(2) | Medium |
| `night.no_first_pickup_last_drop` | On for all branches | TG G.O.Ms.No.5 | Medium |
| `night.women_consent_required` | Yes: a recorded, dated, revocable written consent before a woman is rostered in the window; roster blocked without it | OSH s.43; r.83(a); state conditions | High |
| `night.women_safeguards_checklist` | Per branch: transport pick-up and drop, lighting, CCTV, emergency numbers, POSH committee; roster blocked until HR attests the branch checklist | r.83; state conditions | Medium |
| `night.maternity_block` | No night rostering against SS Code maternity provisions; in Maharashtra, none for 24 weeks around childbirth | r.83(b); MH Rules 2018 r.13(2) | High / Medium |
| `shift.cross_midnight_day` | The working day is the shift's start date | OSH s.28; Wages Rules r.7 | High |
| `night.allowance` | Off by default; amount set per shift by the owner | Policy | — |

---

## 4. Shift patterns and daily attendance rules (company policy, not statute)

**No Indian statute found fixes a grace period, a late-mark count, a half-day threshold or a regularisation window for an IT office.** These are company policy. Statute only frames them:

- MSO Sch. C para 10 (P): workers must be at work at the notified time; a late worker "shall be liable to deduction of wages as provided under Code on Wages"; a worker "shall be deemed absent if he fails to attend duty" without written permission; "A worker who habitually report late or remains absent shall be liable to deduction of wages". "Habitual" = **three or more times in the preceding twelve months** (Sch. C para 1A(1)(c), P). Habitual late attendance is misconduct (para 24(5)(d), P).
- **Code on Wages s.20(2) (P):** a deduction for absence may not bear to the wages "a larger proportion than the period for which he was absent bears to the total period ... during which by the terms of his employment he was required to work". **A late-mark rule that deducts a half day for three late arrivals of a few minutes each deducts more than the period of absence.** That is a legal risk under s.18 and s.20, so the default below records late marks for conduct and does **not** convert them to LOP automatically. Confidence Medium (reading of text; no ruling found).
- Attendance by identity card, biometrics "or any other system" (para 10(4), P); no proxy punching (para 10(5), P). Electronic registers are allowed (OSH Central Rules r.72(1)(iv), FAQ Q268, P).

**Provisional defaults (Policy; owner to approve).**

| Setting | Default | Why |
|---|---|---|
| `shift.types` | Fixed (General 09:00 – 18:00), Flexi (core 11:00 – 16:00, 8 h net), Night/US support (18:30 – 03:30), Rotating (a weekly roster of fixed shifts) | Admin design; rotating added because the brief asks for it |
| `shift.assignment` | Per employee, effective-dated, default from the branch; roster changes need the notice in section 1.4 | MSO para 7 |
| `late.grace_minutes` | 15 | Both design screens agree on 15 |
| `late.mark_after` | Shift start + grace (09:15 for General) | Admin design; employee view's 09:45 assumes a 09:30 start |
| `late.half_day_after_count` | **Off** (record only); if the owner turns it on, the design value is 3 lates in a calendar month = 0.5 day **leave** debited first, LOP only when no leave, with notice to the employee | Design note; CoW s.20 risk above |
| `late.very_late_minutes` | Arrival more than 120 min after shift start is treated as the first half absent (0.5 day), unless regularised | Mirrors LEO 2-hour rule (handbook 7.2) |
| `early_leave.half_day_minutes` | Leaving more than 120 min before shift end without approved LEO = 0.5 day | Handbook 7.2 |
| `day.full_day_min_hours` | 8 h net for General (shift length minus break); Flexi 8 h; the core-hours window must be covered | Handbook 3.1 |
| `day.half_day_min_hours` | 4 h 30 min worked; below that with a punch = absent for the day unless regularised or leave applied | Employee design "Half-day below 4h 30m" |
| `day.single_punch` | One punch only = "missed punch", status pending, not absent, until the regularisation window closes | Policy |
| `regularisation.window_days` | 7 calendar days after the day; closes at the payroll attendance cut-off if earlier | Policy (agent default) |
| `regularisation.monthly_limit` | 3 requests a month without HR override | Policy (agent default) |
| `regularisation.step_minutes` | 15 | PRD ATT-005 |
| `wfh.monthly_without_approval` | 2 days (above needs RM approval) | Handbook 3.5, admin design (ATT-007 conflict 2 vs 8 open) |
| `attendance.payroll_cutoff` | 25th of the month; later days roll to next month's LOP | Policy (agent default) |

---

## 5. Absence and loss of pay

### 5.1 Unauthorised absence (Statute and Policy)

- Handbook 3.4, 7.6: unauthorised absence is misconduct and LOP (Policy).
- MSO Sch. C para 10(7) (P): absent without written permission = deemed absent. Para 24(5)(l) (P): **"continuous absence without permission and without satisfactory cause for more than ten days"** is misconduct. Para 24 requires suspension rules, an enquiry and a "reasonable opportunity of making representation" before dismissal.
- **No statute deems an employee to have abandoned service** after a number of days; that comes from standing orders, the appointment letter or the handbook ("deemed abandoned" in 7.10). Courts generally require notice and an opportunity to explain before treating absence as abandonment (S, general case law, not researched in depth). Confidence Medium.
- Deduction for absence is authorised (CoW s.18(2)(b), s.20, P) but proportional (s.20(2)).

### 5.2 LOP computation basis

- Payroll already supports `calendar` (default), `fixed_26` and `fixed_30` (BR-PAY-003 open). One LOP day = monthly wage ÷ period days.
- **CoW s.20(2) caps the deduction at the proportion of the absence to the period the employee "was required to work"** (P). On a calendar basis, one day of absence on a five-day week costs 1/30 or 1/31 of the month, while the employee was required to work about 21 or 22 days; 1/22 would be the s.20 ceiling. **Calendar and fixed-30 bases are below the ceiling (lawful, favourable to the employee). Fixed-26 is below it too for a five-day week.** A working-day divisor (1/21, 1/22) sits exactly at the ceiling. The current default is therefore the safer one. Confidence Medium.
- **Default:** keep `calendar`; attendance sends LOP in tenths of a day; no new basis needed.

### 5.3 Sandwich rule (Policy, with a legal risk)

- Handbook 7.10 counts weekends and holidays inside or adjacent to an LOP run as LOP (Policy).
- Against it: the Wages (Central) Rules r.6(1) make the weekly rest days of a five-day week "paid rest days", and its Explanation counts "any leave or holiday, with or without pay" toward the qualifying working days (P). Where those rules apply (minimum-wage employees, central sphere), charging Saturday and Sunday as LOP because Friday was unpaid is hard to square. For an IT company the State's rules govern, and whether they say the same was **not checked (NV)**. CoW s.20(2) also measures absence against days the employee "was required to work" (P); a weekly off is not such a day.
- OSH s.32(1)(iv) (P): for annual leave with wages, "any holidays falling between the leave availed ... shall be excluded from the period of leave", so a weekend or holiday inside **paid** earned leave is not debited. Handbook 7.2 agrees ("exclusive of intervening weekends or public holidays").
- **Defaults:**
  - `leave.sandwich_paid_leave` = **off** (weekends and holidays inside paid leave are not counted). Source: OSH s.32(1)(iv), handbook 7.2. Confidence High.
  - `lop.sandwich` = **off by default**, owner switch "Handbook 7.10" available, flagged "legal review required". When on: only weekly offs and holidays **wholly enclosed** by LOP days on both sides are charged, never a single adjacent weekend at the start or end of a run. Confidence Medium.

### 5.4 Absconding

| Setting | Default | Source |
|---|---|---|
| `absence.unauthorised_alert_days` | Manager and HR alerted after 2 consecutive working days with no punch, leave or WFH | Policy |
| `absence.absconding_notice_days` | After **3** consecutive working days, HR sends a first notice to report or explain (email and registered post to the address on record) | Policy (agent default) |
| `absence.absconding_threshold_days` | Case opened as "Absconding" (the Exits separation type) after **more than 10** consecutive days of unauthorised absence, and only after a second notice and a reply window of 7 days | MSO Sch. C para 24(5)(l) (P); procedure para 24 |
| `absence.absconding_auto_separation` | **Never automatic.** HR records the decision after the enquiry or the notices; the last working day is the last day present; F&F still follows the two-working-day rule | MSO para 24; CoW s.17(2) (exit research) |
| `lop.post_lop_no_report` | Handbook 7.10 "deemed abandoned" is shown as a policy prompt to start the absconding steps, not as an automatic separation | Handbook 7.10; MSO para 24 |

---

## 6. National and festival holidays

### 6.1 State law

| State | Law and coverage | Minimum paid holidays | Mandatory days | Work on a holiday | Tag |
|---|---|---|---|---|---|
| Karnataka | Industrial Establishments (National and Festival Holidays) Act 1963; s.2(4)(i) covers "any shop or commercial establishment" under the S&CE Act | **10**: s.3, 26 Jan, 15 Aug, 2 Oct + "five other", raised by the proviso to "seven including first day of May and first day of November" for establishments not under the Government of India | 26 Jan, 1 May, 15 Aug, 2 Oct, 1 Nov (Rajyotsava); 5 festivals chosen from the Schedule after consulting employees. s.3A: paid holiday on polling day | s.5(2), at the employee's option: "twice the wages" or wages for the day plus "a substituted holiday with wages on any other day" | P text on a third-party host (courtbook.in); PRS copy 404 |
| Tamil Nadu | Industrial Establishments (National, Festival and Special Holidays) Act 1958; s.2(e)(i) covers establishments under the S&E Act | 4 national + festival holidays fixed by the Inspector after consultation; **the number is unreadable in the scan (NV)**; the usual figure is 5, total **9** (S) | 26 Jan, 1 May, 15 Aug, 2 Oct | s.5(2): at least 24 hours' written notice to the employee and the Inspector; s.5(2)(b), at the employee's option: twice the wages, or wages plus a substituted paid holiday "on one of the three days immediately before or after" | P (count S) |
| Maharashtra | S&E Act 2017 s.18(7) | **8** paid festival holidays a calendar year | 26 Jan, 1 May, 15 Aug, 2 Oct; the other 4 agreed before the year starts | **Double the daily average wages and a substitute day off** (both); holiday pay = daily average wage excluding overtime | P |
| Telangana | S&E Act 1988 s.31 (S); the 1974 holidays Act applies to factories (text NV). Hyderabad 2026 list under s.31: Proc. B/692/2025 of 17.12.2025, 9 holidays (P* scan) | **9** notified by the Government | 26 Jan, 1 May, 15 Aug, 2 Oct, **2 Jun (Telangana Formation Day)**; establishments close on these days (S) | Act: only hostels, restaurants, theatres and amusement establishments may work, with a compensatory holiday within 30 days (S). IT/ITES G.O.Ms.No.5: compensatory holiday for work on notified holidays (P*) | S / P* |

- MSO Sch. C para 5 (P): holidays and the national and festival holiday list must be displayed; "If a worker is required to work on any Holidays, he/she shall be given benefits as per prevalent law(s)". OSH r.66 gives 10 holidays to working journalists and sales promotion employees only (P), not to IT staff.
- **Handbook 7.5 (10 fixed holidays) meets every count** above, provided each branch's ten include that State's mandatory days: 1 Nov in Karnataka and 2 Jun in Telangana are the ones a single company-wide list would miss. The design's holiday screen (`Holidays.dc.html`) already has per-branch "Regional" holidays (Kannada Rajyotsava for Bengaluru only), National, Festival and Optional types.
- Handbook 7.5's power to swap a holiday for a working day "except national holidays" may conflict with the state lists, which fix the festival days in advance (TN by the Inspector, MH before the year, KA after consultation). Swaps should be limited to non-statutory company holidays.

### 6.2 Provisional defaults (holidays)

| Setting | Default | Source | Confidence |
|---|---|---|---|
| `holidays.min_paid_per_branch` | KA 10; TN 9; MH 8; TG 9; company floor 10 (handbook 7.5) | Section 6.1 | High (KA, MH) / Medium (TN, TG) |
| `holidays.mandatory_days` | All branches: 26 Jan, 1 May, 15 Aug, 2 Oct. Plus KA 1 Nov; TG 2 Jun. Locked: cannot be deleted, swapped or marked optional | Section 6.1 | High (KA, TN, MH) / Medium (TG) |
| `holidays.polling_day` | Paid holiday on a notified polling day for the branch's constituency (KA s.3A; general election law) | KA Act s.3A | Medium |
| `holidays.optional_count` | 2 optional (restricted) holidays per year, on top of the minimum; not counted toward the statutory minimum | Design (Optional type); Policy | Low |
| `holiday_work.compensation` (per branch state) | KA and TN: employee chooses 2× wages, or wages plus a substitute holiday (TN: within 3 days before or after; KA: any day); MH: 2× wages **and** a substitute day; TG: compensatory holiday within 30 days; company default where nothing applies: comp-off within the next 30 days (handbook 3.2 says "following week") | Section 6.1; handbook 3.2 | Medium |
| `holiday_work.notice` | 24 h written notice to the employee (and, in TN, the Inspector) before requiring holiday work | TN Act s.5(2) | Medium |
| `weekly_off_work.compensation` | Substitute rest day within the same or adjacent week (Wages Rules r.6(2)); MH: within 2 months and rest-day work at 2× | Wages Rules r.6; MH s.16-18 | Medium |
| `comp_off.expiry_days` | 30 days from the day worked; never lapses unused before exit (OSH r.68(4): given before discharge, not counted in notice) | Policy; OSH Central Rules r.68(4) | Medium |

---

## 7. Days actually worked for the gratuity fifth-year rule (BR-GRT-001 Q4)

From the gratuity research (`.project/implementation/STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md`, sections 3 and 4; SS Code text P):

- **SS Code s.54(B)(a) (P):** deemed one year of continuous service if, in the 12 calendar months before the date of calculation, the employee "actually worked" **190 days** (below ground in a mine, **or in an establishment which works for less than six days in a week**) or **240 days** (any other case).
- **This company works five days a week (handbook 3.1, 3.2), so the 190-day figure applies, not 240.** This is the plain words of s.54(B)(a)(i); confidence High on the text, Medium on applying it (no ruling found on an IT office). The gratuity research's Q4 default spoke of "240 days"; it should be **190 days for five-day-week branches**, configurable per branch.
- **Explanation to s.54(B), days that count as "actually worked" (P):** (i) days of lay-off under agreement, standing orders or law; (ii) **leave with full wages** earned in the previous year; (iii) absence for temporary disablement from an employment injury; (iv) for a woman, **maternity leave up to 26 weeks**.
- **Case law (S):** *Mohan Lal v. Bharat Electronics*, (1981) 3 SCC 225, counts paid holidays and weekly offs as days worked (via LiveLaw summary). Confidence Low to Medium.
- **Defaults (`gratuity.days_worked` computation for BR-GRT-001 Q4):**

| Day type in the 12 months before the exit date | Counts? | Source | Confidence |
|---|---|---|---|
| Present, late, half day (as 1 day), WFH, on duty or travel | Yes | s.54(B) "actually worked" | High |
| Paid leave (earned, sick, casual, comp-off) | Yes | s.54(B) Expl. (ii) is narrower (previous year's EL), but the s.54(A) uninterrupted-service test already includes "leave"; default favours the employee | Medium |
| Maternity leave (up to 26 weeks) | Yes | Expl. (iv) | High |
| Paid holidays and weekly offs | Yes (default), switchable | *Mohan Lal* (S) | Low-Medium |
| Employment-injury absence | Yes | Expl. (iii) | High |
| LOP, unauthorised absence | No | — | High |
| Threshold | 190 (five-day branch) / 240 (six-day branch) | s.54(B)(a) | High (text) |

- If attendance data does not cover the 12 months (for example, before the HRMS went live), fall back to the BR-GRT-001 rule: strict five years, flagged for manual review.

---

## 8. Records and retention

- **OSH s.33(a) (P):** registers "electronically or otherwise" of particulars including "(ii) number of hours of work constituting normal working hours in a day; (iii) day of rest allowed in every period of seven days; ... (v) leave, leave wages, overtime work, attendance".
- **OSH (Central) Rules r.72(1) (P):** employee register (Form XIII), **attendance register-cum-muster roll (Form XIV)**, register of wages, overtime and deductions (Form XV); kept "electronically or otherwise"; produced on demand; **"preserved in original for a period of five calendar years from the date of last entry"**. Form XIV records days worked and overtime hours. r.72(3): registers kept under the Code on Wages rules count. MoLE FAQ Q268 (P): records may be electronic or at a notified nearby place if accessible during inspection.
- **Wages (Central) Rules r.51 (P, exit research):** wage registers five years.
- **Wage claims** can be brought for three years (CoW, MoLE FAQ Q60, P, exit research), longer with cause.

- **State S&E rules:**
  - Tamil Nadu S&E Rules 1948 r.16(8) (P, labour.tn.gov.in): registers, records and notices for a calendar year "shall be preserved till the end of the next calendar year"; register of employment Form Q, notice of hours Form S.
  - Telangana S&E Rules 1990 r.29(8) (S host, rule text): **3 years after the last entry**; s.68 allows digital and consolidated registers. IT G.O.Ms.No.5 accepts soft-copy registers (P*).
  - Maharashtra S&E Act 2017 s.25 (P): registers may be electronic, kept on the premises, hard copy on demand; no retention period in the Act. Rules 2018 r.26: muster roll-cum-wage register Form "Q"; r.26(4) inspection records 3 years (S). General retention period NV. Maharashtra Wages Rules 2026: attendance register-cum-muster roll Form IX (S).
  - Karnataka: retention under the 1963 S&CE Rules NV; secondary sources conflict (3 years after the last entry vs. to the end of the following year) (S).
- The longest period found is the OSH Central Rules' **5 calendar years** (a reference; the State's OSH rules are drafts).

**Defaults.**

| Setting | Default | Source | Confidence |
|---|---|---|---|
| `records.attendance_retention_years` | **8 years** after the end of the calendar year of the last entry (covers the 5-year statutory minimum, the 3-year wage-claim window after a late exit, and gratuity look-back); raw punches and corrections kept with the day record; location data under BR-DATA-001 kept shorter, see that rule | OSH r.72(1)(vii) (5 years, central); state rules (section above) | Medium |
| `records.attendance_register_export` | Monthly Form XIV-style muster roll export per branch, plus each state's S&E register format | OSH r.72; state rules | Medium |
| `records.overtime_register` | Overtime hours and pay per wage period, Form XV fields | OSH r.72(1)(iii) | High (fields) |
| `records.corrections_audit` | Every punch correction keeps the original, the change, the reason, the approver and the time | PRD ATT-005; OSH r.72(4) "complete and up-to-date" | High |

---

## 9. Every recommended default

| # | Setting | Value | Source | Confidence |
|---|---|---|---|---|
| 1 | `workweek.days` / `workweek.weekly_off` | Mon – Fri / Sat + Sun | Handbook 3.1-3.2; Wages Rules r.6(1) | High |
| 2 | `shift.general` | 09:00 – 18:00, 60-min break, 8 h net | Handbook 3.1; admin design | Medium (design conflict 09:30 – 18:30) |
| 3 | `hours.max_daily_normal` | TN 8; KA 9; MH 10; TG 10 (G.O.282) | State Acts, MH Ord. VIII/2025, TG G.O.282 | Medium-High |
| 4 | `hours.max_daily_with_ot` | TN 10.5; KA 10; MH 12 (spread-over); TG 10 | State Acts | Medium |
| 5 | `hours.max_weekly` | 48 normal (TN 57 with overtime) | OSH s.25; r.64; state Acts | High |
| 6 | `hours.max_spread_over` | 12 h | KA s.10; TN s.15; MH s.14; TG G.O.282 | High |
| 7 | `hours.rest_interval` | TN 60 min after ≤ 4 h; KA 60 min after ≤ 5 h; MH, TG 30 min after ≤ 6 h; company: 60-min break within 4 h of start | State Acts, G.O.282 | Medium-High |
| 8 | `hours.max_consecutive_days` | 6; never more than 10 without a rest day | OSH s.26; Wages Rules r.6(2) | High |
| 9 | `shift.change_notice_days` | 21 | MSO Sch. C para 7 | High (text) / Medium (applies at 300+ workers) |
| 10 | `ot.enabled` / `ot.eligibility` | Off by default; on for "worker" categories (not managerial/administrative, not supervisors > ₹18,000) | OSH s.2(1)(zzl), s.27 | Medium |
| 11 | `ot.threshold` | TN > 8 h/48 h; KA, MH > 9 h/48 h; TG > 48 h/week; whichever gives more | OSH s.27; state Acts | Medium |
| 12 | `ot.rate_multiplier` | 2.0 | OSH s.27; CoW s.14; state Acts | High |
| 13 | `ot.base` | OSH wages (with 50% add-back) ÷ 26 ÷ normal daily hours | OSH s.2(1)(zzj); r.69(3); FAQ Q230 | Medium |
| 14 | `ot.rounding` | 15-30 min → 0.5 h; > 30 min → 1 h; < 15 min → 0 | r.69(2); FAQ Q247 | Medium |
| 15 | `ot.quarterly_cap_hours` | KA 50; MH 144; TG 144; TN none (daily/weekly totals); new State 50 | State Acts, G.O.282 | High (KA, MH) / Medium |
| 16 | `ot.requires_consent` | Yes, recorded and revocable | OSH s.27 proviso | High |
| 17 | `night.women_window` | Company 19:00 – 07:00; TN 20:00 – 06:00; MH 21:30 – 07:00; TG 20:30 – 06:00; KA 19:00 – 06:00 | OSH s.43; state rules | High / Medium |
| 18 | `night.women_consent_required` + safeguards checklist | Written consent; transport, GPS, verified drivers and guards, CCTV, lighting, emergency numbers, ICC; roster blocked until both are in place | OSH s.43, r.83; KA s.25; TN G.O. 207; MH s.13, r.13; TG G.O.s | High |
| 19 | `night.min_women_per_shift` | 3 (Maharashtra) | MH r.13(2) | Medium |
| 20 | `night.day_night_switch_gap_hours` | 12 | MH r.13(2) | Medium |
| 21 | `night.no_first_pickup_last_drop` | On | TG G.O.Ms.No.5 | Medium |
| 22 | `night.maternity_block` | SS Code maternity; MH 24 weeks around childbirth | r.83(b); MH r.13(2) | High / Medium |
| 23 | `shift.cross_midnight_day` | Shift start date | OSH s.28; Wages Rules r.7 | High |
| 24 | `night.allowance` | Off; owner sets amount | Policy | — |
| 25 | `late.grace_minutes` | 15 | Design (Policy) | Policy |
| 26 | `late.half_day_after_count` | Off (record only); if on, 3 lates a month = 0.5 day leave first, LOP only with no leave | Design note; CoW s.20 risk | Policy (legal risk) |
| 27 | `late.very_late_minutes` / `early_leave.half_day_minutes` | 120 / 120 → 0.5 day unless regularised or LEO approved | Handbook 7.2 | Policy |
| 28 | `day.full_day_min_hours` / `day.half_day_min_hours` | 8 h / 4 h 30 min | Handbook 3.1; employee design | Policy |
| 29 | `day.single_punch` | Missed punch, pending until the window closes | Policy | Policy |
| 30 | `regularisation.window_days` / `monthly_limit` / `step_minutes` | 7 days (or payroll cut-off) / 3 / 15 | Policy; PRD ATT-005 | Policy |
| 31 | `wfh.monthly_without_approval` | 2 days | Handbook 3.5 (ATT-007 conflict) | Policy |
| 32 | `attendance.payroll_cutoff` | 25th of the month | Policy | Policy |
| 33 | `lop.basis` | Keep payroll's `calendar` (BR-PAY-003); LOP in tenths of a day | payrun.go; CoW s.20(2) | Medium |
| 34 | `leave.sandwich_paid_leave` | Off | OSH s.32(1)(iv); handbook 7.2 | High |
| 35 | `lop.sandwich` | Off; owner switch for handbook 7.10, enclosed days only, flagged for legal review | Handbook 7.10; Wages Rules r.6(1); CoW s.20(2) | Medium |
| 36 | `absence.unauthorised_alert_days` / `absconding_notice_days` | 2 / 3 consecutive working days | Policy | Policy |
| 37 | `absence.absconding_threshold_days` | More than 10 consecutive days, after two notices and a 7-day reply window | MSO Sch. C para 24(5)(l) | High (text) / Medium (applicability) |
| 38 | `absence.absconding_auto_separation` | Never automatic | MSO para 24; CoW s.17(2) | High |
| 39 | `holidays.min_paid_per_branch` | KA 10; TN 9; MH 8; TG 9; company floor 10 | State holiday laws; handbook 7.5 | High / Medium |
| 40 | `holidays.mandatory_days` | 26 Jan, 1 May, 15 Aug, 2 Oct; + KA 1 Nov; + TG 2 Jun; locked | State holiday laws | High / Medium |
| 41 | `holidays.polling_day` | Paid holiday | KA s.3A | Medium |
| 42 | `holiday_work.compensation` | KA, TN: employee's choice of 2× or wages + substitute (TN within 3 days); MH: 2× and substitute; TG: comp-off within 30 days | State holiday laws | Medium |
| 43 | `holiday_work.notice` | 24 h written notice (TN: also to the Inspector) | TN s.5(2) | Medium |
| 44 | `weekly_off_work.compensation` | Substitute rest day in the same or adjacent week; MH within 2 months and 2× | Wages Rules r.6; MH s.16-18 | Medium |
| 45 | `comp_off.expiry_days` | 30; given before exit, not counted in notice | Policy; OSH r.68(4) | Medium |
| 46 | `gratuity.days_worked_threshold` | **190** for five-day-week branches, 240 for six-day | SS Code s.54(B)(a) | High (text) |
| 47 | `gratuity.days_worked_counts` | Present, WFH, on duty, paid leave, maternity ≤ 26 weeks, injury absence, paid holidays and weekly offs (switchable); not LOP | s.54(B) Expl.; *Mohan Lal* (S) | Medium |
| 48 | `records.attendance_retention_years` | 8 years after the year of the last entry | OSH r.72(1)(vii) (5); state rules (≤ 3) | Medium |
| 49 | `records.corrections_audit` | Original, change, reason, approver, time kept | PRD ATT-005; OSH r.72(4) | High |
| 50 | `records.registers_export` | Monthly muster roll per branch in the State's form (TN Form Q/S, MH Form Q, TG integrated, OSH Form XIV) | State rules; OSH r.72 | Medium |

---

## 10. Open points for the owner or legal adviser

1. **Karnataka Act 38 of 2026 s.3(1)(k).** Is the Bengaluru branch registered under the OSH Code with ten or more workers? If so, the Karnataka S&CE Act (hours, the 50-hour overtime cap, women at night, leave) no longer applies, and the final Karnataka OSH rules are not yet out. Which rules govern Bengaluru meanwhile? (Legal adviser.)
2. **State OSH Code rules.** All four States' OSH rules appear to be drafts. When each is notified, its daily hours, intervals, spread-over and quarterly overtime cap replace or join the S&E values. Someone must watch for them.
3. **Who is a "worker"** for hours and overtime: which designations are "managerial or administrative" or "supervisory above ₹18,000", so that overtime and the MSO apply only to the rest. Do the engineers count?
4. **Does the company pay overtime at all?** If salaried IT staff work beyond the state limits, the law requires twice the wages for "workers". Default off; owner to confirm, and to name the shifts or teams where it is on.
5. **Design conflicts (IMP-074):** shift 09:00 – 18:00 vs 09:30 – 18:30; late after 09:15 vs 09:45; half day under 4 h 30 min worked vs more than 2 h early; "three lates = half day".
6. **Late marks to LOP.** Turning three lates into a half-day deduction risks CoW s.18 and s.20 (deduction larger than the absence). Keep "record only"? Or debit leave first?
7. **Sandwich rule (handbook 7.10)** vs Wages Rules r.6(1) ("paid rest days") and CoW s.20(2). Keep it off by default?
8. **Absconding.** More than 10 days (MSO) plus two notices; handbook 7.10's "deemed abandoned" never automatic. Confirm the notice wording and the address of record.
9. **Holiday lists per branch:** add 1 Nov for Bengaluru and 2 Jun for any Telangana branch; confirm the TN festival count (scan unreadable) and the Telangana 1974 Act text; limit handbook 7.5 swaps to non-statutory holidays.
10. **Working on a holiday:** handbook 3.2 gives only a comp-off in the following week. Maharashtra requires double wages **and** a substitute day; KA and TN let the employee choose double wages. Owner to accept per-state compensation.
11. **Women at night:** the US-support shift (18:30 – 03:30) needs written consent and the full safeguard set in every State, and in Maharashtra at least 3 women per shift. Is transport already provided? Who attests the branch checklist?
12. **Maharashtra overtime trigger:** s.15 still says "beyond nine hours a day" after the 10-hour amendment. Confirm whether overtime starts after 9 or 10 hours, and whether the replacing Bill has become an Act (number NV).
13. **Telangana:** G.O.Rt.No.476 (women at night) text not read; G.O.Ms.No.5 (IT/ITES) expires about 29.05.2028 and TN G.O. 207 about 04.06.2028. Renewals must be tracked.
14. **Gratuity Q4:** use 190 days (five-day week) rather than 240, and decide whether paid holidays and weekly offs count (*Mohan Lal*). Update BR-GRT-001.
15. **Retention:** 8 years (default) vs the 5-year central minimum; align with BR-DATA-001 for location and biometric data.
16. **MSO applicability:** the 21-day shift-change notice and the 10-day absence rule bind only at 300+ workers (or where the State applies the MSO). Adopt them as policy below that?
17. **Regularisation window, monthly limit, payroll cut-off, WFH limit (2 vs 8)** are agent defaults with no statutory source.

---

## Source table (all read 2026-12-15)

| # | Source | URL | Tag |
|---|---|---|---|
| 1 | OSH Code, 2020 (37 of 2020): ss.2(1)(q), (v), (zzj), (zzl), 25-33, 43, 127, 143 | https://egazette.gov.in/WriteReadData/2020/222112.pdf | P |
| 2 | S.O. 5321(E), 21.11.2025: OSH Code in force | https://egazette.gov.in/WriteReadData/2025/267884.pdf | P |
| 3 | S.O. 5320(E), 21.11.2025: IR Code in force | https://egazette.gov.in/WriteReadData/2025/267883.pdf | P |
| 4 | OSH (Central) Rules, 2026, G.S.R. 345(E), 8.5.2026: rr.64, 67-69, 71, 72, 83 | https://www.labour.gov.in/static/uploads/2026/05/ee246f790cad0b8e99c3828f34fa09a6.pdf (found via https://prsindia.org/billtrack/the-occupational-safety-health-and-working-conditions-central-rules-2026) | P |
| 5 | Code on Wages, 2019: ss.13, 14, 18, 20 | https://egazette.gov.in/WriteReadData/2019/210356.pdf | P |
| 6 | Wages (Central) Rules, 2026, G.S.R. 343(E): rr.5-8 | https://egazette.gov.in/WriteReadData/2026/272365.pdf | P |
| 7 | Model Standing Orders, 2026, S.O. 2312(E), Sch. C paras 1A, 4, 7, 9, 10, 11, 12, 24 | https://egazette.gov.in/WriteReadData/2026/272341.pdf | P |
| 8 | MoLE "Compilation of FAQs on Four Labour Codes & Central Rules (as on 25.10.2026)": Q41-45, Q149, Q192, Q196, Q197, Q214, Q222, Q227, Q229-231, Q238, Q245-247, Q255, Q256, Q268 | https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf | P (states it is not a legal document) |
| 9 | Code on Social Security, 2020, s.54 (via the gratuity research) | https://egazette.gov.in/WriteReadData/2020/222111.pdf | P (earlier pass) |
| 10 | Gratuity research, second pass | `.project/implementation/STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md` | see that file |
| 11 | Exit and settlement research | `.project/research/EXIT_SETTLEMENT_RESEARCH_2026-12-15.md` | see that file |
| 12 | *Mohan Lal v. Bharat Electronics*, (1981) 3 SCC 225 (holidays and weekly offs as days worked) | via the gratuity research (LiveLaw summary) | S |
| 13 | Design export 2026-12-12: Attendance, AttendanceAdmin, Handbook, Holidays | `docs/reference/design-2026-12-12-project/` | project |
| 14 | PRD ATT-001 to ATT-007; decision register BR-ATT-001 | `docs/product/PRD.md`; `.project/BUSINESS_RULE_DECISIONS.md` | project |
| 15 | Payroll payable-days basis and LOP tenths | `apps/api/internal/payroll/payrun/payrun.go`; `apps/api/internal/api/api.gen.go` | project |
| 16 | Karnataka S&CE Act 1961 (consolidated to Act 38 of 2026): ss.3(1)(k), 7-10, 12, 25 | https://prsindia.org/files/bills_acts/acts_states/karnataka/1962/1962KA8.pdf | P |
| 17 | Karnataka Industrial Establishments (National and Festival Holidays) Act 1963: ss.2(4), 3, 3A, 5(2) | https://courtbook.in/act/664c7c7fad9dd371756ed829_24_of_1963_%28e%29.pdf | P text / S host |
| 18 | Karnataka 24x7 notifications; Standing Orders IT/ITES exemption LD 328 LET 2023 (10.06.2024 – 09.06.2029); 2025 proposal for 10-hour day | EY, Deccan Herald, India Briefing, TNM, DLA Piper reports | S |
| 19 | Tamil Nadu S&E Act 1947 (with Act 27 of 2018): ss.14-16, 18, 31, 50-A | https://prsindia.org/files/bills_acts/acts_states/tamil-nadu/1947/1947TN36.pdf | P (poor scan) |
| 20 | Tamil Nadu G.O.(D) No. 207, LWSD (K2), 08.05.2025, Gazette Ex. No. 214 | https://www.stationeryprinting.tn.gov.in/extraordinary/2025/214_Ex_II_2_2025.pdf | P |
| 21 | Tamil Nadu Industrial Establishments (National, Festival and Special Holidays) Act 1958: ss.2(e), 3, 5 | https://prsindia.org/files/bills_acts/acts_states/tamil-nadu/1958/1958TN33.pdf | P (count unreadable) |
| 22 | Tamil Nadu S&E Rules 1948 r.16 | https://labour.tn.gov.in/pdf/archives/THE-TAMIL-NADU-SHOPS-AND-ESTABLISHMENTS-RULES-1948.pdf | P |
| 23 | Maharashtra S&E (RE&CS) Act 2017: ss.12-16, 18, 25, 34 | https://cdnbbsr.s3waas.gov.in/s36a4cbdaedcbda0fa8ddc7ea32073c475/uploads/2025/02/202502111130271647.pdf | P |
| 24 | Maharashtra Ordinance No. VIII of 2025 (gazette 01.10.2025) and L.A. Bill No. LXXXIX of 2025 | https://prsindia.org/files/bills_acts/bills_states/maharashtra/2025/Ord8of2025MH.pdf ; https://prsindia.org/files/bills_acts/bills_states/maharashtra/2025/Bill89of2025MH.pdf | P (Act number NV) |
| 25 | Maharashtra S&E Rules 2018 r.13(2), via MCGM undertaking form | https://portal.mcgm.gov.in/irj/go/km/docs/documents/Services/Shops%20%26%20Establishments/HAMIPATRA%20IN%20ENGLISH.pdf | P (scan) |
| 26 | Maharashtra draft OSH rules 30.04.2026; labour code rules status | teamleaseregtech; https://elplaw.in/wp-content/uploads/2026/12/Maharashtra-Notifies-Labour-Code-Rules-2026-Key-Compliance-Updates-for-Employers.pdf | S |
| 27 | Telangana S&E Act 1988 and Rules 1990 (ss.16-19, 23, 31, 32, 37, 68; r.29(8)) | https://www.lawrbit.com/wp-content/uploads/2020/08/telangana-shops-establishments-acts-and-rules.pdf | S host (official indiacode copy failed) |
| 28 | Telangana G.O.Rt.No.282, LET&F, 05.07.2025 (10-hour day) | https://bombaychamber.com/wp-content/uploads/2025/07/notification-regarding-allowing-employees-to-work-daily-10-hours-per-day-in-telanagana-1.pdf | P* (official text on a chamber site) |
| 29 | Telangana G.O.Ms.No.5, LET&F, 07.06.2024 (IT/ITES exemption) | https://www.ftcci.in/source/ftapcci/FR%202024/FR%202024%2007%2003.pdf | P* |
| 30 | Telangana G.O.Rt.No.476, 13.10.2022 (women at night); Hyderabad 2026 holiday list Proc. B/692/2025 | greytHR and others; simpliance.in scan | S / P* |

**Not fetched or not checked:**

- labour.gov.in's older commencement PDF (`e-noti-osh-1.pdf`) returned 404; the gazette copy was read instead.
- egazette IDs 272360-272371 probed for the OSH Central Rules were other notifications; the MoLE copy was used.
- Case law on late-mark deductions, the sandwich rule and abandonment was not researched (NV).
- indiacode.nic.in returned HTML instead of PDFs (Maharashtra 2017 Act, Telangana 1974 holidays Act); the Telangana S&E Act was read only from a non-government host.
- PRS copies of the Karnataka 1963 holidays Act (1963KA24.pdf, 1963KA35.pdf) returned 404; a JSA law-firm PDF returned 403.
- Not read in official text: the Karnataka 24x7 notifications and the Standing Orders IT/ITES exemption; the Karnataka 1963 S&CE Rules; the Maharashtra 2018 Rules (except r.13 via MCGM); Telangana G.O.Rt.No.476; the number of festival holidays in the TN 1958 Act (scan unreadable); every State's draft OSH rules.
- mahakamgar.maharashtra.gov.in and labour.telangana.gov.in were not reached.
