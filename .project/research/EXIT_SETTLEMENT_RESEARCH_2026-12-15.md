# Exits and full-and-final settlement: statutory research and provisional defaults (2026-12-15)

For HR-011 (full and final settlement), HR-010 (exits and clearance), BR-EXT-001 (notice, shortfall recovery, leave during notice, final settlement), BR-GRT-001 (gratuity) and HR-012 (leave encashment).

This is read-only research by an agent. It is not legal or tax advice, and nothing in it claims compliance. Under the owner decision of 2026-12-12, every value below is a **provisional, configurable, versioned default with its source** until the owner or a CA approves it.

**Tags.** **P** means an official text was read in this pass: a Gazette of India PDF from egazette.gov.in, a ministry PDF, or a state Act scan. **S** means a secondary source: a law firm, news, an aggregator, or a statute copy on a non-official host such as Indian Kanoon. **NV** means not verified, or a negative search. **Statute**, **Policy** and **Practice** mark where a rule comes from.

**Method.** Official PDFs were downloaded with PowerShell `Invoke-WebRequest` and their text extracted with pypdf. All dates accessed are 2026-12-15. Several sites could not be fetched:

- indiacode.nic.in failed on TLS, so state Acts came from the copies named in the source table.
- incometaxindia.gov.in returned 403.
- epfindia.gov.in and epfo.gov.in returned 500 or redirected.

Gratuity is not researched again here. It is summarised from `.project/implementation/STATUTORY_RESEARCH_2026-12-14_GRATUITY.md` and `..._GRATUITY_2.md`, and from the BR-GRT-001 decision of 2026-12-15.

---

## 0. What the product and design already say

- **PRD HR-011 (Blocked).** The settlement covers salary for days worked, notice pay or recovery, advance recovery, gratuity, TDS and net payable. **HR-010** covers separation type, last working day, clearance by IT, Admin, Finance and the manager, the exit interview and rehire eligibility. **AUTH-013**: sign-in ends on the last working day.
- **Design, `docs/reference/design-2026-12-12-project/Exits.dc.html`:**
  - Separation types: Resignation, Termination, Retirement, End of contract, Absconding, Medical.
  - Clearance by four teams: IT (devices and access), Finance (advances, loans and expense claims), Manager (handover) and HR (No Dues certificate and exit interview).
  - F&F statuses: Not started, Calculating, Awaiting approval (payroll approves), Paid ("Paid with the next bank file").
  - Once paid, a "Relieving and experience letters" download.
  - The sample computation (L2349-2350) is not a rule:
    - salary = gross ÷ 30 × days;
    - notice shortfall = −gross ÷ 30 × shortfall days;
    - salary advance recovery;
    - gratuity = 15/26 × basic × years (fixed term pro rata);
    - "Income tax on settlement (estimate)" = a flat 8%;
    - leave encashment shown as 0, with the alert "As per handbook 7.11, unused leave isn't encashed when relieving."
- **Handbook (design copy):**
  - **6.1:** notice is as stated in the appointment letter. The company may waive the notice period, or "deduct Cost to Company (CTC) pay for less than the stipulated notice period". Dues are settled after clearance.
  - **6.2:** dismissal can be without notice.
  - **6.3:** a No Dues certificate signed by the manager.
  - **7.9:** no leave during notice, and leave taken extends the notice.
  - **7.11:** carry-forward is capped at 40 days, and leave encashment "while relieving ... can't be done at the moment".
- **Conflicts found:**
  - The handbook's 7.11 ("no encashment at relieving") conflicts with the state Shops and Establishments Acts, and with the OSH Code as MoLE reads it (sections 3 and 7 below).
  - The handbook's "CTC pay" basis differs from the design's gross ÷ 30.
  - The design's gratuity on basic differs from the BR-GRT-001 default of Code wages with the 50% add-back.

---

## 1. Time limit for paying final dues

### 1.1 Code on Wages, 2019: in force, and the Payment of Wages Act is repealed (Statute, P)

- **Commencement.** S.O. 5322(E) of 21 Nov 2025 (Gazette CG-DL-E-21112025-267885) brings into force from 21.11.2025:
  - "sections 1 to 41" (these include ss.2(y), 17 and 18);
  - ss.42(4)-(9) and 43-66;
  - s.67 in part;
  - s.68;
  - "section 69, except the provisions ... at serial number 3 of S.O. 4604 (E), dated the 18th December, 2020".
- **Repeal.** s.69(1) repeals the Payment of Wages Act, 1936, the Minimum Wages Act, the Payment of Bonus Act and the Equal Remuneration Act. **The PWA s.5 time limits (7th or 10th day; second working day after termination by the employer) are no longer the governing law** for wages under the Code. They are historical only.
- **The other codes.** The Social Security Code is in force from 21.11.2025 (S.O. 5319(E), per the gratuity research). The MoLE FAQ compilation of 25.10.2026 treats all four codes as in force. The IR Code and OSH Code commencement S.O.s were not read in this pass (NV).
- **Central rules.** The Wages (Central) Rules, 2026 are G.S.R. 343(E) of 8 May 2026 (P), Gazette CG-DL-E (egazette 272365). They were first titled "Code on Wages (Central) Rules"; corrigendum G.S.R. 629(E) of 15 Jul 2026 changed the short title (S). They apply where the Centre is the appropriate Government. A company with branches in more than one State falls under the Centre for the SS Code (s.2(3), gratuity research). Whether the same applies under the Code on Wages s.2(d) was **not checked (NV)**.
- **State wage rules** for Tamil Nadu, Karnataka, Telangana and Maharashtra were not checked (NV).

### 1.2 Code on Wages s.17(2): two working days (Statute, P)

> 17. (2) Where an employee has been— (i) removed or dismissed from service; or (ii) retrenched or has resigned from service, or became unemployed due to closure of the establishment, the wages payable to him shall be paid within two working days of his removal, dismissal, retrenchment or, as the case may be, his resignation.

