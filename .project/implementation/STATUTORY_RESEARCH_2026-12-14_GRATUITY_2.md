# Gratuity under the Code on Social Security, 2020: second research pass (2026-12-14)

This is read-only legal-source research. It is not legal advice and it does not claim compliance. Tags: **P** means an official copy was read in this pass. **S** means a secondary source was used (a law firm, news, an aggregator, or Indian Kanoon for judgments). **NV** means not verified.

Method: official PDFs were downloaded with PowerShell `Invoke-WebRequest` and their text extracted with pypdf. Text copies of the Code (`g222111.txt`), the IR Code (`g222118.txt`) and the Central Rules (`g272366.txt`) were already in the scratchpad from the earlier pass. I re-read the relevant passages here, and they match the egazette PDFs. The first pass found labour.gov.in returning 403. This pass downloaded the labour.gov.in FAQ PDFs without trouble. WebFetch could not fetch egazette.gov.in (TLS certificate error), but PowerShell could.

---

## 1. Eligibility and qualifying service: s.53(1) and its provisos

**Text (P, Code, egazette 222111, Gazette p.41):** "53. (1) Gratuity shall be payable to an employee on the termination of his employment after he has rendered continuous service for not less than five years,— (a) on his superannuation; or (b) on his retirement or resignation; or (c) on his death or disablement due to accident or disease; or (d) on termination of his contract period under fixed term employment; or (e) on happening of any such event as may be notified by the Central Government".

- **First proviso.** For a working journalist (s.2(f) of the Working Journalists Act, 1955), "five years" is read as three years.
- **Second proviso.** "the completion of continuous service of five years shall not be necessary where the termination of the employment of any employee is due to death or disablement or expiration of fixed term employment or happening of any such event as may be notified by the Central Government".
- **Third proviso.** On death, gratuity goes to the nominee or, if there is no nomination, to the heirs. A minor's share is deposited with the competent authority and invested. Rule 31 of the Central Rules requires a term deposit with SBI or a nationalised bank.
- **Explanation 1.** Government post-holders covered by other gratuity rules are excluded.
- **Explanation 2.** "disablement" means disablement that incapacitates the employee for the work he could do before the accident or disease.

Five years is therefore dispensed with on **death, disablement, expiry of a fixed term and any notified event**. Five years is still needed on **superannuation, retirement, resignation and other termination**. "Termination ... on resignation" sits under the same five-year rule. I found no notification under s.53(1)(e) adding an event (NV, negative search only).

The MoLE FAQ of 30.12.2025, Q10 and Q11, restates the same list (P).

## 2. Fixed-term employees (FTE)

- **The Code itself (P)** contains no one-year minimum for gratuity. s.53(1) second proviso removes the five-year condition on "expiration of fixed term employment". s.53(2) third proviso says "in the case of an employee employed on fixed term employment or a deceased employee, the employer shall pay gratuity on pro rata basis". s.2(34)(b) says an FTE is "eligible for all benefits ... available to a permanent employee proportionately according to the period of service rendered by him even if his period of employment does not extend to the required qualifying period of employment".
- **The one-year minimum comes from elsewhere:**
  - **IR Code, 2020, s.2(o)(c) (P, egazette 222118):** "he shall be eligible for gratuity if he renders service under the contract for a period of one year".
  - **Social Security (Central) Rules, 2026, r.33(1)(a), second proviso (P, G.S.R. 344(E), Gazette p.173):** "an employee on fixed term employment shall be eligible for gratuity, if he renders service under the contract for a period of at least one year and for subsequent period in excess of six months and more, but less than one year, shall be rounded off to one additional year."
  - **Social Security (Maharashtra) Rules, 2026, r.72(1)(a), second proviso (P)** has the same words.
  - **MoLE Additional FAQs of 16.03.2026, Q14 and Q19 (P):** "Fixed Term Employee (FTE) will be eligible for gratuity if he/she renders service under the contract for a period of one year (from start of contract)." Q19 answers this for an 11-month contract and for exit before the end of the tenure.
  - **PIB factsheet of 22.11.2025 (P)** describes s.53 as reducing FTE eligibility "from five years to one year".
