# Statutory research: salary TDS without PAN, and professional tax (2026-12-14)

Status: research only. No compliance is claimed. Values stay provisional until the owner approves them (AGENTS.md).

Done by a delegated research agent on 2026-12-14, for wages paid in tax year 2026-27. It checks the defaults in IMP-096 and IMP-097 and the professional-tax (PT) table in `PAYROLL_STATUTORY_SOURCES.md` section 4.

Access notes:
- Automated fetches of incometaxindia.gov.in return 403. Its section and rule pages were read in a real browser session, which redirected to `wm.incometaxindia.gov.in`.
- indiacode.nic.in returned 504 or empty files.
- wbprofessiontax.gov.in did not load.
- The Karnataka PT site (pt.kar.nic.in) does not resolve.
- mptax.mp.gov.in failed its TLS certificate check.

Status words used in the tables:
- **Verified:** read on an official government host.
- **Primary text, unofficial host:** a Gazette or Act text read on a non-government site.
- **Secondary only:** vendor, blog or news sources only.
- **Not found:** no source located.

## Summary: differences from the implemented defaults

1. **The successor section is now read: Income-tax Act, 2025, s.397(2).** The Act came into force on 1 April 2026 (s.1(3), read). Under s.397(2)(b)(i), a payee who does not furnish a valid PAN has tax deducted at the highest of:
   - the rate in the relevant provision;
   - the rate or rates in force;
   - 20% (5% only for two s.393 items that are not salary).

   The product's 20% rule matches this text. Update `NoPANRules`, which cites "s.397, secondary, not read".
2. **Nothing below the taxable limit, and no cess at 20%: no current source.** These two points come only from CBDT Circular 08/2013 under the 1961 Act. s.397(2) has no salary carve-out. No CBDT salary-TDS circular for tax year 2026-27 under s.392 was found. The 2025 Act's FAQ on s.397 (incometaxindia) would not render as text. Both points remain provisional, and the source should say "1961-Act circular, not re-issued under the 2025 Act (not found)".
3. **The product has no way to accept Aadhaar instead of a PAN.** Under s.262(7) of the 2025 Act:
   - a person with no PAN may quote their Aadhaar number instead, and is then allotted a PAN (s.262(7)(a));
   - a PAN holder who has intimated their Aadhaar may quote it instead of the PAN (s.262(7)(b)).

   The product treats an employee who gives only an Aadhaar number as having no PAN, which may over-deduct. The owner should decide how to handle this.
4. **Inoperative PAN: the product matches the rules.** Rule 162(3)(c) of the Income-tax Rules (read on incometaxindia) says that while a PAN is inoperative under s.262(6), tax is deducted at the higher rate under s.397(2). Under s.262(12), some persons or States can be notified as exempt from the Aadhaar duty. No 2025-Act notification of such exemptions was found.
5. **Maharashtra: the exemptions in s.27A are not implemented.** The Act exempts:
   - members of the armed forces;
   - badli workers in the textile industry;
   - persons with a benchmark disability under the RPwD Act 2016, and parents or guardians of a child with one (certificate required, from 1 April 2023);
   - women working only as Mahila Pradhan Kshetriya Bachat Yojana agents;
   - persons aged 65 or over;
   - armed members of the CRPF and the BSF serving in the State.

   The product applies PT to everyone.
6. **Maharashtra: the women's table itself is correct.** It is nil up to ₹25,000 a month; above that ₹200 a month and ₹300 in February, from 1 April 2023. It was set by Mah. Act 19 of 2023 (Bill XIII of 2023). The Act's entry covers only "men" and "women". The product sends gender "other" and "not recorded" to the men's table. That is a product choice, not a rule in the Act, and should be recorded as an owner decision.
7. **Karnataka: no exemption for people aged 65 or over.** The Act exempts persons who have reached 65 (s.3(2) proviso), but the product does not. The rate is correct: ₹200 a month and ₹300 in February from 1 April 2025 (Act 33 of 2025), for monthly salary of ₹25,000 and above. Karnataka Act 22 of 2026 changes only returns, not rates. There is no women's slab.
8. **Telangana: no disability exemption.** The official First Schedule confirms the product's slabs. Entry 39 exempts physically handicapped persons with 40% or more disability, which the product does not.
9. **Odisha has repealed PT from 1 April 2026.** The repeal is by the Odisha PT (Repeal) Act, 2026, Gazette No. 4793, 23 Oct 2026, which replaces Ordinance 02 of 2026. Odisha is not configured in the product. It must not be added with the old slabs.
10. **West Bengal: new slabs from 1 October 2026.** West Bengal is not configured. The schedule was replaced, from 1 Oct 2026:
    - nil up to ₹20,000 a month;
    - ₹100 above ₹20,000 up to ₹30,000;
    - ₹140 above ₹30,000 up to ₹50,000;
    - ₹170 above ₹50,000 up to ₹1,00,000;
    - ₹208 above ₹1,00,000.

    The legal basis (WB Finance Act 2026, new s.3(2A)) was read in the official Gazette. The schedule text itself was not read on an official host, and the notification number conflicts between 1407-F.T. (18 Aug 2026) and 1607-F.T. (16 Sep 2026). There is no women's slab.
