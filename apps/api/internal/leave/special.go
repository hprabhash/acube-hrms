package leave

// Special leave (IMP-154; items 5 and F3, BR-LVE-002): quantities per request from the leave
// policy. Maternity, miscarriage, tubectomy and pregnancy illness run on calendar days; paternity
// and bereavement on working days. Maternity for a birth needs enough days worked in the 12 months
// before the expected delivery (80 by default); two or more surviving children, adoption and
// commissioning give the shorter weeks. Provisional values, flagged for the legal adviser.

import (
	"context"
	"fmt"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// calendarKind reports a special leave counted in calendar days.
func calendarKind(k api.LeaveKind) bool {
	switch k {
	case api.LeaveKindMaternity, api.LeaveKindMiscarriage, api.LeaveKindTubectomy, api.LeaveKindPregnancyIllness:
		return true
	}
	return false
}

// entitlementDays is a special leave's days per request under the policy, for a request starting on start.
func entitlementDays(p policy, kind api.LeaveKind, start time.Time, mcase *api.MaternityCase, children *int) int {
	switch kind {
	case api.LeaveKindMaternity:
		weeks := p.maternity
		switch {
		case mcase != nil && (*mcase == api.Adoption || *mcase == api.Commissioning):
			weeks = p.adoption
		case children != nil && *children >= 2:
			weeks = p.maternityTwo
		}
		return weeks * 7
	case api.LeaveKindMiscarriage:
		return p.miscarriage * 7
	case api.LeaveKindTubectomy:
		return p.tubectomy * 7
	case api.LeaveKindPregnancyIllness:
		return int(start.AddDate(0, p.illnessMonths, 0).Sub(start).Hours()/24 + 0.5)
	case api.LeaveKindPaternity:
		return p.paternity
	case api.LeaveKindBereavement:
		return p.bereavement
	}
	return 0
}

// checkSpecial refuses a special leave request over its quantity, or a maternity request without
// its case or eligibility. n is the request's days in halves.
func checkSpecial(ctx context.Context, tx db.Tx, employee openapi_types.UUID, kind api.LeaveKind, in *api.LeaveRequestCreate, n int) error {
	p, err := readPolicy(ctx, tx)
	if err != nil {
		return err
	}
	if kind == api.LeaveKindMaternity {
		if in.MaternityCase == nil {
			return module.Invalid("/maternityCase", "required", "Say whether this is for a birth, an adoption or a commissioning mother.")
		}
		switch *in.MaternityCase {
		case api.Birth:
			if in.ExpectedDeliveryDate == nil {
				return module.Invalid("/expectedDeliveryDate", "required", "Enter the expected delivery date.")
			}
			if in.SurvivingChildren == nil {
				return module.Invalid("/survivingChildren", "required", "Enter the number of surviving children (0 if none).")
			}
			worked, err := daysWorked(ctx, tx, employee, in.ExpectedDeliveryDate.Time)
			if err != nil {
				return err
			}
			if worked < p.eligibility {
				return module.Conflict("maternity_not_eligible", fmt.Sprintf(
					"Maternity leave needs %d days worked in the 12 months before the expected delivery; the records show %d. Ask HR to check them.", p.eligibility, worked))
			}
		case api.Adoption, api.Commissioning:
			if in.ExpectedDeliveryDate != nil || in.SurvivingChildren != nil {
				return module.Invalid("/maternityCase", "invalid", "The delivery date and children apply to a birth only.")
			}
		default:
			return module.Invalid("/maternityCase", "invalid", "Choose birth, adoption or commissioning.")
		}
	}
	allowed := entitlementDays(p, kind, in.StartDate.Time, in.MaternityCase, in.SurvivingChildren)
	if n > 2*allowed {
		return module.Conflict("over_entitlement", fmt.Sprintf("The leave policy gives at most %d days for this leave", allowed))
	}
	// One event's quantity is shared by its requests (Codex, IMP-154): a birth's maternity requests
	// share the expected delivery date; otherwise, pending and approved requests of the same type
	// starting within the quantity's span (in calendar days; 30 for working-day kinds) of this one.
	span := allowed
	if !calendarKind(kind) {
		span = 30
	}
	var edd *time.Time
	if kind == api.LeaveKindMaternity && in.ExpectedDeliveryDate != nil {
		edd = &in.ExpectedDeliveryDate.Time
	}
	var used int
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(days * 2), 0)::int FROM leave_requests
		WHERE employee_id = $1 AND leave_type_id = $2 AND status IN ('pending', 'approved')
		  AND CASE WHEN $3::date IS NOT NULL THEN expected_delivery_date = $3::date
		           ELSE start_date >= $4::date - $6::int AND start_date <= $5::date + $6::int END`,
		employee, in.LeaveTypeId, edd, in.StartDate.Time, in.EndDate.Time, span).Scan(&used); err != nil {
		return err
	}
	if used+n > 2*allowed {
		return module.Conflict("over_entitlement", fmt.Sprintf("The leave policy gives at most %d days for this leave; %s of them are already requested or taken for the same event",
			allowed, daysText(used)))
	}
	return nil
}

// daysWorked counts the days worked in the 12 months before a date (F3, the 80-day check): days
// with punches or an approved correction, approved work-from-home days, and the published holidays
// after joining (holidays with wages count, per the research of 2026-12-16).
func daysWorked(ctx context.Context, tx db.Tx, employee openapi_types.UUID, before time.Time) (int, error) {
	from := before.AddDate(-1, 0, 0)
	to := before.AddDate(0, 0, -1)
	var n int
	err := tx.QueryRow(ctx, `SELECT count(*)::int FROM (
		SELECT work_date AS d FROM attendance_punches WHERE employee_id = $1 AND work_date BETWEEN $2 AND $3
		UNION SELECT work_date FROM attendance_corrections WHERE employee_id = $1 AND status = 'approved' AND work_date BETWEEN $2 AND $3
		UNION SELECT g::date FROM work_from_home_requests w, generate_series(w.start_date, w.end_date, interval '1 day') g
		       WHERE w.employee_id = $1 AND w.status = 'approved' AND g::date BETWEEN $2 AND $3) x`, employee, from, to).Scan(&n)
	if err != nil {
		return 0, err
	}
	var joined time.Time
	if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, employee).Scan(&joined); err != nil {
		return 0, err
	}
	if joined.After(from) {
		from = joined
	}
	if from.After(to) {
		return n, nil
	}
	cal, err := ReadCalendar(ctx, tx, employee, from, to)
	if err != nil {
		return 0, err
	}
	return n + len(cal.Holidays), nil
}

// insufficientText names the days left and the unpaid type to apply for instead (items 4 and 30:
// beyond the balance, leave is unpaid).
func insufficientText(ctx context.Context, tx db.Tx, available int) string {
	msg := fmt.Sprintf("Only %s days are available", daysText(available))
	var code, name string
	err := tx.QueryRow(ctx, `SELECT code, name FROM leave_types WHERE status = 'active' AND NOT paid AND kind IN ('regular', 'unpaid')
		AND annual_days IS NULL ORDER BY code LIMIT 1`).Scan(&code, &name)
	if err != nil {
		return msg
	}
	return msg + fmt.Sprintf("; apply for the rest as %s (%s)", name, code)
}
