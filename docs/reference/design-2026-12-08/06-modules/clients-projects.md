# Clients and projects (minimal)

> **Scope guard:** project management is intentionally minimal. Only client/project master data, employee assignments and timesheets. **No tasks, Kanban, Gantt, sprints or backlogs.** The "kanban" icon name in the prototype is just an icon for "My projects".

**Who:** IT admin/system admin/project managers (master data), PMs (assignments, resource planner), employees (my projects). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/12-01_clients-projects-master-data.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/12-02_employee-project-assignments.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/12-03_my-projects.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/12-04_project-manager-dashboard.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/12-05_resource-planner-allocation.png`

## Master data (Clients & projects)

- **Projects tab:** code, name, client, PM, billable flag, start/end, estimated effort (hours), status, description.
- **Clients tab:** name, industry, address, phone, primary contact, active projects.
- **Assignments tab:** employee, project, role, allocation %, from/to; Assign / End assignment drawers.

## My projects (employee)

Header card with stats; projects table boxed with narrower columns. Managers see **Projects** (Team › Projects) in the same carded layout; admin keeps the full-width master-data table.
Current and past projects with client, PM, dates, billable flag and hours logged (from timesheets). There is no task view.

## Project manager dashboard

Header and KPIs merged in one header card (§27, stats strip).
Team timesheet compliance, hours by project, utilisation, timesheets waiting for approval, approved-hours trend, budget hours vs logged. Approvals link to the Approvals inbox.

## Resource planner

Header card and table in a card.
Allocation bars per person per month, flagging over-allocation (>100%) and under-allocation. Edits change assignments (allocation %).

## Rules
- Only assigned, active projects appear in an employee's timesheet project list.
- Ending an assignment stops new timesheet entries after the end date.
