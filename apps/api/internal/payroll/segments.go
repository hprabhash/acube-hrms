package payroll

// Mid-month salary revisions (PAY-004, PAY-005, IMP-094). A month is paid in parts, one per
// revision in force in it; each monthly line records the revisions it paid and each one's
// part (migration 00037), so arrears for the month later compare what is in force now with
// what was actually paid.

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// revisionRef is a revision in force in part of a month.
type revisionRef struct {
	id       string
	from     time.Time
	recorded time.Time
}

// monthOf keys an employee's month.
type monthOf struct {
	employee string
	period   time.Time
}

// revisionsInForce lists, for each employee and month, the revisions in force in the part of
// the month they were employed, oldest first: the one in force on its first day (or, when none
// is yet, the first after it) and every one that takes effect later in it.
func revisionsInForce(ctx context.Context, tx db.Tx, months []monthOf) (map[monthOf][]revisionRef, error) {
	out := map[monthOf][]revisionRef{}
	if len(months) == 0 {
		return out, nil
	}
	emps := make([]string, len(months))
	periods := make([]time.Time, len(months))
	for i, m := range months {
		emps[i], periods[i] = m.employee, m.period
	}
	rows, err := tx.Query(ctx, `SELECT q.emp, q.period, s.id, s.effective_from, s.created_at
		FROM unnest($1::uuid[], $2::date[]) AS q(emp, period)
		JOIN employees e ON e.id = q.emp
		JOIN employee_salaries s ON s.tenant_id = e.tenant_id AND s.employee_id = q.emp
		WHERE `+inForce("q.period")+`
		ORDER BY q.emp, q.period, s.effective_from`, emps, periods)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var emp, id openapi_types.UUID
		var r revisionRef
		var period time.Time
		if err := rows.Scan(&emp, &period, &id, &r.from, &r.recorded); err != nil {
			return nil, err
		}
		r.id = id.String()
		k := monthOf{emp.String(), period}
		out[k] = append(out[k], r)
	}
	return out, rows.Err()
}

// inForce is the condition that revision s of employee e is in force in the part of the
// month starting on period that e was employed. Period is an SQL expression of this file's
// callers, never input.
func inForce(period string) string {
	return `s.effective_from <= LEAST((` + period + ` + interval '1 month - 1 day')::date, coalesce(e.exit_date, 'infinity'::date))
		AND s.effective_from >= coalesce((SELECT max(x.effective_from) FROM employee_salaries x
		    WHERE x.tenant_id = e.tenant_id AND x.employee_id = e.id AND x.effective_from <= GREATEST(` + period + `, e.joining_date)), '-infinity'::date)`
}

// revisions turns refs into the revisions payrun splits a month among.
func revisions(refs []revisionRef, pays map[string][]payrun.Pay) []payrun.Revision {
	out := make([]payrun.Revision, len(refs))
	for i, r := range refs {
		out[i] = payrun.Revision{From: r.from, Salary: pays[r.id]}
	}
	return out
}

// partArrays holds the lines' salary parts column by column for one INSERT.
type partArrays struct {
	line, sal []string
	pos       []int32
	from, to  []time.Time
	paid      []string
	lopLeave  []string
	amount    []string // the salary each part paid (Z-23e)
}

func (a *partArrays) add(line string, refs []revisionRef, segs []payrun.Segment, leave []payrun.DatedLOP) {
	for i, s := range segs {
		a.line = append(a.line, line)
		a.sal = append(a.sal, refs[i].id)
		a.pos = append(a.pos, int32(i+1))
		a.from = append(a.from, s.From)
		a.to = append(a.to, s.To)
		a.paid = append(a.paid, tenths(s.PaidTenths))
		a.lopLeave = append(a.lopLeave, tenths(datedTenths(leave, s.From, s.To)))
		a.amount = append(a.amount, s.Amount.String())
	}
}

func storeParts(ctx context.Context, tx db.Tx, b db.Binding, a partArrays) error {
	if len(a.line) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO payroll_run_line_salaries (tenant_id, line_id, position, salary_id, from_date, to_date, paid_days, lop_leave_days, amount)
		SELECT $1, u.l, u.pos, u.sal, u.f, u.t, u.paid, u.lv, u.amt
		FROM unnest($2::uuid[], $3::int[], $4::uuid[], $5::date[], $6::date[], $7::numeric[], $8::numeric[], $9::numeric[]) AS u(l, pos, sal, f, t, paid, lv, amt)`,
		b.TenantID, a.line, a.pos, a.sal, a.from, a.to, a.paid, a.lopLeave, a.amount)
	return err
}

// readParts lists the salary parts a line paid, oldest first, for the payslip (Z-23e, D-16 (5)).
func readParts(ctx context.Context, tx db.Tx, line openapi_types.UUID) ([]api.SalaryPart, error) {
	rows, err := tx.Query(ctx, `SELECT from_date, to_date, paid_days::float4, amount::text FROM payroll_run_line_salaries
		WHERE line_id = $1 ORDER BY position`, line)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.SalaryPart{}
	for rows.Next() {
		var p api.SalaryPart
		var from, to time.Time
		if err := rows.Scan(&from, &to, &p.PaidDays, &p.Value); err != nil {
			return nil, err
		}
		p.From, p.To = openapi_types.Date{Time: from}, openapi_types.Date{Time: to}
		out = append(out, p)
	}
	return out, rows.Err()
}
