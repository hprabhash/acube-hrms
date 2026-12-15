package payroll

// Loss of pay from unpaid leave (PAY-005, IMP-095). Approved leave of a type the company marks
// unpaid is loss of pay on its dates, counted as the leave module counts (weekly offs and
// published holidays left out, half days counted half) by app.payroll_unpaid_leave (migration
// 00038), which reads others' leave for payroll readers. Lines and their salary parts keep the
// days they charged, so approval refuses a run whose unpaid leave has changed since.

import (
	"context"
	"sort"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// leaveDay is one working day of approved unpaid leave, in tenths of a day.
type leaveDay struct {
	request, leaveType string
	start, end, day    time.Time
	tenths             int64
}

// unpaidLeave reads the unpaid leave of the employees from..to (at most two months), by employee.
func unpaidLeave(ctx context.Context, tx db.Tx, employees []string, from, to time.Time) (map[string][]leaveDay, error) {
	out := map[string][]leaveDay{}
	if len(employees) == 0 {
		return out, nil
	}
	rows, err := tx.Query(ctx, `SELECT employee_id, request_id, leave_type, start_date, end_date, day, tenths
		FROM app.payroll_unpaid_leave($1::uuid[], $2, $3) ORDER BY employee_id, day, start_date, request_id`, employees, from, to)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var emp, req openapi_types.UUID
		var d leaveDay
		if err := rows.Scan(&emp, &req, &d.leaveType, &d.start, &d.end, &d.day, &d.tenths); err != nil {
			return nil, err
		}
		d.request = req.String()
		out[emp.String()] = append(out[emp.String()], d)
	}
	return out, rows.Err()
}

// dated is the loss of pay the days charge, one entry a date: overlapping requests (which the
// leave module does not allow) never charge more than the day.
func dated(days []leaveDay) []payrun.DatedLOP {
	var out []payrun.DatedLOP
	for _, d := range days {
		if n := len(out); n > 0 && out[n-1].Day.Equal(d.day) {
			out[n-1].Tenths = min(out[n-1].Tenths+d.tenths, 10)
			continue
		}
		out = append(out, payrun.DatedLOP{Day: d.day, Tenths: d.tenths})
	}
	return out
}

// datedTenths is the dated loss of pay from..to, both included.
func datedTenths(days []payrun.DatedLOP, from, to time.Time) int64 {
	var sum int64
	for _, d := range days {
		if !d.Day.Before(from) && !d.Day.After(to) {
			sum += d.Tenths
		}
	}
	return sum
}

// addUnpaidLeave adds each person's unpaid leave in the month to their loss of pay.
func addUnpaidLeave(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee, order []string) error {
	leave, err := unpaidLeave(ctx, tx, order, period, lastOfMonth(period))
	if err != nil {
		return err
	}
	for emp, days := range leave {
		if e := people[emp]; e != nil {
			e.LOPDays = dated(days)
			e.LOPTenths += datedTenths(e.LOPDays, period, lastOfMonth(period))
		}
	}
	return nil
}

// addLeaveToInputs lists the unpaid leave of everyone employed in a monthly run's month with
// the days entered by hand, by employee code.
func addLeaveToInputs(ctx context.Context, tx db.Tx, period time.Time, out *api.PayrollRunInputs) error {
	end := lastOfMonth(period)
	rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+` FROM employees e
		WHERE e.joining_date <= $1 AND (e.exit_date IS NULL OR e.exit_date >= $2) AND NOT app.joiner_never_joined(e.id)`, end, period) // IMP-121
	if err != nil {
		return err
	}
	people := map[string]api.RunPeople{}
	var ids []string
	for rows.Next() {
		var p api.RunPeople
		if err := rows.Scan(&p.Id, &p.Code, &p.Name); err != nil {
			rows.Close()
			return err
		}
		people[p.Id.String()] = p
		ids = append(ids, p.Id.String())
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	leave, err := unpaidLeave(ctx, tx, ids, period, end)
	if err != nil {
		return err
	}
	at := map[string]int{}
	for i, l := range out.LossOfPay {
		l.Leave = []api.LossOfPayLeave{}
		out.LossOfPay[i] = l
		at[l.Employee.Id.String()] = i
	}
	for emp, days := range leave {
		i, ok := at[emp]
		if !ok {
			out.LossOfPay = append(out.LossOfPay, api.LossOfPay{Employee: people[emp], Leave: []api.LossOfPayLeave{}})
			i = len(out.LossOfPay) - 1
		}
		l := &out.LossOfPay[i]
		l.LeaveDays = float32(datedTenths(dated(days), period, end)) / 10
		for _, d := range days {
			n := len(l.Leave)
			if n > 0 && l.Leave[n-1].StartDate.Time.Equal(d.start) && l.Leave[n-1].EndDate.Time.Equal(d.end) && l.Leave[n-1].LeaveType == d.leaveType {
				l.Leave[n-1].Days += float32(d.tenths) / 10
				continue
			}
			l.Leave = append(l.Leave, api.LossOfPayLeave{LeaveType: d.leaveType, StartDate: openapi_types.Date{Time: d.start},
				EndDate: openapi_types.Date{Time: d.end}, Days: float32(d.tenths) / 10})
		}
		sort.SliceStable(l.Leave, func(a, b int) bool { return l.Leave[a].StartDate.Time.Before(l.Leave[b].StartDate.Time) })
	}
	sort.SliceStable(out.LossOfPay, func(a, b int) bool { return out.LossOfPay[a].Employee.Code < out.LossOfPay[b].Employee.Code })
	return nil
}

// leaveChanged reports whether the unpaid leave of anyone in a monthly run, in the month or in
// any of their salary parts, differs from what the run charged when computed.
// It first takes the lock leave decisions into or out of approved take (migration 00038), so a
// decision committing meanwhile is waited for and counted.
func leaveChanged(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-leave:' || $1::text, 0))`, b.TenantID); err != nil {
		return false, err
	}
	var changed bool
	err := tx.QueryRow(ctx, `WITH r AS (SELECT period, (period + interval '1 month - 1 day')::date AS last
		    FROM payroll_runs WHERE id = $1 AND kind = 'regular'),
		  u AS (SELECT employee_id, day, least(sum(tenths), 10) AS tenths
		    FROM app.payroll_unpaid_leave((SELECT array_agg(employee_id) FROM payroll_run_lines WHERE run_id = $1),
		                                  (SELECT period FROM r), (SELECT last FROM r))
		    GROUP BY employee_id, day)
		SELECT EXISTS (SELECT 1 FROM r) AND (
		  EXISTS (SELECT 1 FROM payroll_run_lines l WHERE l.run_id = $1
		    AND l.lop_leave_days * 10 <> coalesce((SELECT sum(u.tenths) FROM u WHERE u.employee_id = l.employee_id), 0))
		  OR EXISTS (SELECT 1 FROM payroll_run_line_salaries s JOIN payroll_run_lines l ON l.tenant_id = s.tenant_id AND l.id = s.line_id
		    WHERE s.run_id = $1 AND s.lop_leave_days * 10 <> coalesce((SELECT sum(u.tenths) FROM u
		      WHERE u.employee_id = l.employee_id AND u.day BETWEEN s.from_date AND s.to_date), 0)))`, run).Scan(&changed)
	return changed, err
}
