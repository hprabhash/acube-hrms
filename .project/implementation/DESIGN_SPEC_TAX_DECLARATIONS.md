# Tax declarations: design extract (2026-12-15, for IMP-105 onwards)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/`), which stays the visual source of truth; re-read the anchors below before building each screen. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv`): 09-01 employee declaration = `Payslips.dc.html` tab "decl" (`/me/payroll?tab=decl`); 09-02 payroll list = `Declarations.dc.html` (`/payroll/declarations`); 09-03 proof verification = `ProofVerification.dc.html` (`/payroll/proofs`); 09-04 employee proofs = `Payslips.dc.html` tab "proof".

The designs show no autosave indicator and no draft, submitted, locked or window-closed states; those are this project's additions (TAX-001, TAX-003) and must use the existing kit's patterns. Figures in the designs (214 employees, 15 Jan deadline, sidebar badges) are illustrative.

## Anchors

- `Declarations.dc.html`: header L1002-1016; screen logic L2219-2246 (`class Component extends DCLogic`); tones L1943.
- `ProofVerification.dc.html`: title L1030; logic L2241-2269.
- `Payslips.dc.html`: CSS L822-960; decl tab markup L1373-1488; proof tab L1489-1513; logic L2515-2670; tax maths `calc()` L2524.

## Shared frame

Page `.ac-page` (max 1280px, padding 24px 28px 56px, 20px gap); header card with h1 24/32 600, 13px muted subtitle, 32px buttons (primary and ghost); KPI strip `.hk-stats` (icon chip, label, value, sub-text). Tones: ok success, warn warning, err error, info info, neu surface-2/fg-2, pri primary-soft. Cards 10px radius, 1px border, shadow, 15px/600 h2. Tables: sticky bar with status tabs, search and is/is-not filter chips; row detail in a 480px right sheet with prev/next "n of N", Esc, Alt+Up/Down.

## 09-02 Payroll list: "Tax declarations"

- Breadcrumbs Payroll › Tax declarations. Subtitle "Tax Year 2026–27 investment declarations and proofs. Verified amounts feed TDS from the next payroll run."
- Buttons: "Remind pending" (ghost, send) and "Export for TDS" (primary, download).
- KPIs: Employees ("On payroll this financial year"); New regime ("No proofs needed for most"); Old regime ("Proofs required"); Awaiting review ("Proofs submitted, not yet verified", warning); Proof deadline ("After this, unverified amounts are ignored").
- Table "Declarations" (min 1000px; search "Search employees"); tabs All | Awaiting review | Needs more proof | Verified | Not submitted; filter Regime (New/Old). Columns: Employee minmax(220px,2fr) (avatar, name, code); Regime 90px; Declared 120px right ("—" when none); Proofs 90px right ("3 / 4"); Status 150px badge; Updated 90px ("29 Nov"); action 100px ("Review" only for Awaiting review and Needs more proof).
- Status badges: Not needed neu; Awaiting review warn; Verified ok; Needs more proof err; Not submitted neu.
- Review drawer "Review declaration · {name}", sub "{code} · old regime · {x / y} proofs uploaded"; fields: Proofs toggles per item; "Verified amount" (₹, required); "Decision" Verify / Ask for more proof / Reject; "Comment to employee" (hint "Required when asking for more proof or rejecting"; error "Tell the employee what's missing."). Button "Save decision". Toasts: "Declaration verified" / "TDS will use ₹{amt} from the December run."; else "Sent back to {name}" / "They've been notified with your comment."

## 09-03 Proof verification

- Subtitle "Investment proofs for Tax Year 2026–27. Verify the amount each document supports so TDS is right from January." Buttons "Send reminders" (ghost) and "Push to payroll" (primary).
- KPIs: Awaiting review ("Oldest n days", warning); Verified ("Of N employees: n%"); Needs info / rejected ("Employee notified"); Window closes ("n days left").
- Table "Proofs" (min 1080px; search "Search employee or section"); tabs To review | Done | All; filters Section, Branch, Status. Columns: Employee minmax(190px,1.3fr) (branch sub-text); Section minmax(170px,1.2fr) (documents sub-text); Declared 110px; Proof 110px ("Less than declared" when lower); Verified 110px ("—"); Status 120px; action 90px "Review".
- States: Under review info; Verified ok; Needs info warn; Rejected err. A partial verification is Verified with the lower amount.
- Sheet: actions "Ask for info", "Reject", "Verify ₹{min(proof, declared)}" (primary); when verified only "Undo". Tabs "Proof" (warning "Proof is lower than declared" / "Verify the proof amount; TDS from January will use it. Difference ₹X."; Amounts: Declared, Proof submitted, Eligible limit, Verified ("Not yet"); Documents: Uploaded, File, Self-attested) and "Document" (preview, Download).

