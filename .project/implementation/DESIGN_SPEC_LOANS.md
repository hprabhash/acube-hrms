# Loans and advances: design extract (2026-12-15, for IMP-108 onwards)

Extracted read-only from the owner's 2026-12-12 design export (`docs/reference/design-2026-12-12-project/Loans.dc.html`), which stays the visual source of truth; re-read the anchors below before building each region. Mapping (`design-2026-12-08-candidate/07-developer-handoff/screen-to-feature-mapping.csv` row 10-01): "Loans, advances & gratuity", `/loans`, all roles; candidate notes in `06-modules/loans.md`. One file holds two views chosen by role (`shared:["employee","payroll"]`): employee (default) and payroll. The page itself is titled "Loans & gratuity".

Every amount, limit, rate, tenure, threshold, date and name in the design is illustrative, not approved (candidate X-32, KNOWN-GAPS C7; business rule BR-LOAN-001 is open; gratuity defaults are BR-GRT-001 and KL-103). The script hard-codes the employee's net pay (₹1,22,280), service (5 years 4 months), basic (₹71,250) and the payroll figures; a build must take each from data or from configurable, versioned provisional defaults with their source, and label sample data. See "Illustrative constants" at the end.

## Anchors

- Page and header card L1086-1100 (`.ac-page` L1086; title/subtitle L1091-1092; actions L1094-1099; KPI strip `.hk-stats` L1100).
- Payroll view `{{isPay}}` L1101-1700: "Requests" table L1103-1400; "Active loans" table L1401-1698.
- Employee view `{{isEmp}}` L1701-1981 (`.lg-grid`): "What you can borrow" L1704-1716; "Plan a loan" L1717-1733; "Loan history" L1734-1940 (meter cell L1838, empty state L1928, footer L1932-1938); "Good to know" L1941-1944; "Your gratuity" L1947-1962; "Estimate for an exit date" L1963-1978.
- Request drawer/modal L1985-2049. The record sheet template L2050-2205 is generic and not wired on this page (no `sheetVals` call).
- CSS: tokens L14-60; KPI strip L652-657, L690; panels `.ob-panel`/`.ob-ph` L694-697; loans `lg-*` L822-902; media queries L162, L204, L385-386, L492-493, L903-904.
- Script L2289-2961: tones `TONE` L2610-2611; cells `C` L2618-2639 (`C.meter` L2630, `C.badge` L2623, `C.btn` L2637); `hk` L2640; `kpi` L2643-2645; `acts` L2646; `tableVals` L2653-2779 (footer "Showing n of N" L2766); `drawerVals` L2780-2815 (required message L2786, modal rule L2801, widths L2806); `openDrawer` L2879; `yrsBetween` L2886-2887.
- `class Component extends DCLogic` L2888-2959: header actions L2893-2895; history rows L2896-2899; `NET` L2900; product cards L2903-2907; calculator maths L2908-2917; "Good to know" L2918-2921; gratuity timeline and projection L2922-2925; nominee L2926; payroll requests data and KPIs L2928-2929; requests table L2930-2936; active loans L2937-2940; exit-date estimator L2941-2949; drawer spec, note, validation and toasts L2950-2956.

## Shared frame

Page `.ac-page` (max 1280px, padding 24px 28px 56px, 20px gap). Header card `.ig-hcard.hk-head`: h1 24/32 600 (-.01em), 13px muted subtitle, 32px buttons (primary: primary bg, 14px padding, 600; ghost: card bg, border-strong, 12px padding, 500; 15px icon). KPI strip `.hk-stats`: grid `repeat(auto-fit,minmax(180px,1fr))`, top border, cells 14px 20px with left dividers; 34px icon chip (10px radius, tone soft bg + tone fg), label, value (`num`), sub-text (muted). Tones: ok success, warn warning, err error, info info, neu surface-2/fg-2, pri primary-soft/primary. Panels `.ob-panel` 14px radius, 1px border, shadow; header `.ob-ph` 14px 18px with bottom border, h2 15px/600, p 12.5px muted. Chips `.lg-chip` 24px, 12px radius, 11.5px/600, 6px dot, `.lg-ok` success-soft/success.

