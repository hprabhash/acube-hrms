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

1. **Corrections:** a queue with bulk approve.
2. **Leave policy:** a card per leave type with days, accrual, carry-forward, notice and eligibility, from the handbook.
   - Maternity: **26 weeks for the first two children, 12 weeks for a third child, adoption or surrogacy.**
3. **Shifts & rules:** shift timings, grace period, half-day threshold, late marks, geofence radius per branch.

The work week and payable days are defined in **Payroll settings › Pay schedule** (single source; not duplicated here).

## Integrations
eSSL biometric devices push punches every 5 minutes (Integrations page). Offline devices show in Integrations.