## 09-01 Employee declaration (Payslips "Declaration" tab)

- Page "Payroll" (My records › Payroll), subtitle "Payslips, salary, income tax and salary advances for Tax Year 2026–27."; tabs Overview, Payslips, Salary, YTD, Declaration, Proofs, Tax statement, Form 16, Advance.
- Top row `.pgrid2` (two columns, one below 760px):
  - Card "Tax regime" (note "Estimated tax for the year"): radiogroup of two cards, each with radio dot, label, the year's net tax (22px/700) and sub-text: "Old regime" "With HRA, 80C and other deductions"; "New regime" "Lower slab rates, ₹75,000 standard deduction"; the cheaper has a "Lower tax" chip (success). Selected: ring border, primary-soft gradient, 3px outer ring. Note: "The {new|old} regime saves you ₹X this year based on what you've declared." or "Both regimes come to the same tax." Button "Save regime" (disabled when unchanged); toast "{New|Old} regime saved" / "TDS from December onwards will be ₹X a month."
  - Card "PF contribution" (Fixed ₹1,800 / 12% of basic; "Save PF option"): voluntary PF, a separate unit.
- New-regime banner (info): "**You're on the new regime.** These declarations don't reduce your TDS. Fill them in anyway to compare, or if you plan to switch to the old regime."
- Main card "Investment declaration · Form 124 · Tax Year 2026–27", sub "Last saved {date}. Proofs are due by {date}." Left stepper 250px (`--surface-2`; horizontal scroll below 1100px, steps min 180px): 1 "80C investments" ("₹X of ₹1,50,000"); 2 "Other deductions" ("80DD, 80DDB, 80E, 80G"); 3 "House rent" ("₹X a month" / "Not declared"); 4 "Home loan" ("₹X a year" / "Not declared"); 5 "Other income" ("Interest, rent, other"); 6 "Previous employer" ("Added" / "Not applicable").
- 80C: "Section 80C investments" / "Combined limit of ₹1,50,000 a year. Provident Fund is counted automatically."; meter "Used ₹X of ₹1,50,000" (c2, warning when over), note "₹X more can be claimed" / "Limit reached. Extra amounts won't reduce tax."; two-column rows (22px number, label, 156px ₹ input, placeholder "0", 36px): Provident Fund (read-only, lock, "Deducted from your salary"); 5-year fixed deposit in a scheduled bank; Children's tuition fees ("Up to 2 children"); NSC; NSS; Post Office savings scheme; Infrastructure bonds; Interest on NSC reinvested; Life insurance premium; Mutual funds (ELSS); NHB scheme; Principal repayment on housing loan; PPF; 80CCC · Contribution to pension fund.
- Other deductions: "Other deductions · Chapter VI-A" / "Medical, education loan and donations. Enter the amount you expect to pay this tax year."; rows (64px code, label, 200px input): 80DD (up to ₹1,00,000), 80DDB (up to ₹40,000), 80E (no upper limit), 80G ("Only 50% of the declared amount is considered · up to ₹1,00,000"). No 80D row in the form.
- House rent: "House rent (HRA)" / "Claim HRA exemption for the rent you pay. Only applies under the old regime."; split form + 320px aside; "Monthly rent paid" with the landlord-PAN helper (above ₹1,00,000 a year); "City of residence" Metro ("Chennai, Mumbai, Delhi, Kolkata · 50% of basic") / Other ("Includes Bengaluru, Coimbatore · 40% of basic"); "Landlord name". Aside "HRA exemption · old regime": HRA received; Rent paid − 10% of basic; 50%/40% of basic; "Exempt (lowest of the three)".
- Home loan: "Interest on housing loan (yearly)" ("Section 24(b) · up to ₹2,00,000 for a self-occupied home"); "Lender".
- Other income: savings interest (80TTA up to ₹10,000 old regime); FD interest; rental income ("After 30% standard deduction"); any other income; total row.
- Previous employer: switch "I worked for another employer earlier in Tax Year 2026–27"; fields income after exemptions, PF, PT, tax deducted.
- Sticky footer (glass, blur, bottom 12px): "Total declared ₹X · Estimated tax ₹Y ({regime})"; Previous / Next / "Save declaration"; toast "Declaration saved" / "Projected tax ₹X ({regime}). Upload proofs by {date}."
- Below 700px: one column, label + 140px input, number/code columns hidden.

## 09-04 Employee proofs (Payslips "Proofs" tab)

Progress ring "{done}/{req}", kicker "Proof window closes {date} · n days left", h2 "Upload proofs for what you declared"; cards per declared section with status pill (Not submitted warn, Under review info, Verified ok, Not declared neu), Declared / Verified, "Proof amount", "Upload PDF" (up to 10 MB), "Submit proof". Needs private object storage (TAX-002); not built until uploads exist.
