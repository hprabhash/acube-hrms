# Employee portal

**Who:** every signed-in user. **Default landing page after sign-in.**

## Screens
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-01_employee-dashboard-post-login-home.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-02_my-profile-at-a-glance.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/01-03_my-profile-bank-ids-travel.png`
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

The hero band is 92px gradient. The 96px round avatar overlaps it by −48px, with the name, role and contact.

**Tabs:**

1. **At a glance:** 4 stat tiles (tenure, grade, leave left, team) and summary cards.
2. **Personal & contact:** includes father's name, spouse and marriage date, blood group, nationality, and permanent and communication addresses.
3. **Employment:** includes position history with department, designation, grade and location/branch with dates.
4. **Skills & certifications**
5. **Bank, IDs & travel:**
   - a primary salary account with name as per bank, account type and payment mode, plus other accounts;
   - masked PAN, Aadhaar, UAN, ESI, voter ID and driving licence with reveal;
   - passport and visas.
6. **Family:** members with profession and nationality; nominations per purpose (EPF, gratuity, insurance) with share %, and a guardian if the nominee is a minor.
7. **Education & experience:** previous jobs with company address, nature of duty and reason for leaving.
8. **Documents**
9. **Separation:** resignation flow.

Each section has an Edit drawer (own data) or is read-only. HR-owned fields show "Ask HR to change". Changes to bank details and IDs require approval and are audit-logged.

## Holidays (employee)

Read-only and published only. Branch scope defaults to the user's branch. Lists by month, with an "Add to my calendar" (.ics) action. **Draft years are never shown to employees**; until HR publishes the next year, the page says "the 2027 list appears here once HR publishes it".

## Help desk (employee)

Topic tiles (IT, HR, Payroll, Facilities) start a ticket. "My tickets" table with status and SLA. The ticket sheet shows a conversation thread, attachments and reopen.

## Learning

- Platform cards: Udemy Business, Pluralsight, Claude, AWS Skill Builder, Microsoft Learn.
- **Shared-login platforms** show the username and a masked password, with Reveal (logged, re-masks on leave) and Copy (logged).
- SSO and personal-account platforms show how to sign in instead.
- "Request my own seat" / "Join waitlist".
- A learning chart of hours by month, suggestions and a learning log ("Log time" drawer).
- IT admins also see the credential access log, Add platform and Rotate passwords.

**Security requirement:** shared passwords are never sent to the browser until Reveal or Copy is pressed. They are fetched one-time with an audit entry.

## Appraisal (employee)

Self-assessment: goals with 1–5 rating buttons and comments, competencies, an overall score, then submit. The cycle timeline shows the due date.

## Handbook

9 chapters with a table of contents, search and tables. The maternity leave chapter is updated to 26 weeks (Code on Social Security).