11. **Gujarat: verified, not configured.** Nil up to ₹12,000 a month, ₹200 above, from 1 April 2022. There is no women's slab. Explanation II reduces the tax proportionately when a person stops being a salary earner before the month ends. The product prorates no PT.
12. **Tamil Nadu (Greater Chennai): matches the product.** The half-yearly table from II/2024-25 is confirmed on the official GCC page. Its top band reads "Above 75,001", which matches the product. There is no women's slab. The tag can move from "conflict" to "verified".

No state other than Maharashtra was found with a gender-based PT slab in a primary source.

## 1. Salary TDS without a valid PAN

| Jurisdiction | Rule | Amounts | Effective | Applies to | Exceptions | URL | Access | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| India | Income-tax Act, 2025 (Act 30 of 2025) replaces the 1961 Act | — | 1 Apr 2026 (s.1(3)) | All | "Save as otherwise provided" | https://www.incometaxindia.gov.in/w/section-1-1 | Read in browser | Verified |
| India | s.392(1): salary TDS at the average rate of income-tax on estimated salary income, at the rates in force for the tax year | — | 1 Apr 2026 | Employers | — | https://www.incometaxindia.gov.in/w/section-392-6 | Read in browser | Verified |
| India | s.397(2)(a): every payee must furnish a **valid** PAN to the deductor. s.397(2)(b)(i): if not, deduct at the higher of (A) the rate in the provision, (B) the rates in force, or (C) 5% for s.393(1) Table Sl. 8(ii) or 8(v), else 20% | 20% for salary | 1 Apr 2026 | All payees, salary included (no salary exclusion in the text) | s.397(2)(c): certain non-residents (long-term bond interest; prescribed payments). s.397(2)(e): rent cap. The 1961 Act's s.206AA and 206CC are merged here | https://www.incometaxindia.gov.in/w/section-397-6 | Read in browser | Verified |
| India | Finance Bill 2026 cl.75 changes only s.397(1)(c) (TAN), from 1 Oct 2026. It does not change s.397(2) | — | 1 Oct 2026 | — | — | https://egazette.gov.in/WriteReadData/2026/269757.pdf | Downloaded and searched | Verified (Bill text) |
| India | Nothing deducted below the taxable limit; 20% compared with the average rate; no cess at 20% | — | Circular for FY 2013-14 | Salary | — | CBDT Circular 08/2013 para 4.8.1 (read for IMP-096) | Not re-read | 1961 Act only. No 2025-Act circular found |
| India | s.262(6): a PAN holder eligible for Aadhaar must intimate it. If not, the PAN is made inoperative. s.262(12): persons or States can be notified as exempt | — | 1 Apr 2026 | PAN holders eligible for Aadhaar | Notified classes or States (no notification found) | https://www.incometaxindia.gov.in/w/section-262-74 | Read in browser | Verified |
| India | s.262(7): Aadhaar may be quoted instead of PAN, (a) by a person without a PAN, (b) by a PAN holder who has intimated Aadhaar | — | 1 Apr 2026 | Payees | — | as above | Read in browser | Verified |
| India | Rule 162(3)(c): while the PAN is inoperative, TDS is at the higher rate under s.397(2). Rule 162(2): the PAN becomes operative within 30 days of intimating Aadhaar after paying the fee | — | From commencement of the rule | Holders of an inoperative PAN | — | https://www.incometaxindia.gov.in/w/rule-162-1 | Read in browser | Verified (the Rules' notification date was not read) |
| India | FAQ on the higher rate of TDS under s.397 | — | — | — | — | https://www.incometaxindia.gov.in/documents/d/guest/faqs-on-higher-rate-of-tds-under-section-397 | 403 by fetch; blank in browser; search snippet only | Not read |

## 2. Professional tax: states the product configures