- Breadcrumbs: My records › Loans & gratuity. Title "Loans & gratuity". Subtitle "Salary advances and employee loans, with a gratuity estimate based on your service." (same subtitle in the payroll view).
- Employee button: "Request advance or loan" (primary, plus) opens the request form preset to Salary advance, 3 months.
- Payroll button: "Export recovery schedule" (ghost, download); toast loading "Exporting schedule…", success "Recovery schedule ready" / "27 loans · Dec 2026 – Nov 2028" with action "Download".

## Employee KPIs (4)

| Label | Value | Sub-text | Tone | Icon |
|---|---|---|---|---|
| Advance you can take | ₹1,22,280 | One month's net pay | info | rupee |
| Personal loan limit | ₹3,00,000 | Eligible after 1 year · you qualify | pri | house |
| Outstanding | ₹0 | No loans being recovered | ok | check |
| Gratuity earned | ₹2,05,529 | 5 years 4 months of service | warn | clock |

Values are Indian-grouped rupees, no decimals.

## Layout (employee)

`.lg-grid`: two columns `minmax(0,1fr) 380px`, gap 20px, aligned to top. Left column: What you can borrow, Plan a loan, Loan history, Good to know. Right column (380px): Your gratuity, Estimate for an exit date.

## "What you can borrow"

- Panel header: h2 "What you can borrow", p "Based on your net pay of ₹1,22,280 and 5 years 4 months with ACube"; right chip "No active loans" (ok).
- `.lg-prods`: two cards side by side (gap 14px, padding 16px 18px 18px). Card `.lg-prod`: 16px padding, 12px radius, border, 14px gap.
  - Head: 36px icon chip (10px radius), name (14px/600), who (12px muted), eligibility chip on the right.
  - Limit box (surface-2, 10px radius, 12px 14px): "Up to" (11.5px muted), amount (24px/700), sub-line (12px fg-2).
  - Facts list (12.5px, key muted left, value 500 right).
  - Button `.lg-pbtn` (36px, full width, outline, plus icon), pushed to the bottom; opens the form preset to that type.
- Salary advance: icon info tone (rupee); who "For short-term needs"; chip "Eligible"; "Up to" ₹1,22,280, "One month's net pay"; facts Interest "Interest-free", Recovery "2 to 6 months", Approval "Payroll · 2 working days"; button "Request advance" (preset 3 months).
- Personal loan: icon primary tone (house); who "For larger expenses"; chip "Eligible"; ₹3,00,000, "After 1 year of service"; facts Interest "Free up to ₹20,000 · 6% a year above", Recovery "Up to 24 months", Approval "Manager, then payroll"; button "Request loan" (preset 12 months).
- Eligibility pill: the design shows only "Eligible" (success). No not-eligible, active-loan or blocked state is drawn; such states must use the kit's tones (for example warn or neu) and be recorded as project additions.

## "Plan a loan" calculator

- Panel header: h2 "Plan a loan", p "See the monthly deduction and your take-home before you apply".
- `.lg-plan`: two equal columns. Input pane `.lg-pin` (18px 20px, 20px gap, right border); output pane `.lg-pout` (surface-2, 18px 20px, 10px gap).
- Controls (labels 12.5px/500 fg-2):
  - "Type": segmented radiogroup (aria "Loan type"): "Salary advance" | "Personal loan". Switching resets amount and tenure to the type's defaults.
  - "Amount" (label left, current value 15px bold right): range slider `.lg-range` (6px track filled with primary to the thumb, 18px thumb with 2px primary border), min 5,000, step 5,000, max ₹1,20,000 (advance) or ₹3,00,000 (loan); scale "₹5,000" left and the max right (11.5px muted). Default ₹30,000 (advance) / ₹1,00,000 (loan).
  - "Recover over": four chips in a 4-column grid (aria "Tenure"), 32px, selected = primary border, primary-soft bg, primary text 600. Advance "2 months", "3 months", "4 months", "6 months"; loan "6 months", "12 months", "18 months", "24 months". Default the second chip (3 or 12 months).
