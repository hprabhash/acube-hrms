# EPFO ECR research, 2026-12-21 (Z-28c; KL-154, KL-162; owner decisions D-10 and D-15)

Read on 2026-12-21. Tags: P read in an official EPFO text; S secondary only; K sources conflict. Nothing here is a compliance claim; the payroll adviser confirms the formats (D-10).

## Sources

- [A] EPFO, Introduction ECR 2.0: https://www.epfo.gov.in/wp-content/uploads/2026/01/Introduction_ECR2.0.pdf
- [B] EPFO, FAQs ECR 2.0: https://www.epfo.gov.in/wp-content/uploads/2026/01/FAQs_ECR2.0.pdf
- [C] EPFO, FAQ on Revamped ECR (wage month Sep 2025 onward): https://pmvbry.epfindia.gov.in/wp-content/uploads/2025/10/FAQ_OnRevampedECR.pdf (linked from https://www.epfo.gov.in/revamped-ecr/)
- [D] EPFO, User Manual Re-Engineered ECR v3.0: https://pmvbry.epfindia.gov.in/wp-content/uploads/2025/10/User-Manual-ReECR_v3.0.pdf
- Secondary: the "ECR Help File" copy on Scribd (https://www.scribd.com/document/411212314/Ecr-Help-File); Frappe HR docs (https://docs.frappe.io/hr/india-payroll/employee-provident-fund).

## 1. The arrear ECR

- **Fields, in order (P, [A]):**
  1. UAN, linked to the establishment; a member with a date of exit is allowed.
  2. Name.
  3. Arrear EPF wages.
  4. Arrear EPS wages.
  5. Arrear EDLI wages.
  6. Employee share (EPF).
  7. Employer share (EPF).
  8. Pension fund contribution.
  - Fields 3 to 8 are whole numbers.
  - The order differs from the regular file. The arrear file has the employer share before pension (EE, ER, EPS); the regular file has pension second (EE, EPS, ER). The Scribd help-file copy agrees (S).
- **Gross wages and NCP days:** the arrear file has neither (P, [B]).
- **A separate file (P, [A], [B]).** On the same ECR upload page, the file type is "Arrear", not "ECR", and the upload asks for the date of disbursement. Since the revamp there is a "file arrear return" link (P, [D]).
- **The month it is due in (P, [C] Q15):** the month the arrear is paid. For example, arrears for Jan to Mar 2025 paid with April 2025 salary are due in April 2025; interest (7Q) and damages (14B) run from then. That the portal's wage-month box means this month is an inference.
- **Separator and header line.** No official text states either. #~# with no header comes from secondary sources only (S).
- **An EPS ceiling on arrears.** No official rule was found. The Rs 15,000 caps in [A] are written for the regular file. The revamped portal flags ineligible EPS (over 15,000 for members who joined after 1 Sep 2014; age over 58 without deferred pension), but [C] Q8 and Q11 do not say whether that applies to arrear files.

## 2. Two payments in one wage month

- **Before the revamp (P, [A]):** more than one ECR a month was allowed, "declare the correct wages and NCP in all the files and part wages should not be shown".
- **From wage month Sep 2025 (P, [C], [D]):** three return types.
  - **Regular:** all active members.
  - **Supplementary:** only members not in the Regular return, after it is approved. A member already filed in a Regular or Supplementary return is not allowed in a later supplementary one.
  - **Revised:** corrects wages or contributions and overwrites what was filed. An upward revision is unrestricted; a downward one only before payment starts. An approved return cannot be cancelled.
- **Conflict (K).** [A] allowed several ECRs per member per month; the revamped rules [C] and [D] forbid it, and they govern current filings.
- **Consequence for the product (inference from the P rules).** A member paid by two runs of one month (a regular run plus an off-cycle or settlement run) is filed once, with the runs summed into one line per UAN. A member already filed is corrected by a Revised return with the combined figures.

## 3. The regular ECR 2.0 line (P, [A])

- **Fields, in order:**
  1. UAN
  2. Name
  3. Gross wages
  4. EPF wages
  5. EPS wages
  6. EDLI wages
  7. EE share
  8. EPS contribution
  9. ER share
  10. NCP days
  11. Refunds
- **Checks:**
  - EPF wages are at most the gross wages, and EPS wages at most the EPF wages.
  - EPS and EDLI wages are capped at Rs 15,000.
  - Every field is a whole number, NCP days in whole days.
- **The revamp left the .txt layout unchanged (P, [C] Q2e, Q16).**
- **Separator and header:** #~# with no header line is secondary only (S: Frappe and the Scribd copy). EPFO's 2012 error-code list was seen only as a search snippet (404).