- **s.17(3)** lets the appropriate Government provide another time limit. **s.17(4)** keeps any time limit in another law.
- **Scope: "wages" only (P, MoLE FAQ 25.10.2026).**
  - Q51: "Provision under Section 17 ... only provides for payment of 'wages' within two days and specifies payment of no other component."
  - Q57 was asked whether F&F may be split into statutory wages within two days and variable or bonus later. The answer only restates s.17, so the question is open.
  - Q68 lists "On removal/dismissal/retrenchment/resignation: within 2 working days of that event".
  - Q52 says the time limits also apply to senior management. Q66 says the Code has no wage ceiling.
  - The FAQs say they are not legal documents.
- **"Wages" for this purpose (s.2(y), P)** are basic pay, DA and retaining allowance, plus the 50% add-back. The exclusions include HRA, conveyance, statutory bonus, overtime, commission, gratuity, and retrenchment or retirement benefits. The second proviso to s.2(y) says that "for the purpose of payment of wages, the emoluments specified in clauses (d), (f), (g) and (h) shall be taken for computation of wage". Those clauses are conveyance, HRA, award remuneration and overtime. So for the time limit, HRA and conveyance also count as wages. This is a reading of the text and needs CA or legal confirmation.
- **Which date starts the clock?** The text says "his resignation". MoLE has not said whether that is the date the resignation is tendered, accepted or takes effect. In practice it is read as the relieving date (last working day), because wages for days after the resignation letter are not yet earned. The LiveLaw commentary discusses the literal reading (S). **Open for the owner or legal adviser.**
- **Gratuity is outside the two days.** It is due within 30 days of becoming payable: SS Code s.56(3) (P), and MoLE FAQ Q108 (P): "The employer shall arrange to pay the amount of gratuity within 30 days".
- **Bonus.** Statutory bonus is due within eight months of the close of the accounting year (Code on Wages s.39(1), P). It need not be paid at F&F. The eligibility wage ceiling stays at ₹21,000 a month under a notification of 25.08.2026 (FAQ Q56, P; notification not read).

### 1.3 Model Standing Orders, 2026 (Statute where adopted or applicable, P)

S.O. 2312(E) of 8 May 2026 (Gazette CG-DL-E-08052026-272341). Text read from a copy of the gazette hosted on staffnews.in; the official egazette URL was not fetched. **Schedule C (service sector)** says:

- **para 13(3):** wages to be paid "within two working days of his removal, dismissal, retrenchment or resignation";
- **para 13(5):** no deductions except those the Code on Wages authorises;
- **para 14(1)(ii):** "every worker shall be entitled to a service certificate, specifying the nature of work, designation and the period of employment ... at the time of discharge, termination, retirement or resignation from service to be issued by the employer within ten days";
- **para 23(1):** to terminate a **permanent** worker, one month's notice or wages in lieu. **para 23(2):** probationers and temporary, fixed-term and casual workers get no notice or pay in lieu. **para 23(3):** "the wages earned by him and other dues, shall be paid before the expiry of the second working day from the date of termination";
- **para 3(5) definitions:** probation is six months, which may be extended by up to three months on assessment.
- **No notice period on the worker for resigning** was found in Schedule C (searched text).

**When it applies.** Standing orders apply to industrial establishments with 300 or more workers (IR Code s.28 text, P: "three hundred or more"). "Worker" excludes people employed mainly in a managerial or administrative capacity, and supervisors drawing more than ₹18,000 a month (IR Code s.2(zr), P). Most software engineers do technical work and so are likely "workers". This is an inference: confirm with legal.

### 1.4 State Shops and Establishments Acts: time limits

- **Karnataka (s.15(13), P):** pay for leave not taken is due "where the employment ... is terminated by the employer, before the expiry of the second working day after such termination, and where an employee quits his employment, on or before the next pay day". Source: PRS consolidated copy of Karnataka Act 8 of 1962.
- **Telangana (s.47(4), S):** where service compensation is payable, wages continue "until the date on which the service compensation so payable is actually paid". This is a strong reason to pay on time.
- **Tamil Nadu and Maharashtra:** no separate F&F time limit was found in the text read (NV). Wage timing used to come from the PWA, now from the Code on Wages.

---

## 2. Notice period

### 2.1 Statutory minimums (Statute)

| Law | Who | Employer must give | Employee must give | Tag |
|---|---|---|---|---|
| TN Shops and Establishments Act 1947, s.41(1) | ≥ 6 months' continuous service | Termination only "for a reasonable cause" and with "at least one month's notice or wages in lieu"; none where misconduct is proved at an inquiry. s.41(2): appeal | none in the Act | P (scan of the Act on PRS; later amendments, such as TN Bill 10 of 2017, not checked) |
| Karnataka S&CE Act 1961, s.39(1) | ≥ 6 months' continuous service | Reasonable cause and "one month's previous notice or pay in lieu"; none if misconduct is proved at an enquiry. s.39(3): compensation up to one month's pay per year of service. s.39(7): a longer contractual notice prevails | none in the Act | P (PRS consolidated copy) |
| Telangana S&E Act 1988, s.47(1) | ≥ 6 months' continuous service | Reasonable cause, one month's written notice or wages in lieu; the order in writing, with a copy to the Inspector within three days | **s.47(2): at least 15 days' notice to resign**, failing which 15 days of service compensation is forfeited | S (Indian Kanoon copy) |
| Maharashtra S&E (RE&CS) Act 2017 | — | No termination-notice section found | none found | S/NV |
| IR Code s.70 (retrenchment) | "worker", ≥ 1 year | One month's written notice with reasons, or wages in lieu; **retrenchment compensation of 15 days' average pay per completed year (part over six months counts)**; notice to the Government | — | P |
| IR Code s.83 | retrenched worker | Pay 15 days' last-drawn wages into the worker re-skilling fund, credited to the worker within 45 days | — | P |
| Model Standing Orders, Sch. C para 23 | permanent worker (where applicable) | One month or wages in lieu; probationers none | none | P |

