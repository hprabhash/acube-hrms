# Employee portal

**Who:** every signed-in user. **Default landing page after sign-in.**

## Screens
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-01_employee-dashboard-post-login-home.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-02_my-profile-overview.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-03_my-profile-bank-ids.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-04_employee-handbook.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-06_holidays-employee-view.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-07_help-desk-my-tickets.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-08_learning-platforms.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-09_appraisal-self-assessment.png`

## Dashboard layout (desktop)

- **Row 1, left column:**
  - Hero card (`--ac-hero`): avatar 48px with presence dot, a date chip, the greeting ("Good afternoon, Divya") and the role line. Two tiles sit in it: **Leave balance** (22.5 days, split earned/casual/sick) and **Timesheet this week** (11.5 h logged, due Monday 12:00). Both tiles are links.
  - Below it, the **Next holiday** card: date tile, name, "in 24 days", branch scope, and "after that" (the next one, or "2027 list · Not published yet").
- **Row 1, right column:** the **Today** card.
  - Status pill "Checked in · Office" and a ring with hours of the 9h shift.
  - Checked-in time with punctuality, shift end with remaining time, and location with the geofence badge.
  - A day timeline 09:00–18:00 with a "now" marker, then the **Check out** primary button and a history icon button.
- **Row 2:** This week chart (hours per day, bars) with last week by project; Leave balance bars with Apply.
- **Row 3:** Timesheets & requests list with status pills.
- **Row 4:** Assigned projects · Upcoming holidays · Recent notifications.

States: before check-in, the Today card shows **Check in** and the geofence status; outside the geofence it shows "Remote — needs WFH approval". On holidays and weekends it shows "No shift today".

## My profile

**Profile card** (one card, top of page):
- Hero band 92px gradient; 96px round avatar overlapping it by −48px with presence dot; name, verified badge, status pill, designation, department · branch · pronouns.
- Actions top-right in the band: employee **Request a change**; HR **Initiate exit** + **Edit profile**; others **Message**.
- Meta row: work email, mobile, reports to (link), employee ID (copy button), joined.
- **Tabs sit inside the card**, under the meta row, separated by a 1px top border (no separate tab bar). Labels: Overview · Personal · Employment · Skills (count) · Bank & IDs · Family · Education · Documents (count) · Separation. Bank & IDs is only shown to the employee, HR and payroll.

**Overview tab:**
- **Stats card** (component spec §28): Tenure · Grade · Leave left · Team.
- Two-column grid (`minmax(0,1fr) 360px`, stacks below 1180px):
  - Left: **About** (short bio + 6 facts in a 3-column grid: department, location, shift, employment type, birthday, work anniversary; "Request a change"), **November at work** (5 stat cells Office/WFH/Leave/Holiday/Avg week, a 30-day attendance strip coloured by day type, time by project as a stacked bar + 2-column list), **Skills & certifications** (skill chips, expert skills highlighted; certificate rows with Valid / Renew soon pill; "View all" opens the Skills tab).
  - Right: **Profile strength** (ring + checklist), **Leave balance** (bar per type, used / total), **Team** (manager first with Manager tag, then closest teammates; link to the org chart), **Coming up** (date tiles).
- Bio, team list and leave totals in the prototype are sample data.

**Other tabs** are definition-list sections:
2. **Personal:** father's name, spouse and marriage date, blood group, nationality, permanent and communication addresses.
3. **Employment:** position history with department, designation, grade and branch with dates.
4. **Skills:** skills by group with level and years; certifications with issuer, ID and expiry.
5. **Bank & IDs:** primary salary account (name as per bank, account type, payment mode) plus other accounts; masked PAN, Aadhaar, UAN, ESI, voter ID and driving licence with reveal; passport and visas. *Candidate r1: Aadhaar storage waits for BR-DATA-002; reveal needs a server-side, audited operation (PRD HR-009) that is not in the contract; passport and visa fields have no contract operation.*
6. **Family:** members; nominations per purpose (EPF, gratuity, insurance) with share %, guardian if the nominee is a minor.
7. **Education:** education and previous jobs (company address, nature of duty, reason for leaving).
8. **Documents**
9. **Separation:** resignation flow.

Each section has an Edit drawer (own data) or is read-only. HR-owned fields show "Ask HR to change". Changes to bank details and IDs require approval and are audit-logged.

## Holidays (employee)

Read-only and published only. Branch scope defaults to the user's branch. Lists by month, with an "Add to my calendar" (.ics) action. **Draft years are never shown to employees**; until HR publishes the next year, the page says "the 2027 list appears here once HR publishes it".

## Help desk (employee)

- Page header card (component spec §27) with 4 stats (open, waiting on you, resolved this year, first reply time).
- **Common requests** card: a 3 × 2 grid of request tiles (icon, title, one-line hint, typical response time). Clicking a tile opens the New ticket drawer pre-filled with category and subject; a "Something else" tile opens a blank ticket.
- **My tickets** table inside a card (boxed table, §29): ticket line with category merged into the subtitle and a category icon, SLA meter, status with a sub-line ("Waiting on you", "Due in 3h"). The ticket sheet shows a conversation thread, attachments and reopen.

## Learning

- Page header card (component spec §27) with stats and tabs **Platforms · My learning** (+ **Access log** for IT admins).
- **Platforms:** one card per platform (Udemy Business, Pluralsight, Claude, AWS Skill Builder, Microsoft Learn): logo tile, name, access type, seats bar (used / total), **Open** button.
  - **Shared-login platforms** keep credentials hidden behind a **Sign-in details** toggle; inside it the username and a masked password with Reveal (logged, re-masks on leave) and Copy (logged).
  - SSO and personal-account platforms show how to sign in instead. "Request my own seat" / "Join waitlist".
- **My learning:** a goal ring (hours vs yearly goal), hours by month bars, suggestions, and the learning log ("Log time" drawer).
- **Access log** (IT admin): who revealed or copied which credential and when, boxed table. IT admins also get Add platform and Rotate passwords.

**Security requirement:** shared passwords are never sent to the browser until Reveal or Copy is pressed. They are fetched one-time with an audit entry.

Keep this page uncluttered: no more than one chart per tab.

## Appraisal (employee)

Self-assessment: goals with 1–5 rating buttons and comments, competencies, an overall score, then submit. The cycle timeline shows the due date.

## Handbook

9 chapters with a table of contents, search and tables. The maternity leave chapter is updated to 26 weeks (Code on Social Security).