- **Pro rata basis.** Neither the Code nor the rules define "pro rata". The plain reading is 15/26 × last-drawn monthly wages × service, counting complete years plus a part year over six months as a full year (r.33 proviso). Whether a part year of six months or less is paid proportionately, rather than dropped, is **not settled** in anything I read.
- **Tension to record.** A rule (r.33) and the IR Code add a one-year floor that the SS Code's own s.2(34)(b) and s.53 provisos arguably do not contain. The government's position (FAQ, PIB) is one year. There is no judgment on this point yet (none found).
- Also unresolved: whether an FTE who **resigns before the term ends** falls under "expiration of fixed term" (no five years needed) or under "resignation" (five years needed). FAQ Q19 suggests one year is enough. Treat as NV.

## 3. Continuous service: s.54

**Text (P, Code, Gazette pp.42-43):**

- **(A)** Uninterrupted service. This includes service interrupted by sickness, accident, leave, absence without leave (unless an order under standing orders treats it as a break), lay-off, strike, lock-out, or cessation of work not due to the employee's fault, "whether ... rendered before or after the commencement of this Code".
- **(B)** For non-seasonal establishments, a person not in continuous service under (A) is deemed in continuous service:
  - for **one year** if, in the **12 calendar months preceding the date of calculation**, he actually worked at least **190 days** (below ground in a mine, or an establishment working fewer than six days a week) or **240 days** (any other case);
  - for **six months** if, in the preceding **6 calendar months**, he actually worked at least **95 days** or **120 days** respectively.
- **Explanation to (B): days actually worked include** (i) lay-off under agreement, standing orders, the IDA 1947 or other law; (ii) leave with full wages earned in the previous year; (iii) absence from temporary disablement by an employment accident; (iv) for a woman, maternity leave up to a total of **26 weeks**.
- **(C)** In seasonal establishments, a person who worked at least 75% of the days the establishment operated is deemed in continuous service.
- Case law from the 1972 Act (secondary): *Mohan Lal v. Bharat Electronics*, (1981) 3 SCC 225, counts paid holidays and weekly offs as days worked (S, as summarised by LiveLaw).

## 4. Partial years, and whether 4 years plus 240 days counts as five years

- **Rounding (P):** s.53(2): "For every completed year of service or part thereof in excess of six months, the employer shall pay gratuity ... at the rate of fifteen days' wages ... based on the rate of wages last drawn". Explanation 3 says monthly rate ÷ 26 × 15. Piece-rated workers use the average of the last 3 months, excluding overtime. Seasonal workers get 7 days' wages per season. So 6 months and 1 day rounds up, and exactly 6 months or less is dropped.
- **4 years plus 240 days.** Three High Courts hold that 240 days (or 190) actually worked in the fifth year completes that year for the five-year condition. They read s.4(1) with s.2A of the 1972 Act, and s.54(B) of the Code has the same wording.
  - *Mettur Beardsell Ltd. v. Regional Labour Commissioner (Central)*, Madras HC, W.P. 2135/1987, 1996 SCC OnLine Mad 344: 4 years, 10 months and 18 days was held eligible. **S** (cited and quoted in the Delhi HC judgment and in LiveLaw). The original was not read.
  - *Management of Salem Textiles Ltd. v. Appellate Authority*, Madras HC, W.P. 32663/2007 (2011), took the same view. **S** (LiveLaw only).
  - *Sreeja B. v. Regional Joint Labour Commissioner*, Kerala HC, W.P.(C) 13911/2012 (2015), took the same view. **S**.
  - *TV Today Network Ltd. v. Ankita Sodhi*, Delhi HC, W.P.(C) 6271/2019, 20 Feb 2024, Chandra Dhari Singh J. It upheld gratuity for 4 years, 11 months and 20 days, relying on *Mettur Beardsell*, and dismissed the writ. **S** (read on indiankanoon.org, which is not an official copy). The official delhihighcourt.nic.in copy was not located.
  - Contrary view: *P. Raghavulu & Sons v. Additional Labour Court*, AP HC (1985), held 4 years, 11 months and 10 days not enough. That case arose under the AP Shops and Establishments Act, which has no 240-day deeming, and *Mettur Beardsell* distinguished it. **S**.
  - **Supreme Court:** I found no Supreme Court ruling that squarely decides the point (NV, negative search). Related SC cases: *Surendra Kumar Verma*, (1980) 4 SCC 443 (240 days = one year under the IDA), and *Lalappa Lingappa v. Laxmi Vishnu Textile Mills*, (1981) 2 SCC 238 (gratuity counts years with 240 days worked). Commentators say observations in *RSRTC v. Mohani Devi* (C.A. 2236/2020) are obiter on this point. All of these are **S**.
  - **Under the Code:** nothing settles it. The Code, the Central Rules, the Maharashtra Rules and the MoLE FAQs (30.12.2025, 16.03.2026, compilation of 25.10.2026) do not address it (P, searched text). s.54(B)(a) keeps the "twelve calendar months preceding the date with reference to which calculation is to be made" wording that the courts relied on.