| State | Rule (monthly salary unless stated) | Effective | Applies to | Exceptions | URL | Access | Status | Product |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Maharashtra, men | ≤ ₹7,500 nil; ₹7,501–10,000 ₹175; > ₹10,000 ₹200, ₹300 in February | 1 Apr 2023 (same values from 1 Jul 2014) | Men | s.27A (below) | https://www.mahagst.gov.in/public/uploads/mvatservices/1761635767Rate%20Schedules%20under%20the%20Professions%20Tax%20Act,%201975%201.pdf | Downloaded and read | Verified | Matches |
| Maharashtra, women | ≤ ₹25,000 nil; > ₹25,000 ₹200, ₹300 in February. From 1 Apr 2015 to 31 Mar 2023: nil up to ₹10,000 | 1 Apr 2023 | Women | s.27A | as above; Bill XIII of 2023: https://prsindia.org/files/bills_acts/bills_states/maharashtra/2023/Bill13of2023MH.pdf (enacted as Mah. 19 of 2023, per the Act's footnote) | Downloaded and read | Verified (schedule); bill is primary text on an unofficial host | Matches |
| Maharashtra | s.27A exemptions: armed forces (Army, Air Force, Navy, including auxiliary forces and reservists); textile badli workers; benchmark disability (RPwD Act 2016) or parent or guardian of a child with one, with certificate; women working only as Mahila Pradhan agents; age 65 and above; armed CRPF and BSF members serving in the State | Disability clause from 1 Apr 2023 | As listed | — | https://www.mahagst.gov.in/public/uploads/mvatservices/1760346808Maharashtra%20Profession%20Tax%20Act%201975.pdf | Downloaded and read | Verified | **Not implemented** |
| Karnataka | ₹25,000 and above: ₹200 a month, ₹300 in February; below ₹25,000 nil. No sex distinction | 1 Apr 2025 (Act 33 of 2025, Gazette 15 Apr 2025) | All salary earners | s.3(2) proviso: age 65 and above. s.29: State may exempt by notification (none found) | Act 33/2025: https://taxguru.in/wp-content/uploads/2025/04/Karnataka-PT-Amendment-Act-2025_compressed-1-4.pdf; consolidated Act with amendments to 22 of 2026: https://prsindia.org/files/bills_acts/acts_states/karnataka/1976/1976KR35.pdf | Downloaded and read | Primary text, unofficial host | Rate matches; **65+ exemption not implemented** |
| Karnataka | Act 22 of 2026 (Gazette 27 Mar 2026): paying the tax counts as filing the return; returns only | 1 Apr 2026 | — | — | as above | Read | Primary text, unofficial host | No effect |
| Telangana | ≤ ₹15,000 nil; ₹15,001–20,000 ₹150; > ₹20,000 ₹200. No sex distinction | "As amended upto date"; no date shown | All | Entry 39: physically handicapped persons with 40% or more disability (and other listed classes) | https://tgct.gov.in/tgportal/AllActs/APPT/APPTSchedule.aspx | Read in browser | Verified | Slabs match; **disability exemption not implemented** |
| Tamil Nadu, Greater Chennai | Half-yearly "average half-yearly income": ≤ ₹21,000 nil; ₹21,001–30,000 ₹180; ₹30,001–45,000 ₹425; ₹45,001–60,000 ₹930; ₹60,001–75,000 ₹1,025; above ₹75,001 ₹1,250. No sex distinction | II/2024-25 (1 Oct 2024) | All in GCC limits | Not stated on the page | https://chennaicorporation.gov.in/gcc/department/revenue/ | Read in browser | Verified | Matches (the conflict tag can be cleared) |

## 3. Professional tax: states not configured