- Outputs:
  - "Monthly deduction": EMI 30px/700 with " / month" (13px muted).
  - Share bar (6px, card bg with inset border): width min(100, share)%, fill c2, warning when share > 40; caption "{share}% of your monthly net pay", plus " · above the 40% guideline" when over 40.
  - Definition list (12.5px, key fg-2, value 600): "Take-home after deduction"; "Deducted" ("Dec 2026 – {Mon YYYY}"); "Interest" (amount, or "None" in success colour); "Total repaid".
  - Button (primary, 32px, centred): "Request this advance" / "Request this loan"; opens the form with type, amount and "{n} months".
- Script maths (L2908-2916), NET = 122280:
  - Interest applies only when type = Personal loan and amount > 20,000; then the whole amount is amortised at r = 0.06/12: EMI = P·r·(1+r)^n / ((1+r)^n − 1); interest = EMI·n − P. Otherwise EMI = P / n, interest 0. (The card says "Free up to ₹20,000 · 6% a year above", but the maths charges 6% on the whole amount once it exceeds ₹20,000; BR-LOAN-001 must settle which.)
  - Displayed EMI = ceil(EMI). Share = round(EMI / NET × 100). Take-home = NET − ceil(EMI). Interest and total repaid (P + interest) rounded to the rupee.
  - End month index = 11 + n − 1 from Dec 2026: month = index mod 12, year = 2026 + floor(index / 12). The first deduction is fixed at Dec 2026.
  - Defaults: advance ₹30,000 over 3 months gives ₹10,000 / month, 8%, take-home ₹1,12,280, Dec 2026 – Feb 2027, Interest None, Total ₹30,000. Loan ₹1,00,000 over 12 months gives ₹8,607 / month, 7%, take-home ₹1,13,673, Dec 2026 – Nov 2027, Interest ₹3,280, Total ₹1,03,280.

## "Loan history"

- Boxed card (10px radius), header h2 "Loan history", p "Advances and loans recovered through payroll" (no bottom border). No toolbar, search, tabs or filters; table aria "Loan history"; min width 640px (scrolls horizontally when narrower).
- Header row: surface-2, 11px/600 uppercase, .06em tracking, muted. Columns: Loan `minmax(170px,1.2fr)`; Amount 90px right; EMI 80px right; Recovered `minmax(200px,1.4fr)`; Status 84px.
- Loan cell: 2-letter lead tile ("SA" info tone, "PL" pri tone), title 600, loan number 12px muted below.
- Recovery meter (`C.meter`): top line "{paid}/{total}" (13px/600) left, period (11.5px muted) right; thin bar below filled to the recovered %, c2 (warning or error variants exist in the kit but are unused here).
- Status badge: "Closed" neu. No other statuses are drawn (active, overdue, foreclosed would need kit tones).
- Rows: Salary advance, LN-2026-031, ₹30,000, ₹10,000, 100% "3/3" "Apr – Jun 2026", Closed; Personal loan, LN-2023-112, ₹50,000, ₹4,304, 100% "12/12" "Aug 2023 – Jul 2024", Closed.
- Footer: "Showing 2 of 2" with previous/next page buttons (30px). Empty state (kit): "Nothing matches" / "Try a different filter or search." There is no "no loans yet" empty state; one must be added in the kit's style.

## "Good to know"

Panel header h2 "Good to know", p "From the ACube loan policy, section 6", link button "Read policy" (to the handbook). `.lg-faq`: 2×2 grid with dividers; each item a 32px surface-2 icon chip, title 13px/600, text 12px muted:

1. "Recovered from salary": "EMIs are deducted in each payroll run, starting the month after approval."
2. "One at a time": "You can have one advance and one loan open at once. Close one before taking another."
3. "Pay off early, no charge": "Ask payroll to settle the balance in one go from your next salary."
4. "Tax on cheap loans": "Loans above ₹20,000 at below SBI's rate are a perquisite; the interest saved is taxed."

## "Your gratuity"

