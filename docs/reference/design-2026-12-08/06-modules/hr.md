# HR and employee management

**Who:** HR (full), people managers (own team, read), payroll (read). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-01_hr-dashboard.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-02_employee-directory-table.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-03_employee-directory-preview-sheet.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-04_onboarding-pipeline.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-05_exits-full-and-final-settlement.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-06_appraisal-cycle-hr.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-07_announcements.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/03-08_holiday-calendar-hr-editor.png`

## HR dashboard
KPIs (headcount, joiners, attrition, open positions), attendance today, leave overview, department distribution, pending HR approvals, branch statistics.

## Employee directory

- The standard data table (see component spec §9). Status tabs: All · Active · Probation · On notice · Exited.
- Filters: department, branch, grade, status, manager. Group by: department, branch, manager.
- **Card view:** 3 per row, with avatar, name, role, department, branch, tenure and an edge-to-edge divider.
- **Bulk actions:** Send announcement, Export, Change manager, Copy names.
- **Preview sheet** (compact): avatar, name, status, meta; actions (View profile, Message, More); tabs Overview / Job / Documents. Footer has previous/next employee names.

## Onboarding

**HR view** — Page header card (component spec §27) with tabs **HR pipeline · New joiner view**:
- **Stats card:** joining in December, documents pending, IT setups due, average time to ready.
- **Joining calendar:** the next joiners by date (date tile, name, role, branch, progress).
- **Needs attention** list: overdue checklist items with a one-click action (Nudge, Open).
- **Pipeline board** by stage: Offer accepted → Documents → IT setup → Joined this week. This is an HR pipeline, not project management. Each card shows avatar, role, joining date and progress (x of 13). The sheet shows the checklist.
- **Checklist items:** documents (handbook 2.2); bank account and PAN; UAN; **PF Form 11 declaration**; **nominations (PF, gratuity, insurance)**; **tax regime choice**; **previous employer salary this year**; emergency contact; IT assets; buddy.
- **Add new joiner** drawer: name, email, **position (designation · grade)**, **annual CTC with live hint** ("Template: Standard · salaried · range ₹16L – ₹24L · outside range, needs CFO approval"), joining date, branch, manager.

**New joiner's view** (unchanged): the same checklist from the employee's side.

## Exits & full-and-final

- **Table:** employee, separation type (resignation, termination, retirement, end of contract, absconding, medical, death), last working day, notice, clearance progress (4 teams), **fit to rehire**, F&F status.
- **Sheet tabs:**
  - **Clearance:** IT, Admin, Finance, Manager.
  - **Exit interview:** date, notes, rehire Yes/No/Review.
  - **Full & final:** salary for days worked, notice pay or shortfall recovery, advance recovery, gratuity, TDS, net payable.
- **Gratuity:** 15/26 × last basic × years. Fixed-term employees qualify after 1 year, pro rata (labour codes). Permanent employees qualify after 5 years.
- Leave encashment is **not offered** (handbook 7.11). Show it as "Not offered", never as ₹0.
- Letters: relieving and experience (Payroll settings › Templates).

## Appraisal cycle (HR)

- **Cycle header card** with a **stepper that runs edge to edge** inside the card: Goal setting → Self-review → Manager review → Calibration → Released. Each segment shows a node, the step name, its due date and a state (Done / In progress / Upcoming), over a progress track.
- Stats: eligible, self-reviews, manager reviews, days to letters. HR tabs **Overview · Departments · Calibration & increments**:
  - **Overview:** completion funnel, rating distribution, "Nudge" for overdue reviewers, guide for managers ("Edit guide").
  - **Departments:** progress per department, boxed table.
  - **Calibration & increments:** distribution vs guide, increment budget.
- Employees see self-assessment (01-09); managers see Team appraisals (05-02) with the table in a card.

## Announcements
List with audience (branch/department), pin, schedule, read counts; compose drawer.

## Holiday calendar (HR editor)
- Year selector with Draft / Published states, per-branch matrix (national, festival, regional, optional) and Publish.
- **Only published years are visible to non-HR users.**
- Viewing a past year (2026) is read-only and shows that year's actual dates.
