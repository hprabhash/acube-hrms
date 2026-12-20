package payroll

// Late unpaid leave (Z-23b, KL-101 part; owner decision D-16 (1)). Computing a monthly run looks at
// each person's approved or paid monthly lines of the 12 months before (DEFAULT, D-10: older leave is
// settled by hand) and prices, with package payrun, the change between the unpaid leave each salary
// part charged then and the unpaid leave on its dates now, less what approved later runs have already
// adjusted for the month. The rows are stored with that prior total, so approval refuses an
// adjustment another run has made since (migration 00134).

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// leaveLookBack is how many months before the run's late unpaid leave is looked for.
const leaveLookBack = 12

// loadLeaveAdjustments fills each person's LeaveAdjust.
func loadLeaveAdjustments(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time,
	people map[string]*payrun.Employee, order []string) error {
	type paidLine struct {
		line, employee, salary string
		month                  payrun.LeaveMonth
		from, to               time.Time
		charged                int64
	}
	rows, err := tx.Query(ctx, `SELECT l.id, l.employee_id, l.salary_id, p.period, l.period_days, (l.lop_leave_days * 10)::bigint,
		GREATEST(p.period, e.joining_date), LEAST((p.period + interval '1 month - 1 day')::date, coalesce(e.exit_date, 'infinity'::date))
		FROM payroll_run_lines l
		JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
		WHERE p.kind = 'regular' AND p.status IN ('approved', 'disbursed') AND p.period < $1
		  AND p.period >= ($1::date - make_interval(months => $3))::date
		  AND l.salary_id IS NOT NULL AND l.employee_id = ANY ($2::uuid[])
		ORDER BY l.employee_id, p.period`, period, order, leaveLookBack)
	if err != nil {
		return err
	}
	var lines []paidLine
	for rows.Next() {
		var line, emp, sal openapi_types.UUID
		var p paidLine
		if err := rows.Scan(&line, &emp, &sal, &p.month.Period, &p.month.PeriodDays, &p.charged, &p.from, &p.to); err != nil {
			rows.Close()
			return err
		}
		p.line, p.employee, p.salary = line.String(), emp.String(), sal.String()
		lines = append(lines, p)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(lines) == 0 {
		return nil
	}

	// The salary parts each line was paid from, with the unpaid leave each charged.
	ids := make([]string, len(lines))
	salaries := make([]string, 0, len(lines))
	for i, l := range lines {
		ids[i] = l.line
		salaries = append(salaries, l.salary)
	}
	type part struct {
		salary   string
		from, to time.Time
		charged  int64
	}
	parts := map[string][]part{}
	rows, err = tx.Query(ctx, `SELECT line_id, salary_id, from_date, to_date, (lop_leave_days * 10)::bigint
		FROM payroll_run_line_salaries WHERE line_id = ANY ($1::uuid[]) ORDER BY line_id, position`, ids)
	if err != nil {
		return err
	}
	for rows.Next() {
		var line, sal openapi_types.UUID
		var p part
		if err := rows.Scan(&line, &sal, &p.from, &p.to, &p.charged); err != nil {
			rows.Close()
			return err
		}
		p.salary = sal.String()
		parts[line.String()] = append(parts[line.String()], p)
		salaries = append(salaries, p.salary)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	pays, err := salaryLines(ctx, tx, salaries)
	if err != nil {
		return err
	}

	// What approved later runs have already adjusted, by person and month.
	prior := map[monthOf]payrun.LeaveAdjustment{}
	rows, err = tx.Query(ctx, `SELECT a.employee_id, a.for_period, sum(a.amount)::text, sum(a.taxable)::text, sum(a.wages)::text, sum(a.excluded)::text
		FROM payroll_run_leave_adjustments a JOIN payroll_runs p ON p.tenant_id = a.tenant_id AND p.id = a.run_id
		WHERE p.status IN ('approved', 'disbursed') AND a.run_id <> $1 AND a.employee_id = ANY ($2::uuid[])
		GROUP BY a.employee_id, a.for_period`, run, order)
	if err != nil {
		return err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var month time.Time
		var v [4]string
		if err := rows.Scan(&emp, &month, &v[0], &v[1], &v[2], &v[3]); err != nil {
			rows.Close()
			return err
		}
		var a payrun.LeaveAdjustment
		for i, to := range []*statutory.Paise{&a.Amount, &a.Taxable, &a.Wages, &a.Excluded} {
			if *to, err = paise(v[i]); err != nil {
				rows.Close()
				return err
			}
		}
		prior[monthOf{emp.String(), month}] = a
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	// Each month's unpaid leave as it stands now.
	byMonth := map[time.Time][]string{}
	for _, l := range lines {
		byMonth[l.month.Period] = append(byMonth[l.month.Period], l.employee)
	}
	now := map[monthOf][]payrun.DatedLOP{}
	for month, emps := range byMonth {
		days, err := unpaidLeave(ctx, tx, emps, month, lastOfMonth(month))
		if err != nil {
			return err
		}
		for emp, d := range days {
			now[monthOf{emp, month}] = dated(d)
		}
	}

	byEmployee := map[string][]payrun.LeaveMonth{}
	for _, l := range lines {
		m := l.month
		key := monthOf{l.employee, m.Period}
		for _, p := range parts[l.line] {
			m.Parts = append(m.Parts, payrun.LeavePart{Salary: pays[p.salary], From: p.from, To: p.to, Charged: p.charged})
		}
		// A line with no recorded parts (only a direct write could make one) is taken as paid wholly
		// from its salary over the days employed.
		if len(m.Parts) == 0 {
			m.Parts = []payrun.LeavePart{{Salary: pays[l.salary], From: l.from, To: l.to, Charged: l.charged}}
		}
		// Leave outside the days employed was never payable: it is not adjusted.
		for _, d := range now[key] {
			if !d.Day.Before(l.from) && !d.Day.After(l.to) {
				m.Now = append(m.Now, d)
			}
		}
		m.Prior = prior[key]
		byEmployee[l.employee] = append(byEmployee[l.employee], m)
	}
	for emp, months := range byEmployee {
		e := people[emp]
		if e == nil {
			continue
		}
		adj, err := payrun.LeaveAdjustments(months)
		if err != nil {
			return err
		}
		e.LeaveAdjust = adj
	}
	return nil
}

// leaveArrays holds a run's adjustment rows column by column for one INSERT.
type leaveArrays struct {
	emp, period, amount, taxable, wages, excluded, prior []string
	tenths                                               []int32
}

func (a *leaveArrays) add(employee string, x payrun.LeaveAdjustment) {
	a.emp, a.period = append(a.emp, employee), append(a.period, x.Period.Format(time.DateOnly))
	a.tenths = append(a.tenths, int32(x.Tenths))
	a.amount, a.taxable = append(a.amount, x.Amount.String()), append(a.taxable, x.Taxable.String())
	a.wages, a.excluded, a.prior = append(a.wages, x.Wages.String()), append(a.excluded, x.Excluded.String()), append(a.prior, x.Prior.String())
}

// storeLeaveAdjustments replaces a run's adjustments.
func storeLeaveAdjustments(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, a leaveArrays) error {
	if _, err := tx.Exec(ctx, `DELETE FROM payroll_run_leave_adjustments WHERE run_id = $1`, run); err != nil {
		return err
	}
	if len(a.emp) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO payroll_run_leave_adjustments (tenant_id, run_id, employee_id, for_period, tenths, amount, taxable, wages, excluded, prior)
		SELECT $1, $2, u.e, u.p, u.t, u.a, u.x, u.w, u.ex, u.pr
		FROM unnest($3::uuid[], $4::date[], $5::int[], $6::numeric[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[])
		  AS u(e, p, t, a, x, w, ex, pr)`,
		b.TenantID, run, a.emp, a.period, a.tenths, a.amount, a.taxable, a.wages, a.excluded, a.prior)
	return err
}

// leaveAdjustmentsChanged reports whether another approved or paid run has adjusted late unpaid
// leave for a person and month of this run since it was computed, under the lock the database's
// approval check takes.
func leaveAdjustmentsChanged(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || $1::text, 0))`, b.TenantID); err != nil {
		return false, err
	}
	var changed bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_run_leave_adjustments a WHERE a.run_id = $1
		AND a.prior <> coalesce((SELECT sum(o.amount) FROM payroll_run_leave_adjustments o
		    JOIN payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
		    WHERE o.employee_id = a.employee_id AND o.for_period = a.for_period AND o.run_id <> a.run_id
		      AND p.status IN ('approved', 'disbursed')), 0))`, run).Scan(&changed)
	return changed, err
}