## 5. Wages: s.2(88), the 50% add-back, and past service

- **s.2(88) (P, Gazette pp.12-13).** Wages include (a) basic pay, (b) dearness allowance and (c) retaining allowance. They exclude (a) statutory bonus not part of the terms, (b) house accommodation and amenities, (c) employer PF/pension contributions and interest, (d) conveyance and travel concession, (e) special-expense sums, (f) HRA, (g) award or settlement remuneration, (h) overtime, (i) commission, (j) gratuity, and (k) retrenchment compensation, retirement benefits and ex gratia on termination.
- **First proviso.** "if payments made by the employer to the employee under sub-clauses (a) to (i) exceeds one-half, or such other per cent. as may be notified by the Central Government, of the all remuneration calculated under this clause, the amount which exceeds such one-half ... shall be deemed as remuneration and shall be accordingly added in wages".
- **Explanation.** Remuneration in kind up to 15% of total wages is deemed wages. I found no notification changing the 50% (NV, negative).
- **MoLE FAQs on the 50% computation (P, labour.gov.in):**
  - 30.12.2025, Q3, Q4 and Q7: the illustration and the statement that performance incentives, ESOPs, variable pay and reimbursements are not wages.
  - 16.03.2026, Q1(a): overtime counts in the 50% test. Q1(b) says "Only statutory components such as employer PF and pension contributions and statutory bonus are included for arriving at 50% ... Gratuity, ESI and other retirement benefits are not included".
  - Q13: a payment outside s.2(88) is not used for gratuity.
  - Disclaimer: the FAQs "do not purport to be legal documents".
- **Past service (P, official FAQs):**
  - FAQ 30.12.2025, Q8: "Gratuity will be applicable w.e.f. 21st Nov, 2025 i.e. date of enforcement of the Code." Q9 says establishments "may make provision as per accounting norms".
  - Additional FAQ 16.03.2026, Q6: "Gratuity, based on revised definition of wages will be applicable w.e.f. 21.11.2025".
  - Q17: on whether pre-21.11.2025 service is computed under the 1972 Act: "The employee will be paid gratuity based on the rate of wages last drawn by the employee at the time of superannuation or retirement or resignation or death etc, on and after 21.11.2025 as per the provisions of Code on Social Security, 2020."
  - Compilation 25.10.2026, Q106: "Gratuity will be calculated as per new definition of Wages for the employees leaving employment with effect from 21st November 2025." Q107, on recalculating past-service liability on the new wage base, answers "Yes". Q128 says the Code's "wages" apply without waiting for rules.
- **Reading.** For exits on or after 21.11.2025, the whole service period is valued at last-drawn Code wages, including the add-back. There is no split method. This is consistent with s.53(2) ("rate of wages last drawn") and s.54(A) ("before or after the commencement").
- The PIB factsheet of 22.11.2025 (P) says the wage definition will increase gratuity.

## 6. Maximum ceiling

