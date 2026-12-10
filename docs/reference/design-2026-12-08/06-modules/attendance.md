# Attendance and check-in

**Who:** everyone (own), managers (team), HR (all and rules). **Screens:**
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/06-01_attendance-check-in.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/06-02_attendance-corrections.png`
- `03-screenshots/{desktop,tablet,mobile}/{light,dark}/06-03_leave-policy.png`

## Employee

- Check in/out from the dashboard Today card or the Attendance page. A geofence check runs against branch coordinates; outside it, "Check in remotely" requires WFH approval.
- Month calendar heatmap: present, late, half day, leave, holiday, weekend, absent.
- Stats: on-time %, average hours, late days.
- Day detail: punches (biometric devices and web), total hours, shift.
- **Request correction** drawer: date, punch in/out times (24h, 15-min steps), reason.

## HR: Attendance rules (3 tabs)

- Header and tabs in one header card (§27); the corrections table is boxed (§29).
- Tabs: Corrections · Leave policy · Shifts & rules (geofence radius, grace period, half-day threshold, WFH limit per month).
- Employee Attendance page: header card plus a separate stats card.

## Integrations
eSSL biometric devices push punches every 5 minutes (Integrations page). Offline devices show in Integrations.