| State | Rule | Effective | Exceptions or notes | URL | Access | Status |
| --- | --- | --- | --- | --- | --- | --- |
| Gujarat | ≤ ₹12,000 nil; > ₹12,000 ₹200 a month. Same for government and other employees. No sex distinction. Explanation II: proportionate when service ends mid-month | 1 Apr 2022 (page updated 27 Jun 2024) | Covers areas where the State Government is the designated authority; municipal corporations collect in their own areas. Exemptions in the Act not read: the PRS copy is a scan with no text, and indiacode returned 504 | https://commercialtax.gujarat.gov.in/vatwebsite/download/schedule/Rate_of_Profession_Tax.pdf | Downloaded and read | Verified (schedule) |
| West Bengal | Finance Act 2026 (WB Act XIII of 2026) adds s.3(2A), which lets the State set rates in the Schedule by notification | Gazette 7 Aug 2026 | — | https://comtax.wb.gov.in/GST/GST_Acts_Rules/756L_20260820.pdf | Downloaded and read | Verified |
| West Bengal | New Schedule Part A Sl. 1: ≤ ₹20,000 nil; > ₹20,000–30,000 ₹100; > ₹30,000–50,000 ₹140; > ₹50,000–1,00,000 ₹170; > ₹1,00,000 ₹208 a month. Part B nil: section 26 exemptions (notifications 941-F.T. of 1981 and 368-F.T. of 2013) and BSF on active duty. No women's slab | 1 Oct 2026 | Notification number conflicts: 1407-F.T. (18 Aug 2026) on wbxpress, 1607-F.T. (16 Sep 2026) per TeamLease | https://wbxpress.com/schedule-rates-tax-professions-trades-callings-employments-2026/ | Fetched and read | Primary text, unofficial host |
| Odisha | PT Act 2000 repealed | Deemed from 1 Apr 2026 (Repeal Act assented 15 Oct 2026, Gazette No. 4793, 23 Oct 2026; replaces Ordinance 02 of 2026 of 21 Apr 2026) | odishatax.gov.in still shows the old annual slabs | https://finance.odisha.gov.in/sites/default/files/2026-11/PT%20Repeal%20Act%202026.pdf | Downloaded and read | Verified |
| Assam | ≤ ₹10,000 nil; > ₹10,000 to < ₹15,000 ₹150; ₹15,000 to < ₹25,000 ₹180; ₹25,000 and above ₹208 a month | 15 Oct 2014 (page last updated 10 Apr 2018) | Cultural, literary or sports pensioners; no women's slab on the page. The page may be stale (a 2025 notification is listed elsewhere on the site but was not read) | https://tax.assam.gov.in/content/professional_tax.html | Fetched and read | Verified (possibly stale) |
| Andhra Pradesh | ≤ ₹15,000 nil; ₹15,001–20,000 ₹150; > ₹20,000 ₹200 | — | The official portal pages read have no schedule | apct.gov.in and myprofessiontax.apct.gov.in (no schedule) | Search results | Secondary only |
| Kerala | Half-yearly, by local body; revised from 1 Oct 2024 (G.O. 1149/2024/LSGD reported): < ₹12,000 nil; ₹12,000–17,999 ₹320; ₹18,000–29,999 ₹450; ₹30,000–44,999 ₹600; ₹45,000–59,999 ₹750; up to ₹1,250 at the top | 1 Oct 2024 (reported) | — | — | Search results | Secondary only |
| Madhya Pradesh | Yearly: ≤ ₹2,25,000 nil; to ₹3,00,000 ₹1,500; to ₹4,00,000 ₹2,000; above ₹2,500 (monthly ₹125 / ₹167 / ₹208, with the 12th month higher) | 1 Apr 2018 (reported) | — | mptax.mp.gov.in (TLS failure) | Search results | Secondary only |
| Any other state | Gender-based slab | — | None found in a primary source; one secondary search found none either | — | Search results | Not found |

## Gaps

1. **The 2025-Act rules on nothing below the limit and no cess at 20%.** No CBDT salary-TDS circular for tax year 2026-27 was found, and the s.397 FAQ was not readable. Both points still rest on Circular 08/2013 under the 1961 Act.
2. **The Income-tax Rules, 2026 notification.** Rule 162's date of commencement and the official Gazette of the Rules were not read. Nor was any s.262(12) notification on who is exempt from linking Aadhaar.
3. **West Bengal.** The 2026 Schedule was not read on an official host. The notification number conflicts (1407-F.T. or 1607-F.T.). The section 26 exemption notifications (941-F.T. of 1981, 368-F.T. of 2013) were not read.
4. **Karnataka and Maharashtra Gazettes.** Karnataka's Acts were read only on PRS and taxguru, as the official Karnataka sites were unreachable. The Maharashtra Act 19 of 2023 Gazette was not read; the bill and the MahaGST schedule were.
5. **Gujarat exemptions** under the 1976 Act were not read (scanned copy; indiacode 504).
6. **Tamil Nadu.** The exemptions under the TN Urban Local Bodies Act s.117-B and the Rules, 2023 were not read. No other local body's table was checked.
7. **Andhra Pradesh, Kerala and Madhya Pradesh:** secondary only.
8. **Assam:** the official page may be stale (last updated 2018).
9. **Gender "other".** The Maharashtra Act names only men and women. Which table applies to a person recorded as "other" or not recorded is an owner decision, not a rule found.
10. **Exemptions in general.** Exemptions by disability, age, armed forces and similar classes exist in Maharashtra, Karnataka (65+), Telangana (40% disability) and West Bengal (section 26, BSF). The product has no fields for them.