- **IT exemptions.** TN, Karnataka and Telangana have issued exemption notifications for IT and ITES establishments from some S&E provisions. Their scope (for example, whether ss.41, 39 or 47 are exempted) was **not checked (NV)**.
- **No statute fixes how much notice an employee must give** on resigning, except Telangana's 15 days. Longer periods (30, 60 or 90 days) are **contractual**, set by the appointment letter and handbook 6.1.

### 2.2 Shortfall recovery and buyout (Policy and practice; legal uncertainty)

- **Code on Wages s.18(1) (P):** "there shall be no deductions from the wages of the employee, except those as are authorised under this Code". s.18(2)(a)-(o) lists the allowed purposes:
  - fines;
  - absence;
  - damage or loss of goods expressly entrusted, or money to be accounted for, from neglect or default;
  - housing and amenities;
  - recovery of advances (including travel advances), interest on them, and overpaid wages;
  - recovery of loans for house-building and approved purposes;
  - income tax and statutory levies, and court orders;
  - social security contributions;
  - co-operative societies;
  - trade union dues;
  - the PM's relief fund with written authorisation;
  - railway-specific items.
- **Notice-pay recovery is not on that list.** Taking shortfall recovery out of the "wages" for days worked is therefore legally exposed. Practice treats it as a contractual claim: set off against other final dues with the employee's written consent, or paid by the employee (a buyout). **This needs a legal opinion.** Model Standing Orders para 13(5) repeats the s.18 restriction.
- **Explanation (a) to s.18(1)** deems "any payment made by an employee to the employer" to be a deduction. A buyout the employee pays separately may therefore also be caught. This is a reading of the text: legal question.
- **GST (note only, P).** CBIC Circular 178/10/2022-GST of 3 Aug 2022, para 7.5: forfeiture of salary or a bond amount when an employee leaves before the minimum agreed period is recovered "not as a consideration for tolerating the act ... but as penalties", so "such amounts ... are not taxable". Notice-pay recovery is generally read as covered (S: BDO, JSA).
- **Income tax (CA question).** The salary deductions under the Income-tax Act 2025 (successor to s.16 of the 1961 Act) are the standard deduction and professional tax. They do not include notice pay recovered from the employee. Whether recovered notice pay reduces salary "due" or "received" for TDS under s.392 is unsettled, and ITAT decisions differ (S, not researched in depth). **Default: do not reduce taxable salary by the recovery**, which may over-deduct rather than under-deduct, and flag it for the CA.

---

## 3. Leave encashment at exit

### 3.1 Labour law (Statute)

- **OSH Code, 2020 (MoLE FAQ compilation 25.10.2026, P; the s.32 text was not read):**
  - Q216: "At the time of separation from service, the worker is entitled to encash the leave to his/her credit." Leave over 30 days that was applied for and refused can be encashed at year end.
  - Q211: the leave provisions apply to "workers", and to supervisors only up to ₹18,000 a month.
  - Q220: leave accumulated before 21.11.2025 is "governed as per the provisions of the codes with effect from 21.11.2025".
  - Q229 asks whether OSH leave applies beyond factories, given that state S&E Acts survive. The answer cites s.120 (more favourable benefits continue) and does not settle it. **Open.**
- **Karnataka s.15 (P):**
  - s.15(1) earns one day per 20 days worked.
  - s.15(7) carries forward up to 30 days.
  - **s.15(13)** pays for leave not taken when the **employer terminates**, or when the employee, "having applied for and having not been granted such leave", quits.
  - s.15(14): unavailed leave is not counted in the notice period for discharge.
  - **Rate, s.16(1):** "daily average of his total full-time earnings for the days on which he worked during the month immediately preceding his leave, exclusive of any overtime wages and bonus but inclusive of dearness allowance".
- **Tamil Nadu s.25(3) (P):** pay for holidays not allowed on **discharge** by the employer, or where, "having applied for and been refused the holidays, he quits". **Rate, s.26:** the "daily average of his wages for the days on which he actually worked during the preceding three months exclusive of ... overtime".
- **Maharashtra 2017 s.18 (S, lawgist copy):**
  - s.18(5) caps accumulation at 45 days (the MCGM statutory notice form cites s.18(5), P).
  - s.18(6) encashes leave above 45 days if leave applied for 15 days ahead is refused.
  - **Proviso to s.18(6):** if a worker "is discharged by his employer before he has been allowed the leave, or if, having applied for and having been refused the leave, he quits his employment on account of retirement, resignation, death or permanent disability, the employer shall pay him full wages for the period of leave due".
  - **Rate, s.18(10):** the daily average wage for days actually worked in the preceding three months, excluding overtime.
- **Telangana:** the leave-on-exit text was not read (NV).
- **Reading.** Under the S&E Acts, encashment is **mandatory on discharge or termination by the employer**, and on resignation **only for leave applied for and refused**. The OSH Code, as MoLE reads it, goes further for "workers": all leave to their credit at separation. The handbook's "no encashment" (7.11) is therefore at risk for terminations, and for workers under the OSH Code.
- **Leave encashment is not "wages"** for PF, gratuity or the 50% test: MoLE FAQ 25.10.2026 Q7, Q8 and Q23, and FAQ 30.12.2025 Q5 (P).

### 3.2 Income tax (Statute, S)

- **1961 Act, s.10(10AA)(ii):** CBDT Notification 31/2023 (May 2023, in force from 1.4.2023) sets the non-government limit at **₹25,00,000**, aggregate across employers (S: Taxmann, TaxGuru, Business Standard; the incometaxindia page returned 403).
- **Income-tax Act 2025 (in force 1.4.2026; project research P):** reported at **s.19(1) Table, Sl. No. 14** for non-government employees (S, calcguru). On retirement **or resignation**, the exempt amount is the least of:
  - the amount received;
  - ₹25 lakh, lifetime across employers;
  - ten months' average salary (salary = basic + DA if it forms part of retirement benefits + turnover commission; average of the ten months before exit);
  - the cash equivalent of unavailed leave, at most 30 days for each completed year of service.
- Reported as **available under both regimes**, since s.202(2) withdraws only Sl. No. 1 (S). Encashment during service is fully taxable. **CA to confirm the section numbers and the new-regime availability.**

---