- Panel header h2 "Your gratuity", p "Earned so far, as of 8 Dec 2026", chip "Eligible" (ok).
- Amount block: "₹2,05,529" (30px/700) and "15 ÷ 26 × ₹71,250 basic × 5 years" (12px muted).
- Service timeline (aria "Service milestones"): 6px bar (surface-2) filled c2 to round(5.33 / 7 × 100) = 76%; milestones as 14px circles with label (11.5px/600) and sub (10.5px muted): "Joined" "Jul 2021" at 0% (done, filled c2, left-aligned); "Eligible · 5 yrs" "Jul 2026" at 71% (done); "6 years" "Jul 2027" at 100% (open, right-aligned). A "Today" ("5 yrs 4 mo", ring style) milestone is defined but filtered out. Note the bar's scale is 7 years while the last milestone (6 years) sits at 100%.
- Projection box (surface-2, 12px radius): "If you stay on your current basic" with "+₹41,106 a year" (success, 600) on the right; four bars (120px tall, max 36px wide, value above, label below): "Today" ₹2.06L (50%, solid c2), "6 yrs" ₹2.47L (60%), "8 yrs" ₹3.29L (80%), "10 yrs" ₹4.11L (100%); future bars are a 28% c2 tint with a dashed outline. Values are lakhs to two decimals; heights are value ÷ the 10-year value.
- Nominee row (top border): 32px person icon chip, "Nominee · Lakshmi Natarajan", "Mother · 100% share · Form F on file", button "Update"; toast loading "Opening Form F…", success "Nominee form opened" / "Changes need HR approval and an e-sign."

## "Estimate for an exit date"

- Boxed card (10px radius, 18px 20px, 14px gap), aria-labelledby its h2. h2 "Estimate for an exit date"; p "Try a different exit date or basic pay."
- Segmented radiogroup (aria "Employment type"): "Permanent" | "Fixed-term".
- "Last drawn basic + DA (monthly)": number input with "₹" prefix, step 100, default 71250.
- Two columns (also on mobile): "Date of joining" (default 2021-07-12) and "Exit date" (default 2026-12-01), date inputs, 36px.
- Result box (10px radius; primary-soft bg and primary-soft-fg headline when eligible, else surface-2 and muted): headline 12px/600; amount 24px/600; formula 12px fg-2.
- Rows (13px, key muted, value 600): "Service" "{y} years {m} months"; "Counted as" "{years} years"; "Eligible from" "12 Jul 2026 (after 5 years)" or "12 Jul 2022 (after 1 year)" (success when eligible; these dates are hard-coded, not derived from the joining date).
- Folded `<details>` "How gratuity is worked out": "Permanent staff: service over six months in the final year counts as a full year. Fixed-term staff qualify after one year and are paid pro rata. Gratuity is calculated on "wages" (at least 50% of total pay under the labour codes) and capped at ₹20,00,000. This is an estimate, not a payout statement."
- Script maths (L2941-2947): service = whole months between joining and exit (one less if the exit day-of-month is before the joining day), split into years y and months m; invalid when either date is missing or exit ≤ joining.
  - Permanent: counted years = y + (m > 6 ? 1 : 0); eligible when y ≥ 5.
  - Fixed-term: counted years = y + m/12 (shown to 2 decimals, "(pro rata)"); eligible when y ≥ 1.
  - raw = round(15/26 × basic × counted years); amount = min(raw, 2,000,000), "(capped)" appended to the formula when raw exceeds the cap; shown as ₹0 when not eligible.
  - Headline: "Estimated gratuity"; or "Not yet eligible · needs {1 year | 5 years} of continuous service"; or "Check the dates" (amount "—", formula "Exit date must be after the joining date", Service "—").
  - Formula: "15 ÷ 26 × ₹{basic} × {years} year(s)" plus the suffixes above.
  - Defaults give 5 years 4 months, counted 5, ₹2,05,529.

## Request form ("Request an advance or loan")

- Four fields, so the kit renders it as a centred modal (480px, max-height 86vh, 16px radius) over a scrim, not a side drawer; Esc and the close button dismiss it.
- Title "Request an advance or loan"; sub "Reviewed by payroll, then your manager".
- Fields (labels 13px/600, inputs 38px, 8px radius, surface-2; required marked " *" in error colour):
  - "Type" * segmented: "Salary advance" | "Personal loan" (full width).
  - "Amount" * number, half width, "₹" shown as a right-hand suffix, step 1000, no placeholder.
  - "Recover over" * segmented: "2 months", "3 months", "6 months", "12 months", "24 months" (full width).
  - "Purpose" * textarea, 3 rows.