- **s.53(3) (P):** "The amount of gratuity payable to an employee shall not exceed such amount as may be notified by the Central Government." The Code itself sets no figure.
- **S.O. 1420(E), 29 March 2018 (P, gazette original read):** Gazette of India Extraordinary, Part II Sec 3(ii), No. 1283, https://egazette.gov.in/WriteReadData/2018/184299.pdf. Its text: "In exercise of the powers conferred by sub-section (3) of section 4 of the Payment of Gratuity Act, 1972 ... the Central Government hereby specifies that the amount of gratuity payable to an employee under the said Act shall not exceed twenty lakh rupees." The same issue has S.O. 1419(E), bringing the 2018 amendment Act into force on 29.03.2018, and S.O. 1421(E), setting maternity leave at 26 weeks.
- **Carried forward.** s.164(2)(a) (P) deems notifications under the repealed Acts to be made under the corresponding provisions of the Code, "to the extent they are not contrary", until repealed.
- **MoLE statements (P):** FAQ 30.12.2025, Q12: "The maximum gratuity is as notified by the Central Government which is currently ₹ 20 lakhs." Compilation 25.10.2026, Q129: "Whether ₹20 lakh gratuity cap remains applicable on gratuity? Yes".
- **New notification under s.53(3).** None found in 2025 or 2026 (web searches; NV, negative result only). The egazette search portal itself was not queried. The Central Rules 2026 contain no ceiling figure (P, text searched).
- s.53(5): better terms under an award, agreement or contract are allowed (P).

## 7. Exit types: amounts, forfeiture, payment time, interest, nomination

- **Resignation, retirement, superannuation or termination.** Five years are needed (or 4 years plus 240 days on the High Court view, item 4). The amount is 15/26 × last-drawn monthly wages × years, rounded over six months, capped. (P, s.53(1)-(3))
- **Death.** No five-year minimum. "the employer shall pay gratuity on pro rata basis" (s.53(2) third proviso). The amount goes to nominees or heirs (P). The Code does not say what "pro rata" means beyond that.
- **Disablement.** No five-year minimum (s.53(1) second proviso). The pro rata proviso in s.53(2) names only FTE and deceased employees, not disablement (P). Computing disablement at the same formula on actual service is the natural reading (NV). s.53(4): if re-employed after disablement on reduced wages, wages before the disablement are used for the earlier period and reduced wages for the later period (P).
- **Forfeiture, s.53(6) (P).** (a) For termination for an act, wilful omission or negligence causing damage or loss to the employer's property, gratuity is forfeited **to the extent of the loss**. (b) It may be forfeited **wholly or partly** for termination for riotous or disorderly conduct or violence, or for an offence involving moral turpitude committed in the course of employment. In software, forfeiture should be a manual, audited override and never automatic.
- **Payment timeline (P).** s.56(2): the employer determines the amount and gives notice whether or not an application is made. s.56(3): payment "within thirty days from the date it becomes payable". Central Rules r.33(1)(a): the employee applies in Form IV, ordinarily within 30 days, or in advance if the retirement date is known. r.33(2)(a): the employer issues a Form V notice within 15 days of the application, fixing a payment date "not being later than the thirtieth day after the date of receipt of the application". r.33(3): payment by demand draft or bank credit. Legal heirs apply within one year (r.33(1)(c)). Late applications are entertained (r.33(1)(e)). MoLE compilation Q108 confirms 30 days, not 2 days (P).
- **Interest, s.56(4) (P).** Simple interest from the date payable "at such rate, not exceeding the rate notified by the Central Government from time to time for repayment of long term deposits". No interest is due if the delay is the employee's fault and the competent authority has permitted it in writing. The 1972-Act notification of 1 Oct 1987 fixing **10%** is cited by courts, for example the Delhi HC in *TV Today* (10% upheld) and the Jharkhand HC. Sources disagree on whether its number is S.O. 847(E) or 873(E). It is presumably saved by s.164(2)(a). **S/NV**: the gazette original was not read. I found no Code-era notification of a rate (NV).
- **Nomination (P).** s.55: an employee with one year's service nominates. With a family, nominees must be family members. A nomination becomes invalid when a family is acquired, and it can be modified. Central Rules r.32: Form III in duplicate. Existing employees with a year or more file within 90 days of the rules' commencement (8.5.2026). Others file within 90 days of completing a year. Late nominations are still valid. The employer verifies and returns the duplicate within 30 days. The nominee's Aadhaar details are to be given.

## 8. Effective dates and transitional provisions

