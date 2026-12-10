# Navigation flows and role-based menus

## 1. Post-login destination

Every user lands on the **Employee portal dashboard** (`01-01_employee-dashboard-post-login-home.png`), whatever their roles. Role dashboards (HR dashboard, Project manager dashboard, Payroll run, Platform overview) are reached from the role sections of the sidebar.

> **Difference from the prototype:** in the prototype the "Viewing as" switcher at the bottom of the sidebar swaps the whole menu, and HR/manager/payroll views start on their own dashboard. That switcher was a demo device to review each role. Production uses the permission model below: one combined menu, employee portal first.

## 2. Permission model

Permissions are granted through **roles**; a user can hold several. Navigation is the union of everything the user's roles allow. Job titles (Software Engineer, Analyst…) are HR data, **not** permissions.

| Permission role (code) | Grants | Prototype "Viewing as" |
|---|---|---|
| `employee` | Employee portal (everyone) | Employee |
| `people_manager` | Team section: approvals for direct reports, team views | Manager |
| `project_manager` | Project dashboard, resource planner, client/project master (read/write) | Manager (Projects items) |
| `hr` | People, Time & attendance admin, Organisation, HR insights | HR |
| `payroll` | Payroll section, salary data, statutory | Payroll |
| `it_admin` | Assets, asset requests, IT help desk queue, learning platforms | Admin |
| `system_admin` | Platform: companies, users & roles, integrations, settings, audit | Super admin |
| `finance_viewer` (optional) | Read-only payroll reports, journals, gratuity liability | — |

## 3. Job roles from the brief → permission roles

| Job role | Default permission roles | Notes |
|---|---|---|
| System Administrator | employee + system_admin | Add it_admin if they also run assets |
| Network Administrator | employee + it_admin | IT help desk queue, devices, licences |
| Accountant / Finance Manager | employee + payroll (+ finance_viewer) | Payroll runs, statutory filings, reimbursements verification |
| HR Manager | employee + hr (+ people_manager for their team) | |
| Project Manager | employee + project_manager + people_manager | |
| Software Engineer | employee | + people_manager if they lead people |
| Analyst | employee | |
| AI Engineer | employee | |
| Cloud Architect | employee | + project_manager if they own a project |

## 4. Sidebar structure (production)

Sections appear in this order. A section shows only if the user has at least one item in it. Counts are pending items for that user.

**Always (employee):**

- **My workspace:** Dashboard · Attendance · Leave & WFH · Timesheets · My projects · Holidays
- **My records:** Payroll · Loans & gratuity · Reimbursements · My profile · My assets · Employee handbook
- **Support & growth:** Help desk · Appraisal · Learning

**people_manager / project_manager → Team:**
Approvals (count) · My team · Team appraisals (count) · Team claims (count) · Project dashboard\* · Resource planner\* · Projects\* · Reports
(\* project_manager only)

**hr → People:** HR dashboard · Employees · Onboarding (count) · Exits & settlement (count) · Appraisal cycle · Approvals (count)
**hr → Time & attendance:** Attendance (all) · Leave & WFH (all) · Attendance rules (count)
**hr → Organisation:** Branches & departments · Holiday calendar · Announcements · Help desk (HR queue)
**hr → Insights:** Reports · Audit log (HR scope)

**payroll → Payroll:** Payroll runs · Salary structures · Tax declarations (count) · Proof verification (count) · Statutory filings · Exits & settlement · Loans & advances · Reimbursements (count) · Payroll reports · Payroll settings

**it_admin → Operations:** Asset inventory · IT assets · Asset requests (count) · Help desk (IT queue, count)
**it_admin → Masters:** Clients & projects · Learning platforms

**system_admin → Platform:** Platform overview · Companies · Users & roles · Integrations · Settings · System pages
**system_admin → Governance:** Audit log · Reports

De-duplication rules:

- An item appears once, in the first section it belongs to. Employee items stay in the portal sections. Admin variants of the same page open the admin view, for example "Holiday calendar" under Organisation opens the editor while "Holidays" under My workspace is read-only.
- Shared pages adapt to the viewer: Help desk shows "My tickets" for everyone, plus queue tabs for each queue role the user holds.

The prototype's per-role menus are the reference for each section's content, icons and order. They are listed exactly in `common.py` NAVSETS and reproduced in `06-modules/*.md`.

**IT admin:** Approvals now opens **IT approvals** (asset, software and access requests) — not the manager's timesheet approvals. Badge = pending IT requests.

## 5. Sidebar footer (context)

- Shows the current branch scope ("Chennai HQ" or "All branches") and the user's name and role summary.
- Opens a menu that covers the footer row. It contains the branch switcher (for users whose roles span branches) and links to My profile and Sign out.
- Branch scope filters every admin list and KPI. The employee portal always shows the user's own branch.

## 6. Primary flows

| Flow | Path |
|---|---|
| Apply for leave | Header "Request leave" or Leave & WFH → drawer → submit → toast → appears in "Timesheets & requests" on the dashboard → manager approves in Approvals → notification |
| Log and submit timesheet | Timesheets → choose day → Add entry (client → project → Jira key → title → estimate → actual) → Save (draft autosave) → Submit week → confirm dialog → manager approves/rejects in Approvals |
| Check in / out | Dashboard "Today" card → Check in (geofence check) → Check out; corrections via Attendance → Request correction → HR approves |
| Claim reimbursement | Reimbursements → New claim or click a benefit card → drawer → submit → manager → payroll verifies → paid with salary |
| Declare investments | Payroll → Tax declaration (Form 124) → choose regime → sections → submit → upload proofs (Proof submission tab) → payroll verifies |
| Run payroll | Payroll runs → inputs (attendance, LOP, variable pay, arrears, holds) → compute → statutory → review exceptions → Approve run (locks month) → bank advice + journal + payslips |
| Onboard | Onboarding → Add new joiner (position → template + CTC range hint) → checklist sent → documents/IT → joined |
| Exit | Exits → record exit → clearance (4 teams) → exit interview (rehire) → full & final → relieving + experience letters |
| Assign employee to project | Clients & projects → Assignments → Assign (employee, project, from/to, allocation %) → appears in employee's My projects and timesheet project list |
| Raise IT/HR request | Help desk → topic → form → ticket → agent queue → replies → resolved |

## 7. URL structure (recommended)

`/` portal dashboard · `/attendance` · `/leave` · `/timesheets?week=2026-11-30` · `/projects/mine` · `/payroll?tab=decl` · `/team/approvals` · `/hr/employees?status=active&q=` · `/payroll/runs/2026-11` · `/admin/settings?section=co`

Every tab, filter, search and open sheet is reflected in the URL so links can be shared and the back button works.