## 4. Gratuity at exit (summary of earlier research; BR-GRT-001)

- **Law.** SS Code ss.53-57, from 21.11.2025; the Payment of Gratuity Act 1972 is repealed. The old PGA s.4 provisions referred to in the brief map to SS Code s.53:

  | Payment of Gratuity Act 1972 | SS Code 2020 |
  |---|---|
  | s.4(1) | s.53(1) |
  | s.4(2) | s.53(2) |
  | s.4(3) | s.53(3) |
  | s.4(6) | s.53(6) |
  | s.7 | s.56 |

- **Eligibility:**
  - five years' continuous service on resignation, retirement, superannuation or termination;
  - not needed on death, disablement or the end of a fixed term;
  - fixed-term staff after one year: IR Code s.2(o)(c), Central Rules r.33;
  - default (BR-GRT-001 Q4): four years plus 240 days worked in the fifth year counts as five (High Court view, S).
- **Amount:** last-drawn monthly **Code wages** (s.2(88), with the 50% add-back) × 15 ÷ 26 × completed years. A part year over six months counts as a year.
- **Ceiling:** ₹20,00,000 (S.O. 1420(E), carried over by s.164(2)(a); MoLE FAQ Q12 and Q129).
- **Forfeiture, s.53(6):**
  - (a) to the extent of the damage or loss, on termination for an act, wilful omission or negligence causing loss;
  - (b) wholly or partly, for riotous or disorderly conduct, violence, or an offence involving moral turpitude in the course of employment.
  - In the product: a manual, audited override only.
- **Payment and interest:**
  - s.56(2): the employer determines the amount and gives notice.
  - **s.56(3): pay within 30 days** of the date it becomes payable (FAQ Q108).
  - Central Rules r.33: application in Form IV; the employer's Form V notice within 15 days.
  - **s.56(4):** simple interest from the due date, at no more than the notified long-term deposit rate (the 1987 10% figure is S/NV).
- **Tax.** Exempt up to ₹20 lakh under the 2025 Act's s.19 table, the successor of s.10(10)(ii) (S; not re-researched).
- **Protection.** No equivalent of PGA s.13 ("not liable to attachment") was found in the SS Code (searched "attachment"; NV). Setting recoveries off against gratuity, other than s.53(6) forfeiture, needs legal advice. **Default: no set-off against gratuity.**
- **Telangana service compensation (new finding; S, Indian Kanoon copy of the TG Act s.47):**
  - s.47(3): an employee with at least one year's continuous service who **resigns**, retires after 60, is certified infirm, dies or is disabled gets "service compensation amounting to fifteen days average wages for each year of continuous employment".
  - Average wages are the daily average over the 30 days before the exit; a fraction of half a year or more counts as a year.
  - s.47(2): 15 days are forfeited if the employee resigns without 15 days' notice.
  - s.47(5): it does not apply "where the employee is entitled to gratuity under the Payment of Gratuity Act, 1972 and gratuity has been paid".
  - Explanation (f): forfeited to the extent of damage or loss on termination for misconduct causing it.
  - **Effect:** Telangana employees who resign with one to under five years' service (no gratuity) may be owed this. Whether s.47(5) now reads as the SS Code (General Clauses Act s.8), and whether an IT exemption covers s.47, are **open**.

---

## 5. PF, ESI and TDS at exit

- **EPF (Practice and S; EPFO official pages could not be fetched):**
  - The employer pays contributions on wages for the last month in the ECR and **marks the date of exit** on the EPFO Unified (employer) portal.
  - A member can also mark exit themselves, only **two months after the last contribution**, with the exit date in the month of the last contribution (S: Zee Business, Business Today).
  - Withdrawal and transfer are the **member's** claims, mostly online through the **Composite Claim Form** (Aadhaar), which replaced Forms 19, 10C and 31 (S):
    - Form 19: final PF settlement;
    - Form 10C: EPS withdrawal benefit or scheme certificate;
    - Form 13: transfer to the new employer, or automatic transfer.
  - **Waiting periods are in flux:**
    - CBT 238th meeting (13.10.2025): premature final settlement went from 2 to 12 months, and EPS withdrawal from 2 to 36 months; 75% of EPF may be withdrawn at once (S; the epfo.gov.in press PDF returned 500).
    - CBT of 19.11.2026: reported to restore two months for final EPF settlement, effective date unclear, EPS stays at 36 months (S: Business Today 20.11.2026, Deccan Herald).
    - The HRMS should not encode these; it should link to EPFO.
  - Leave encashment and gratuity are not PF wages (FAQ Q8, Q23, P). Notice pay in lieu paid by the employer is unresolved (FAQ Q19 was answered only generically).