- **S.O. 5319(E), 21 Nov 2025 (P, egazette 267882).** Gazette of India Extraordinary Part II Sec 3(ii) No. 5143, https://egazette.gov.in/WriteReadData/2025/267882.pdf. It brings into force from 21.11.2025 "sections 1 to 14" (which include s.2(88)), "sections 17 to 141" (which include Chapter V, ss.53-57), "sections 144 to 163", "Items 1 and 2 and items 4 to 9 of sub-section (1) of section 164" (item 6 is the Payment of Gratuity Act, 1972), and "clause (a) and clause (c) of sub-section (2) and sub-section (3) of section 164".
- **Corrigendum S.O. 5936(E), 19 Dec 2025 (P, egazette 268694).** Published 20.12.2025, No. 5739. It adjusts serials 2, 3, 7 and 8 against S.O. 2060(E) of 3.5.2023. It does not touch gratuity.
- **s.164 (P).** (1) repeals the 1972 Act. (2)(a) saves rules, notifications (including State notifications), orders and benefits under repealed Acts, which are deemed made under the Code "to the extent they are not contrary" until repealed. (2)(c) continues exemptions. (3) applies s.6 of the General Clauses Act. MoLE FAQ 30.12.2025 Q1: old rules remain until the new rules are notified, to the extent they are in line with the Codes (P).
- **Who makes the rules (P, s.2(3)).** The Central Government is the appropriate Government for central-sphere establishments and also "in relation to an establishment having departments or branches in more than one State". The State Government is the appropriate Government for any other establishment. MoLE Additional FAQ Q27: "Central rules will be applicable on the establishments where Central Government is Appropriate Government and state rules ... where State Government is Appropriate Government" (P).
- **Central Rules.** Social Security (Central) Rules, 2026, G.S.R. 344(E), 8 May 2026, Gazette Extraordinary Part II Sec 3(i) No. 310, in force on publication (r.1(2)). They supersede the Payment of Gratuity (Central) Rules, 1972. The draft was G.S.R. 935(E) of 30.12.2025. Gratuity is covered in rr.31-33. (P)
- **States:**
  - **Maharashtra: final, P.** Social Security (Maharashtra) Rules, 2026, Maharashtra Government Gazette Extraordinary Part I-L, Extraordinary No. 103, Tuesday 1 December 2026, Notification No. Miscellaneous-2026/C.R.03/LABOUR-11. They are made under ss.154 and 156 and supersede the Payment of Gratuity (Maharashtra) Rules, 1972, and are in force on publication. Gratuity is covered in rr.70-72; r.72(1)(a) has the FTE one-year proviso. PDF: https://labour.maharashtra.gov.in/sites/default/files/2026-12/mahaaraasatara-saamaajaika-saurakasaa-naiyama-2026.pdf. The date inside the English notification is left blank ("Dated the 2026"); the gazette masthead date is 1 Dec 2026.
  - **Karnataka: draft only, S.** Draft Code on Social Security (Karnataka) Rules, 2026, reported issued 29 Jan 2026 with 45 days for objections (TeamLease, Simpliance, Legal500). I found no final notification (NV; the Karnataka gazette was not checked). Until a final notification, the Payment of Gratuity (Karnataka) Rules continue under s.164(2)(a), as far as they are consistent (the inference is from s.164; the rules' text was not read).
  - **Telangana: draft only, S.** Draft Code on Social Security (Telangana) Rules, 2026, reported around June 2026 (DCPSol, Simpliance); an earlier draft dates from 2022. I found no final G.O. (NV).
  - **Tamil Nadu: none found.** The official labour.tn.gov.in Social Security Code page (last modified 16.03.2026) lists only the Code and no state draft or final rules (P, negative). Press reports say TN has held back from drafting SS Code rules (S, DT Next). The Payment of Gratuity (Tamil Nadu) Rules, 1973 would continue under s.164(2)(a) to the extent consistent (inference; text not read).

## 9. Coverage: the First Schedule and continued coverage

- **First Schedule, Chapter V (P, Gazette p.99):** "(a) every factory, mine, oilfield, plantation, port and railway company; and (b) every shop or establishment in which ten or more employees are employed, or were employed, on any day of the preceding twelve months; and such shops or establishments as may be notified by the appropriate Government from time to time."
- **Continued coverage, s.1(8) (P):** "Notwithstanding anything contained in sub-section (4), an establishment to which any Chapter applies at the first instance shall continue to be applied thereafter even if the number of employees therein at any subsequent time falls below the threshold specified in the First Schedule in respect of that Chapter." This is the general equivalent of old s.1(3A).
- s.1(4) ties applicability to the First Schedule. s.2(26) defines "employee" broadly (any person employed on wages, directly or through a contractor), so the count includes all such employees.

---

## Source table

| # | Source | URL | Tag |
|---|---|---|---|
| 1 | Code on Social Security, 2020 (No. 36 of 2020), Gazette Extraordinary Part II Sec 1 No. 61, 29.9.2020: ss.1(4), 1(8), 2(3), 2(26), 2(34), 2(88), 53-57, 164, First Schedule | https://egazette.gov.in/WriteReadData/2020/222111.pdf | P |
| 2 | Industrial Relations Code, 2020 (No. 35 of 2020), s.2(o)(c) | https://egazette.gov.in/WriteReadData/2020/222118.pdf | P |
| 3 | S.O. 5319(E), 21.11.2025: commencement | https://egazette.gov.in/WriteReadData/2025/267882.pdf | P |
| 4 | S.O. 5936(E), 19.12.2025: corrigendum | https://egazette.gov.in/WriteReadData/2025/268694.pdf | P (text read; URL inferred from the gazette ID in the file name) |
| 5 | Social Security (Central) Rules, 2026, G.S.R. 344(E), 8.5.2026: rr.1, 31-33 | https://egazette.gov.in/WriteReadData/2026/272366.pdf | P |
| 6 | S.O. 1419(E), 1420(E) and 1421(E), 29.3.2018 | https://egazette.gov.in/WriteReadData/2018/184299.pdf | P |
| 7 | MoLE "FAQs on Labour Codes" (30.12.2025), Q1-Q13 | https://www.labour.gov.in/static/uploads/2026/01/de4758d5bfeffc456d7de97a801891b0.pdf | P (official, not law; disclaimer) |
| 8 | MoLE "Additional FAQs on Labour Codes (As on 16.03.2026)", Q1, Q6, Q11, Q13, Q14, Q17, Q19, Q27 | https://www.labour.gov.in/static/uploads/2026/03/a4ccf4c6d97c4f1f36a6d83f8c64213d.pdf | P (same caveat) |
| 9 | MoLE "Compilation of FAQs on Four Labour Codes & Central Rules (As on 25.10.2026)", Q70-76, Q85-87, Q106-108, Q127-129 | https://www.labour.gov.in/static/uploads/2026/11/da640b1558a315e81e22ce5ac12f463f.pdf | P (same caveat; Q127 contains an apparent typo, "21 November 2026") |
| 10 | PIB factsheet "Code on Social Security, 2020: Towards Universal and Inclusive Social Protection", 22.11.2025 | https://static.pib.gov.in/WriteReadData/specificdocs/documents/2025/nov/doc20251122702601.pdf | P (copy read in the earlier pass; URL confirmed by search this pass) |
| 11 | Social Security (Maharashtra) Rules, 2026, MH Gazette Extraordinary Part I-L No. 103, 1.12.2026: rr.70-72 | https://labour.maharashtra.gov.in/sites/default/files/2026-12/mahaaraasatara-saamaajaika-saurakasaa-naiyama-2026.pdf | P |
| 12 | Karnataka draft SS Rules, 2026 (29.1.2026) | https://www.teamleaseregtech.com/updates/article/52250/draft-code-on-social-security-karnataka-rules-2026/ | S |
| 13 | Telangana draft SS Rules, 2026 | https://www.dcpsol.com/draft-code-on-social-security-telangana-rules-2026 | S |
| 14 | Tamil Nadu Labour Dept, Social Security Code page (no state rules listed) | https://labour.tn.gov.in/social-security-code.php?mode= | P (negative finding) |
| 15 | TN stance on SS Code rules (press) | https://www.dtnext.in/news/tamilnadu/dt-exclusive-tamil-nadu-govt-firm-against-central-govt-laid-social-security-code-to-safeguard-labour-welfare-boards-798881 | S |
| 16 | *TV Today Network Ltd. v. Ankita Sodhi*, Delhi HC, W.P.(C) 6271/2019, 20.2.2024 | https://indiankanoon.org/doc/194299055/ | S (not an official copy) |
| 17 | *Mettur Beardsell* (Madras HC 1996), *Salem Textiles* (Madras HC 2011), *Sreeja B.* (Kerala HC 2015), *P. Raghavulu* (AP HC 1985): LiveLaw analysis | https://www.livelaw.in/know-the-law/minimum-continuous-service-requirement-payment-of-gratuity-act-analysis-298114 | S |
| 18 | 10% interest notification of 1.10.1987 under PGA s.7(3A) | https://livelaw.in/labour-service/delayed-payment-of-gratuity-employer-liable-to-pay-10-interest-central-government-notification-jharkhand-hc-278685 | S / NV (number disputed; original not read) |
| 19 | Any new s.53(3) ceiling notification, 2025-2026 | none found | NV (negative search) |
| 20 | Any notification changing the 50% in s.2(88) | none found | NV (negative search) |

Not fetched or not checked: indiacode.nic.in (failed in the first pass and not retried); the Karnataka, Telangana and Tamil Nadu state gazettes; the egazette search portal (only direct PDF IDs were used); official copies of the Madras and Kerala HC judgments; the gazette original of the 1987 interest notification; the text of the Payment of Gratuity (Karnataka/Tamil Nadu/Telangana) Rules.

---

## Recommended defaults for a provisional gratuity estimate and liability report

Each default should be a configurable, versioned value that records its source and is labelled "provisional, not owner-approved". None of these is a compliance claim.

### Q1: State rules where the company operates

**Default: compute the amount from the Code alone (ss.53-54) for every company. Use the rules only for procedure, the FTE one-year floor and the forms. Store a per-company "rules regime" setting:**

- **Central** (Social Security (Central) Rules, 2026) if the company has branches in more than one State or is in the central sphere. s.2(3)(a) makes the Central Government the appropriate Government for "an establishment having departments or branches in more than one State". FAQ Q27 confirms that central rules apply where the Centre is the appropriate Government.
- **Maharashtra** (final rules of 1 Dec 2026, rr.70-72) for a single-State Maharashtra establishment.
- **Karnataka, Telangana or Tamil Nadu (single-State):** the old state Payment of Gratuity rules continue via s.164(2)(a) to the extent consistent with the Code. Karnataka and Telangana have only drafts and Tamil Nadu none found. Show a "state rules pending" note on the report.

Rationale: the amount, eligibility, ceiling, wages and continuous-service rules all sit in the Code and apply nationwide from 21.11.2025. Compilation Q127-128 says entitlement does not depend on the rules. The only computation-relevant rule text found is the FTE one-year proviso, and it is identical in the Central and Maharashtra rules. Refs: s.2(3); s.164(2)(a); G.S.R. 344(E) rr.31-33; MH Rules rr.70-72; FAQ 16.03.2026 Q27.

### Q2: The ₹20 lakh ceiling with no new notification

**Default: cap at ₹20,00,000 per employee. Store it as a versioned setting effective from 29.03.2018, sourced to S.O. 1420(E), carried forward by s.164(2)(a), and corroborated by MoLE FAQ 30.12.2025 Q12 and compilation Q129. Mark the status "no s.53(3) notification found as of 14.12.2026". Apply the cap per employee across all service with the employer. Show the uncapped figure beside the capped one, so that an owner-approved higher contractual cap (s.53(5)) can be modelled.**

Rationale: the gazette original was read. The saving clause preserves notifications "to the extent they are not contrary", and a ceiling is not contrary to s.53(3). MoLE has twice confirmed ₹20 lakh. Keep the income-tax exemption limit as a separate setting and do not conflate it with this cap (not researched here). Add a periodic re-check task for a new s.53(3) notification.

### Q3: The 50% add-back for past service

**Default: for any exit, or valuation date, on or after 21.11.2025, value all years of service at last-drawn Code wages under s.2(88), including the first-proviso add-back. Do not split pre- and post-21.11.2025 service. For exits before 21.11.2025, use 1972-Act wages (basic plus DA) and treat them as historical only.**

How to compute the add-back:

1. Wages = basic + DA + retaining allowance.
2. Total remuneration = all remuneration under s.2(88).
3. If the excluded items (a) to (i) exceed 50% of total remuneration, add the excess to wages.
4. Follow FAQ 16.03.2026 Q1: overtime counts; employer PF and pension contributions and statutory bonus are inside total remuneration; gratuity, ESI and retirement benefits are outside; performance incentives, ESOPs and reimbursements are not wages (FAQ 30.12.2025 Q3).

Store the 50% figure as a versioned setting. Show basic+DA and add-back as separate lines on the estimate.

Rationale: s.53(2) "rate of wages last drawn"; s.54(A) counts service "before or after the commencement"; FAQ 30.12.2025 Q8; FAQ 16.03.2026 Q6 and Q17; compilation Q106-107 (past-service liability to be recalculated "Yes"). Caveat: the FAQs disclaim legal force, and the exact make-up of "total remuneration" for the 50% test is FAQ-driven and unsettled. Keep the components that enter the test configurable, and record the owner decision.

### Q4: 4 years and 240 days

**Default: treat a final, incomplete fifth year as completing the five-year condition if, in the 12 calendar months before the exit date, the employee actually worked at least 240 days, or 190 days where the establishment works fewer than six days a week or the work is below ground. Count the days the s.54 Explanation lists, plus paid weekly offs and holidays. Make this a company-level setting that is on by default. Show a note "eligibility relies on High Court view (Madras, Kerala, Delhi); no Supreme Court ruling found" whenever the rule is what makes the employee eligible.**

When attendance data cannot show the 240 days, fall back to strict five years of service and flag the case for manual review.

Rationale: s.54(B)(a) repeats the 1972-Act deeming wording that the courts applied (*Mettur Beardsell*, Madras 1996; *Salem Textiles*, Madras 2011; *Sreeja B.*, Kerala 2015; *TV Today v. Ankita Sodhi*, Delhi 2024). The only contrary case, *P. Raghavulu*, arose under a different statute. This is a separate question from amount rounding: a year once completed counts as one year, and s.53(2) rounds any part year over six months. Under both, 4 years and 7 months of service yields 5 years' gratuity if eligible. Ask the owner to confirm, since this is a business-rule decision.

### Q5: Coverage below ten employees

**Default: coverage is a per-company setting with an effective date. The software suggests turning it on when headcount reaches 10 or more on any day in the preceding 12 months, or when the company is a factory, mine, oilfield, plantation, port or railway company, which are covered at any size. Once on, it is never switched off automatically when headcount falls below ten (s.1(8)). Turning it off needs an explicit, audited admin action with a reason. If coverage is off, the liability report still shows the figures, marked "establishment not covered by Chapter V: contractual or voluntary only".**

Rationale: First Schedule Chapter V ("are employed, or were employed, on any day of the preceding twelve months"); s.1(8) continued application; s.53(5) allows contractual gratuity for non-covered employers.

### Q6: The basis of a "liability today" figure

**Default: show two non-actuarial figures with plain labels, and no single "liability" number.**

1. **"Payable if all employees left today (resignation basis)":** the s.53 amount at today's last-drawn Code wages. It is zero for employees below the five-year condition (with the Q4 setting applied) and for FTEs below one year. It uses the s.53(2) six-month rounding and the ₹20 lakh cap. This is what the employer would owe on exit today.
2. **"Accrued on all service (death or disablement basis)":** the same formula applied to every employee regardless of the five-year condition, because death and disablement need no minimum (s.53(1) second proviso) and death is pro rata (s.53(2) third proviso). Same cap. This is the upper bound for an immediate payout. It is also closest to a "service accrued to date" view.

Label both as "provisional undiscounted estimates on current wages; not an actuarial valuation". Note that for financial statements, Ind AS 19 (the projected unit credit method with salary escalation, attrition, mortality and discounting) or AS 15 normally needs an actuary's valuation. The figures here are not that valuation and must not be presented as one. Optionally offer a CSV export so an actuary can use the data.

Rationale: the resignation basis reflects the legal vesting condition. The death/disablement basis reflects that the Code makes gratuity payable without five years on those events, and compilation Q107 tells employers to provide for past-service liability on the new wage base. Neither figure discounts, projects salaries or allows for attrition, so neither is an accounting liability. Owner approval is needed before any figure is described as a provision.