- Validation, shown only after a submit attempt, under the field in error colour with `role="alert"`, and the field border turns error:
  - empty required field: "{Label} is required." ("Type is required.", "Amount is required.", "Recover over is required.", "Purpose is required.");
  - Salary advance above ₹1,22,280: "Advances are limited to one month's net pay (₹1,22,280).";
  - Salary advance over more than 6 months: "Advances are recovered within 6 months."
  - No check is drawn for the personal-loan limit, the 1-year service rule, a minimum amount or "one at a time".
- EMI note (boxed, surface-2, info icon, spans both columns): with no amount or tenure, "Recovered in equal monthly instalments from salary, as per the loan policy."; otherwise "About ₹{ceil(amount ÷ months)} a month for {n} months, starting from the next payroll run." The note uses plain division even for an interest-bearing loan, unlike the calculator.
- Perquisite note, appended when amount > 20,000 and type is Personal loan: " Interest-free or low-interest loans above the exempt limit are a taxable perquisite: the interest you save (at SBI's rate) is added to your taxable salary."
- Footer (glass): "Cancel" (ghost) and "Submit request" (primary, check icon).
- Toasts: loading "Submitting request…" / "{type} · ₹{amount}"; success "Request submitted" / "Payroll will review it within 2 working days."
- Presets: the header button, the advance card and the default open with Salary advance, 3 months; the loan card with Personal loan, 12 months; the calculator passes its type, amount and tenure. The calculator's "4 months" and "18 months" have no matching option here, so no option shows as selected (a design gap).

## Payroll view

- KPIs (`kpi()`, tone derived from the text): "Active loans" "27" "Being recovered through payroll" (pri, chart icon); "Outstanding" "₹18,42,000" "Principal yet to be recovered" (info); "Recovered · Nov" "₹1,09,600" "Deducted in the November run" (info); "Pending requests" "{count of undecided}" "Awaiting payroll approval" (warn, clock).
- Table "Requests" (aria "Loan requests", min 860px): toolbar h2, search (placeholder "Search", 250px), Sort, table/card view toggle; no tabs, filters or grouping. Columns: Employee `minmax(200px,2fr)` (avatar, name, purpose as sub-text); Type 130px; Amount 110px right; Tenure 100px; EMI 90px right; action 170px right with "Approve" (aria "Approve loan for {name}"). After approval the cell shows badge "Approved" (ok); the code maps any other decision to err, but no Reject action is drawn. Approve toasts: loading "Approving {type in lower case}…" / "{name} · {amount}"; success "Loan approved" / "First EMI of {EMI} will be deducted in the December run." with "Undo". Footer "Showing 3 of 3".
  - Rows: Arjun Subramanian, Personal loan, ₹1,20,000, 24 months, ₹5,000, "Home repairs"; Ravi Shankar, Salary advance, ₹10,000, 2 months, ₹5,000, "Relocation to Coimbatore"; Nithya Raman, Salary advance, ₹25,000, 3 months, ₹8,334, "Medical expense".
- Table "Active loans" (min 820px, search "Search loans"): Employee `minmax(200px,2fr)`; Type 130px; Principal 110px right; Outstanding 120px right (600); EMI 90px right; Ends 90px. No row actions. Footer "Showing 4 of 27".
  - Rows: Arjun Subramanian, Personal loan, ₹1,20,000, ₹95,000, ₹5,000, Mar 2028; Sneha Pillai, Personal loan, ₹60,000, ₹36,000, ₹3,000, Dec 2027; Anitha Joseph, Vehicle loan, ₹3,00,000, ₹2,10,000, ₹12,500, May 2028; Suresh Babu, Salary advance, ₹20,000, ₹10,000, ₹10,000, Dec 2026.
- Not drawn: a per-loan recovery schedule, foreclosure or early settlement, reject with reason, manager approval step, row detail sheet. The only schedule surface is the header "Export recovery schedule" toast.