- **ESI (S/NV):** contributions on wages paid for the period. The employer records the exit or IP leaving date on the ESIC employer portal. Leave encashment and gratuity are outside SS Code wages (P, as above).
- **TDS (Statute):**
  - From 1.4.2026, salary TDS is under **Income-tax Act 2025 s.392** (successor of s.192; P in project research): the average rate on estimated salary for the tax year.
  - At exit, the estimate is the salary actually paid up to the exit, plus F&F taxable items, less the s.19 exemptions (leave encashment, gratuity), under the regime chosen.
  - The TDS certificate **Form 16 becomes Form 130** (s.395(4), Rule 215 of the Income-tax Rules 2026; S). It is issued annually, reportedly by **15 June** after the tax year: for tax year 2026-27, by 15.6.2027 (S, Business Today).
  - Practice: give a provisional tax computation statement with the F&F, and Form 130 later through TRACES.
  - **"Notice pay recovery under s.16?"** No. s.16 of the 1961 Act (now the 2025 Act's salary deductions) lists only the standard deduction, entertainment allowance (government) and professional tax. Notice-pay recovery is not a deduction there (Statute; S for the 2025 mapping). See 2.2.
  - **The 50% cap and TDS.** MoLE FAQ Q34-36 was asked whether TDS falls outside the s.18(3) 50% cap. It answers only by quoting s.18(3), "subject to the provisions of any other law", and rule 13. Unresolved, but "subject to ... any other law" supports TDS taking priority (inference).

---

## 6. Documents at exit

| Document | Statutory basis | Tag |
|---|---|---|
| **Service certificate** (nature of work, designation, period of employment) **within 10 days** of discharge, termination, retirement or resignation | Model Standing Orders 2026, Sch. A, B and C para 14(1)(ii), where standing orders apply | P |
| Experience certificate for **contract labour**, from the contractor on demand | OSH Code s.56 and OSH (Central) Rules r.100, Form XXIII; MoLE FAQ Q208 | P (FAQ) / S (rule) |
| "Relieving letter" or "experience letter" for other employees | **No general statute found** (NV); practice, contract and handbook. The design issues both after F&F is paid | Practice |
| No Dues certificate | Handbook 6.3 (Policy) | Policy |
| Termination order in writing, with a copy to the Inspector within three days (Telangana) | TG S&E s.47(1) proviso | S |
| Form 130 (formerly Form 16) | Income-tax Act 2025 s.395(4) | S |
| Final wage slip "on or before the payment of wages" | Code on Wages s.50(3), Wages (Central) Rules r.52, Form V (MoLE FAQ Q58) | P (FAQ) |
| Gratuity notice (Form V) and receipt | SS Code s.56(2), Central Rules r.33 | P (earlier research) |
| Retrenchment notice to the Government | IR Code s.70(c) | P |
| PF claim guidance (Composite Claim Form, or Forms 19, 10C and 13) | EPF Scheme and EPS; the employer only marks exit and attests KYC | S |

- **Records:** keep wage registers and records for **five years** from the last entry (Wages (Central) Rules r.51; FAQ Q60, P). Wage claims can be made for **three years**, longer with cause (FAQ Q60).

---

## 7. Recoveries allowed from final dues (Statute, P)

- **Code on Wages s.18(2):** the authorised purposes are listed in 2.2. Relevant at exit:
  - (b) absence;
  - (c) damage or loss of goods "expressly entrusted to the employee for custody", or money to be accounted for, "directly attributable to his neglect or default". Unreturned laptops fall here only if the custody was recorded (assets custody, IMP-069). **Procedure, Wages (Central) Rules r.18:** a show-cause notice with seven days to explain; if no reply, deduct and tell the employee within 15 days;
  - (f)(i) advances of any kind, including travel advances, and interest on them, **and adjustment of overpaid wages**. Rule 19: advance instalments within the 50% cap;
  - (g) loans for house-building or other purposes **approved by the appropriate Government**. Whether a company personal loan is an approved purpose is unclear; it is commonly treated as an "advance" under (f)(i). Rule 20 refers to "extant instructions". **Legal question**;
  - (h) income tax and statutory levies;
  - (i) PF and ESI.
  - Fines (s.18(2)(a), s.19) need an approved list of acts and a procedure (rr.14-16).
- **The 50% cap.**
  - s.18(3): total deductions "in any wage period ... shall not exceed fifty per cent. of such wages". s.18(4): the excess "may be recovered in such manner, as may be prescribed".
  - **Rule 13 (Wages (Central) Rules 2026):** "the excess shall be carried forward and recovered from the wages of succeeding wage period, in instalments so that the recovery in any month shall not exceed the fifty per cent."
  - **At exit there is no later wage period.** The cap therefore limits what can be taken from the final wages. Any balance (a loan, an advance, an asset) becomes a debt to recover by other lawful means: the employee's voluntary payment, or a civil claim. Whether it may be set off against non-wage dues (leave encashment, Telangana service compensation, notice pay in lieu) is **not settled**. Those items are not "wages" under s.2(y), so s.18 arguably does not govern them, but that is an inference.
  - **Which wages are the base for the 50%?** FAQ Q37 was asked whether it is s.2(y) wages or gross. The answer: there is no definition of "gross pay"; s.18 is "self-explanatory". **Open.**
- **Gratuity:** only s.53(6) forfeiture. No set-off by default (section 4).
- **PWA s.7 and s.7(3):** repealed. The Code's s.18 is the successor.

---

## 8. Provisional defaults proposed for HR-011

Every item is a company setting: versioned, effective-dated, with its source recorded, labelled "provisional, not owner-approved", and audited when changed.

### 8.1 Exit lifecycle (Policy, from the PRD, the design and the handbook)

1. **Resignation submitted** by the employee: a reason and the requested last working day (LWD). The policy LWD is the submission date plus the notice period.
2. **Manager accepts**, or asks for a discussion. The manager may propose an earlier LWD (the shortfall policy applies) or a waiver. Not by oneself.
3. **HR confirms:** the separation type, the final LWD, notice served or short, any waiver or buyout, and rehire eligibility. Employer terminations, retrenchment and end of contract start at this step, with a written order.
4. **Clearance**, in parallel, by four teams (design): IT (assets returned, access revoked), Finance (advances, loans, open claims), the manager (handover) and HR (exit interview, No Dues).
5. **Last working day.** Sign-in is disabled at the end of the LWD (AUTH-013).
6. **F&F computed** by payroll: an off-cycle "settlement" run for one person. Status: Calculating.
7. **F&F approved** by a payroll approver who is not the preparer and not the subject (maker-checker, as for payroll runs). Status: Awaiting approval, then Approved.
8. **Paid.** Wages and leave encashment are in the bank file **by LWD + 2 working days**. Gratuity is in the same batch if ready, and in any case by LWD + 30 days.
9. **Documents issued:**
   - service certificate within 10 days of the LWD, whether or not F&F is paid (the MSO duty does not wait for clearance);
   - relieving and experience letter;
   - settlement statement with a provisional tax computation;
   - gratuity notice;
   - EPF date of exit marked;
   - Form 130 at year end.

**Why the design order is changed.** The design issues letters only after "Paid", and the handbook pays dues only after clearance. Both conflict with the two-working-day and ten-day limits. **The default never holds wages for clearance.** Pending recoveries are shown as amounts receivable, not as a reason to delay. Record this as an IMP-074-style conflict.

### 8.2 Notice periods (Policy unless marked)

| Setting | Default | Tag |
|---|---|---|
| Employee notice, probation | 30 calendar days | **Policy** (agent default; not a statute) |
| Employee notice, confirmed | 60 calendar days | **Policy** (agent default; the appointment letter prevails, handbook 6.1) |
| Employee notice by grade | Optional override per grade | Policy |
| Telangana floor on an employee's resignation notice | At least 15 days, or service compensation is forfeited by 15 days | Statute (S) |
| Employer termination without misconduct, ≥ 6 months' service (TN, KA, TG) | max(contract, 1 month) notice or pay in lieu, reason recorded | Statute (P for TN and KA, S for TG) |
| Employer termination, permanent worker, where standing orders apply | 1 month or pay in lieu; probationer none | Statute (P) |
| Retrenchment of a worker with ≥ 1 year | 1 month's notice or pay + 15 days' average pay per completed year (part > 6 months counts) + 15 days to the re-skilling fund; flagged for legal review | Statute (P) |
| Leave during notice | Not allowed; approved leave extends the LWD (handbook 7.9) | Policy |
| Probation length (for the notice tier) | 6 months, extendable by 3 (MSO para 3(5)) | Statute where MSO applies, otherwise Policy |

### 8.3 Notice shortfall: recovery, buyout, waiver (Policy; legal risk under s.18)

- **Shortfall days** = policy LWD minus actual LWD, in calendar days, less waived days.
- **Recovery amount** = **monthly fixed gross** ÷ **30** × shortfall days. Gross here is the fixed monthly earnings, excluding reimbursements, variable pay and one-time items.
  - Source: the design's sample (gross ÷ 30).
  - Configurable basis: Code wages (s.2(y)), basic + DA, fixed gross, or CTC (handbook 6.1 says "CTC pay").
  - Configurable divisor: 30, the calendar days of the month, or 26.
- **Waiver.** Full or partial, by an HR holder (not for themselves), with a reason, audited. Also used when the company asks the employee to leave early.
- **Buyout.** The employee may pay the amount, which is recorded as a receipt.
- **How it is applied.** It is not deducted from earned wages. It is set off first against non-wage final dues (leave encashment, Telangana service compensation), and only with an **employee consent flag** captured at acceptance. Any remainder is shown as "receivable from employee" and **net pay is never driven below zero**. Leave balance is never adjusted against notice by default (a configurable option).
- **Tax:** taxable salary is not reduced by the recovery (CA to confirm). **GST:** none (Circular 178/10/2022 para 7.5).
- **Notice pay in lieu paid by the employer** (employer-initiated early release or termination): the same per-day basis. It is a taxable salary line.

### 8.4 Leave encashment (Statute floor plus policy; conflicts with handbook 7.11)

- **Which leave:** earned or privilege leave only, not casual or sick. One exception: Karnataka s.15(5) and Tamil Nadu s.25(4) pay sick leave on discharge while sick.
- **When:**
  - always on employer termination or discharge (KA s.15(13), TN s.25(3), MH s.18(6) proviso);
  - on resignation, the balance "applied for and refused" (the S&E floor);
  - **default ON for the whole earned-leave balance on every separation.** This is the more favourable reading, consistent with MoLE FAQ Q216 for workers.
  - The owner may switch to the "statutory floor only" mode, which follows handbook 7.11 except where the law forces payment.
  - **Conflict with handbook 7.11: owner decision required.**
- **Daily rate:**
  - **The statutes use the daily average of wages actually earned** for days worked: one month for Karnataka, three months for Tamil Nadu and Maharashtra, excluding overtime. That is close to monthly fixed gross ÷ working days.
  - **Gratuity uses monthly wages ÷ 26** (SS Code s.53(2) Expl. 3), but only for gratuity.
  - Common practice is basic ÷ 30 or basic ÷ 26. That is often **below** the statutory rate, because it leaves out allowances.
  - **Default: monthly fixed gross ÷ 26.** Gross is the closest proxy for "total full-time earnings", and 26 approximates working days. Configurable: basis (fixed gross, Code wages, basic + DA) and divisor (26, 30, actual working days in the reference period).
  - Tag: Statute (method) and Policy (proxy).
- **Cap:** none by default (MoLE FAQ Q216: "no prescribed maximum limit"). Configurable.
- **Tax:** exempt up to the least of the four limits (₹25 lakh, Income-tax Act 2025 s.19 Table Sl. 14, S). The engine tracks the lifetime ₹25 lakh only for this employer, and asks for any amount exempted by earlier employers. Not PF, ESI or gratuity wages.

### 8.5 What appears in the F&F (Statute, Policy or Practice per line)

| # | Line | Sign | Basis | Default due date | Tag |
|---|---|---|---|---|---|
| 1 | Salary for days worked in the final month (incl. LOP from approved unpaid leave, IMP-095) | + | Existing payroll engine proration | LWD + 2 working days | Statute (CoW s.17(2)) |
| 2 | Arrears owed (IMP-093 says leavers wait for F&F) | + | Arrears engine | LWD + 2 WD | Statute (wages) |
| 3 | Notice pay in lieu (employer-initiated) | + | 8.3 basis | LWD + 2 WD | Statute (TN s.41, KA s.39, TG s.47, MSO para 23) |
| 4 | Leave encashment | + | 8.4 | LWD + 2 WD (KA: next pay day on a quit) | Statute floor + Policy |
| 5 | Retrenchment compensation (workers, retrenchment only) | + | 15 days' average pay × years | At retrenchment | Statute (IR Code s.70) |
| 6 | Telangana service compensation (TG work location, ≥ 1 year, gratuity not paid) | + | 15 days' average wages × years, less 15 if notice < 15 days | LWD + 2 WD | Statute (S), owner to confirm |
| 7 | Gratuity if eligible (BR-GRT-001 defaults) | + | Code wages × 15/26 × years, ₹20 lakh cap | ≤ LWD + 30 days; interest after | Statute (SS Code ss.53, 56) |
| 8 | Verified reimbursements not yet paid (IMP-111/112) | + | Claim amount | With F&F | Policy |
| 9 | Bonus or variable pay, if the plan or contract provides; statutory bonus if eligible (≤ ₹21,000) | + | Plan or Code s.26 | Statutory: ≤ 8 months after year end; contractual: per plan | Statute / Policy |
| 10 | Salary advance balance | − | Outstanding principal | Within the 50% cap (r.13, r.19); rest receivable | Statute (s.18(2)(f)) |
| 11 | Loan balance (IMP-108 "settle early") | − | Outstanding principal + interest due | Within the 50% cap; rest receivable | Statute (s.18(2)(f)/(g)), legal question |
| 12 | Asset loss or damage (unreturned or damaged item in recorded custody) | − | Value per asset policy (BR-AST-001 open) | Only after the r.18 seven-day show-cause; within the cap | Statute (s.18(2)(c)) |
| 13 | Notice shortfall recovery | − | 8.3 | Set off against non-wage dues only, with consent; rest receivable | Policy (legal risk) |
| 14 | Employee PF, ESI (on wage lines), PT, LWF | − | Existing statutory engine | With wages | Statute |
| 15 | TDS (s.392, Income-tax Act 2025) on taxable lines, after the s.19 exemptions | − | Tax at the margin over the year to date, as for off-cycle runs (IMP-092) | With F&F | Statute; method needs CA |
| = | **Net payable**; if negative, **net = 0** and the balance is "Receivable from employee" | | | | Policy |

- **Ordering under the 50% cap:**
  1. Statutory deductions first: TDS, PF, ESI, PT.
  2. Then advances and loans.
  3. Then asset loss.
  4. Then fines.
- Notice recovery never comes out of wage lines. Everything left over is shown as receivable. The cap base is **s.2(y) wages paid in the settlement**, which is configurable (FAQ Q37 open).

### 8.6 Deadlines and controls

- **Settlement due date** = the LWD + **2 working days**, using the company's working calendar (weekly offs and published holidays). A setting chooses the trigger:
  - the **LWD** (default; practice);
  - the **resignation acceptance date** (literal s.17(2)).
- The run shows a red "overdue" badge after the due date. Gratuity has its own due date (+30 days) and an interest warning.
- **Service certificate** due by LWD + 10 days. The relieving letter has the same default. Neither is gated on clearance or recoveries.
- Wage and F&F records are kept for at least **5 years** (r.51).

---

## 9. Points needing owner, legal or CA confirmation

1. **Trigger date for s.17(2):** the LWD (default) or the resignation date, and the company's reading of "wages" for the two days (basic, DA and RA plus add-back, or with HRA and conveyance under the second proviso, or the whole F&F).
2. **Notice periods:** 30 days on probation and 60 confirmed (agent default), versus the appointment letters. Grade overrides. Whether the probation length follows the MSO (6 + 3 months).
3. **Shortfall basis:** fixed gross ÷ 30 (design) versus CTC (handbook 6.1) versus basic. Who may waive.
4. **Legality of notice recovery** under Code on Wages s.18 and Explanation (a); whether employee consent at acceptance is enough; tax treatment of the recovery.
5. **Leave encashment:** encash the whole balance on every exit (default) versus handbook 7.11 "none" (the statutory floor only); the basis and divisor (gross ÷ 26 by default); whether the OSH Code s.32 leave rules apply to IT staff.
6. **Telangana s.47 service compensation** for one to under five years' service on resignation: whether it applies to this company (IT exemption G.O.s) and how it interacts with SS Code gratuity.
7. **State IT/ITES exemptions** in TN, Karnataka and Telangana from S&E ss.41, 39 and 47 and from the leave sections. The TN Act copy read is an old print; check later amendments.
8. **Whether the company is under the Centre** for the Code on Wages (multi-State branches) and the Model Standing Orders (300+ workers; who counts as a "worker").
9. **The 50% cap at exit:** the base (s.2(y) wages or gross), whether TDS sits outside it, and whether loan or advance balances above the cap may be set off against non-wage dues (leave encashment, gratuity) or must be recovered separately.
10. **Company personal loans** under s.18(2)(f) "advances" or (g) "approved purposes"; interest-free loan perquisite at exit (KL-105).
11. **Asset recovery values and procedure** (BR-AST-001 open); the r.18 show-cause in the product.
12. **Setting recoveries off against gratuity:** none by default (no SS Code attachment bar found, but s.53(6) suggests forfeiture only).
13. **Income tax:** the 2025 Act s.19 table numbers for the leave-encashment (₹25 lakh) and gratuity (₹20 lakh) exemptions and their availability under the new regime; the marginal-TDS method for F&F; the Form 130 timeline; a provisional tax statement at exit.
14. **EPF and ESI:** who marks the EPF date of exit and when; the current EPF and EPS waiting periods (CBT 13.10.2025 and 19.11.2026, effective dates unclear); PF on notice pay in lieu.
15. **Documents:** wording of the relieving and experience letters; issue them regardless of dues (default) or hold them; the service certificate within 10 days where the MSO applies.
16. **Absconding:** when an absence becomes separation (the MSO's misconduct list includes "continuous absence ... more than ten days"); F&F still due under s.17(2).
17. **Bonus and variable pay at exit:** pro rata or forfeited under the plan; statutory bonus for eligible staff (≤ ₹21,000).

---

## Source table (all accessed 2026-12-15)

| # | Source | URL | Tag |
|---|---|---|---|
| 1 | Code on Wages, 2019 (29 of 2019): ss.2(y), 17, 18, 26, 39, 69 | https://egazette.gov.in/WriteReadData/2019/210356.pdf | P |
| 2 | S.O. 5322(E), 21.11.2025: Code on Wages commencement | https://egazette.gov.in/WriteReadData/2025/267885.pdf | P |
| 3 | Wages (Central) Rules, 2026, G.S.R. 343(E), 8.5.2026: rr.13, 16-20, 51, 52 | https://egazette.gov.in/WriteReadData/2026/272365.pdf | P |
| 4 | G.S.R. 629(E), 15.7.2026: short-title corrigendum | https://egazette.gov.in/WriteReadData/2026/274525.pdf | S (reported; not read) |
| 5 | MoLE "Compilation of FAQs on Four Labour Codes & Central Rules (as on 25.10.2026)": Q7, Q8, Q19, Q23, Q33-37, Q49-52, Q56-58, Q60, Q66, Q68, Q69, Q108, Q208, Q211-220, Q229 | https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf | P (states it is not a legal document) |
| 6 | MoLE FAQs 30.12.2025 and 16.03.2026 | https://www.labour.gov.in/static/uploads/2026/01/de4758d5bfeffc456d7de97a801891b0.pdf ; https://www.labour.gov.in/static/uploads/2026/03/a4ccf4c6d97c4f1f36a6d83f8c64213d.pdf | P (same caveat) |
| 7 | Industrial Relations Code, 2020: ss.2(zr), 28, 70, 83 | https://egazette.gov.in/WriteReadData/2020/222118.pdf | P |
| 8 | Model Standing Orders, 2026, S.O. 2312(E), 8.5.2026 (CG-DL-E-08052026-272341): Sch. C paras 3, 13, 14, 23 | https://www.staffnews.in/wp-content/uploads/2026/05/Model-Standing-Orders-2026.pdf (gazette copy; official https://egazette.gov.in/WriteReadData/2026/272341.pdf not fetched) | P (text) / host S |
| 9 | Code on Social Security, 2020: ss.53-56 (searched for "attachment") | https://egazette.gov.in/WriteReadData/2020/222111.pdf | P |
| 10 | Gratuity research (earlier passes) | `.project/implementation/STATUTORY_RESEARCH_2026-12-14_GRATUITY.md`, `..._GRATUITY_2.md` | see those files |
| 11 | Tamil Nadu Shops and Establishments Act, 1947: ss.25, 26, 41 | https://prsindia.org/files/bills_acts/acts_states/tamil-nadu/1947/1947TN36.pdf | P (scan of an older print; amendments NV) |
| 12 | Karnataka Shops and Commercial Establishments Act, 1961: ss.15, 16, 39 | https://prsindia.org/files/bills_acts/acts_states/karnataka/1962/1962KA8.pdf | P (consolidated copy, amendments to 1997 shown) |
| 13 | Telangana Shops and Establishments Act, 1988: s.47 | https://indiankanoon.org/doc/60045979/ (official https://www.indiacode.nic.in/bitstream/123456789/8549/1/act_20_of_1988.pdf failed on TLS) | S |
| 14 | Maharashtra S&E (RE&CS) Act, 2017: ss.2, 18 | https://lawgist.in/states/maharashtra/maharashtra-shops-and-establishments-regulation-of-employment-and-conditions-of-service-act-2017/18 (indiacode copy failed) | S |
| 15 | MCGM statutory form notice citing MH s.18(5), 45-day cap | https://portal.mcgm.gov.in/irj/go/km/docs/documents/Services/Shops%20%26%20Establishments/28081827_E.pdf | P (municipal) |
| 16 | CBIC Circular 178/10/2022-GST, 3.8.2022, para 7.5 | https://www.gstcouncil.gov.in/sites/default/files/2024-06/cir-178-08-2022-cgst.pdf | P |
| 17 | CBDT Notification 31/2023 (s.10(10AA)(ii), ₹25 lakh) | https://taxmann.com/post/blog/cbdt-notifies-exemption-limit-of-rs-25-lakh-for-leave-encashment-u-s-1010aa ; incometaxindia.gov.in returned 403 | S |
| 18 | Income-tax Act 2025 s.19 table, Sl. 13-14 (leave encashment); s.202(2) | https://calcguru.in/leave-encashment-tax-exemption-section-10-10aa/ | S |
| 19 | Income-tax Act 2025 s.392 (salary TDS), in force 1.4.2026 | `.project/implementation/PAYROLL_STATUTORY_SOURCES.md`; https://www.incometaxindia.gov.in/w/section-392-6 | P (earlier pass) |
| 20 | Form 130 replaces Form 16 (s.395(4), Rule 215); issue by 15 June | https://www.businesstoday.in/personal-finance/tax/story/you-may-not-receive-form-16-anymore-from-your-employer-heres-why-itr-filing-2026-522265-2026-03-25 ; https://www.incometaxindia.gov.in/documents/d/guest/fn-130-131-132-133 (not read) | S |
| 21 | EPFO CBT 238th meeting, 13.10.2025 (12 and 36 months) | https://www.epfindia.gov.in/site_docs/PDFs/EPFO_PRESS_RELEASES/PressBrief_MOL&EChairs238thMeetingCBT_EPF_13102025.pdf (HTTP 500); reported by Business Today 16.10.2025 | S |
| 22 | EPFO CBT 19.11.2026: two months restored for final EPF | https://www.businesstoday.in/latest/photo/epfo-cuts-pf-withdrawal-wait-to-2-months-7-major-changes-employees-must-know-568796-2026-11-20 | S |
| 23 | EPF member "mark exit" two-month rule | https://businesstoday.in/personal-finance/news/story/epfo-how-can-employees-update-their-date-of-exit-via-the-uan-portal-389547-2023-07-13 | S |
| 24 | Code on Wages s.17(2) commentary (date-of-resignation reading) | https://www.livelaw.in/articles/two-working-days-code-wages-employee-final-settlement-552780 | S |
| 25 | OSH (Central) Rules 2026 r.100, Form XXIII (contract labour experience certificate) | https://taxclue.in/blog/rule-100-101-osh-central-rules-2026-experience-certificate-and-prohibition-of-contract-labour/ | S |

**Not fetched or not checked:**

- indiacode.nic.in (TLS failure), so official copies of the Telangana and Maharashtra Acts were not read.
- State IT exemption G.O.s; state wage, OSH and IR rules for TN, KA, TG and MH.
- The IR Code and OSH Code commencement S.O.s.
- OSH Code s.32 text; the Income-tax Act 2025 and Rules 2026 texts (incometaxindia returned 403).
- EPFO and ESIC official pages (500 or not fetched).
- ITAT case law on notice-pay recovery.