## Responsive behaviour

- ≤1180px: `.lg-grid` becomes one column (the gratuity column moves below the loans column).
- ≤1100px: card view of tables (if chosen) is 2 columns; ≤640px 1 column.
- ≤900px: app shell switches to stacked layout (sidebar on top, sticky offsets change); table footer adjustments.
- ≤760px: product cards, the calculator's two panes and "Good to know" become one column; the calculator input pane swaps its right border for a bottom border; FAQ dividers re-flow.
- ≤720px: table toolbar search goes full width and tab segment loses its margin; selection bar buttons become icons.
- KPI strip reflows itself (`auto-fit`, min 180px). The history table keeps a 640px minimum and scrolls sideways. The estimator's two date fields stay side by side at every width.
- `prefers-reduced-motion`: animations and transitions off.

## Illustrative constants (illustrative, not approved; BR-LOAN-001 open, gratuity BR-GRT-001)

- Net pay NET ₹1,22,280; service 5 years 4 months; joining 12 Jul 2021; basic ₹71,250; "as of 8 Dec 2026"; first deduction Dec 2026.
- Salary advance: limit one month's net pay (₹1,22,280); interest-free; recovery 2 to 6 months (calculator chips 2/3/4/6, default 3; form options 2/3/6/12/24); approval "Payroll · 2 working days"; calculator max ₹1,20,000, min ₹5,000, step ₹5,000, default ₹30,000.
- Personal loan: limit ₹3,00,000; after 1 year of service; interest-free up to ₹20,000, 6% a year above (maths: 6% on the whole principal when above ₹20,000, monthly reducing-balance EMI); up to 24 months (chips 6/12/18/24, default 12); default amount ₹1,00,000; approval "Manager, then payroll".
- EMI share guideline 40% of net pay (warning above).
- Perquisite threshold ₹20,000, benchmark "SBI's rate".
- One advance and one loan open at once; early payoff free.
- Gratuity: 15/26 × monthly basic + DA × years; permanent 5 years, over 6 months in the final year rounds up; fixed-term 1 year, pro rata; ceiling ₹20,00,000; wages at least 50% of total pay; projection points 6, 8, 10 years; timeline scale 7 years.
- Payroll figures: 27 active loans, ₹18,42,000 outstanding, ₹1,09,600 recovered in November, schedule "Dec 2026 – Nov 2028", review "within 2 working days".
- Names (Lakshmi Natarajan as nominee, request and loan employees) are fictional sample data.

## Conflicts and gaps

- Candidate `06-modules/loans.md` vs the HTML:
  - Approval order: candidate "managers and payroll (approve)"; the loan card says "Manager, then payroll", the form sub says "Reviewed by payroll, then your manager", and the payroll view approves alone with no manager step. Needs one rule (BR-LOAN-001).
  - Candidate lists foreclosure and a recovery schedule feeding the payroll run's "Loan" line; the HTML draws neither (only an export toast and the "Pay off early" note).
  - Candidate calls the calculator row "months deducted"; the HTML label is "Deducted" with a month range.
  - Candidate says screens must label sample data (X-32); the HTML has no sample-data label. X-32 wins.
  - Candidate's interest wording "interest-free up to ₹20,000 then 6% p.a." matches the card text but not the script, which charges the whole principal.
- Inside the HTML: calculator advance max ₹1,20,000 vs limit ₹1,22,280; form tenure options differ from the calculator chips; the form EMI ignores interest; Arjun's ₹1,20,000 over 24 months at ₹5,000 is interest-free, against the 6% rule; "Vehicle loan" appears in active loans but is not an employee product; the gratuity "Eligible from" dates are fixed text.
- Against project defaults: BR-GRT-001's recorded provisional default counts 4 years and 240 days at settlement; the design uses a plain 5-year check (`y ≥ 5`). Follow the recorded default and the engine, and record the conflict (IMP-074).
- Not determinable from the file: not-eligible and active-loan states of the product cards and KPIs; a no-history empty state; request statuses on the employee side (pending, rejected, cancelled); reject flow and reasons; how a loan in recovery appears in "Loan history" (only closed loans are drawn).
