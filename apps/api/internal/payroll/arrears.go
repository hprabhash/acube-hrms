package payroll

// Arrears from back-dated salary revisions (PAY-005, IMP-093). Computing a monthly run looks
// at every earlier approved or paid monthly line of the people in it with a revision now in
// force in its month that it was not paid from (IMP-094), and pays what package payrun works
// out is still owed. The rows are stored with the arrears already paid for the month when
// computed, so approval can refuse arrears another run has paid since (migration 00036).

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// arrearSource is where one month's arrears come from: the latest-recorded revision now in
// force in it that the month was not paid from, and the revision its line names.
type arrearSource struct {
	due, paid string // paid is empty when the month was paid without a salary
}

// owedMonth is one earlier month to work out, with its line.
type owedMonth struct {
	line, employee string
	month          payrun.ArrearMonth
	src            arrearSource
}

// loadArrears fills each person's arrears for earlier months and returns where each month's
// came from, by employee and month. A month is worked out when a revision now in force in it
// is not among those its line recorded paying (IMP-094).
func loadArrears(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time,
	people map[string]*payrun.Employee, order []string) (map[string]map[time.Time]arrearSource, error) {
	rows, err := tx.Query(ctx, `SELECT l.id, l.employee_id, p.period, l.period_days, (l.paid_days * 10)::bigint, l.salary_id,
		GREATEST(p.period, e.joining_date), LEAST((p.period + interval '1 month - 1 day')::date, coalesce(e.exit_date, 'infinity'::date))
		FROM payroll_run_lines l
		JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
		WHERE p.kind = 'regular' AND p.status IN ('approved', 'disbursed') AND p.period < $1
		  AND l.employee_id = ANY ($2::uuid[])
		  AND EXISTS (SELECT 1 FROM employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id AND `+inForce("p.period")+`
		        AND NOT EXISTS (SELECT 1 FROM payroll_run_line_salaries ps WHERE ps.tenant_id = l.tenant_id AND ps.line_id = l.id AND ps.salary_id = s.id))
		ORDER BY l.employee_id, p.period`, period, order)
	if err != nil {
		return nil, err
	}
	var months []owedMonth
	for rows.Next() {
		var line, emp openapi_types.UUID
		var paid *openapi_types.UUID
		var m owedMonth
		if err := rows.Scan(&line, &emp, &m.month.Period, &m.month.PeriodDays, &m.month.PaidTenths, &paid,
			&m.month.From, &m.month.To); err != nil {
			rows.Close()
			return nil, err
		}
		m.line, m.employee = line.String(), emp.String()
		if paid != nil {
			m.src.paid = paid.String()
		}
		months = append(months, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := map[string]map[time.Time]arrearSource{}
	if len(months) == 0 {
		return out, nil
	}

	// What each month was paid from, and what is in force in it now.
	lines := make([]string, len(months))
	var salaries []string
	keys := make([]monthOf, len(months))
	for i, m := range months {
		lines[i], keys[i] = m.line, monthOf{m.employee, m.month.Period}
		if m.src.paid != "" {
			salaries = append(salaries, m.src.paid)
		}
	}
	type paidPart struct {
		salary string
		tenths int64
	}
	paidParts := map[string][]paidPart{}
	rows, err = tx.Query(ctx, `SELECT line_id, salary_id, (paid_days * 10)::bigint FROM payroll_run_line_salaries
		WHERE line_id = ANY ($1::uuid[]) ORDER BY line_id, position`, lines)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var line, sal openapi_types.UUID
		var p paidPart
		if err := rows.Scan(&line, &sal, &p.tenths); err != nil {
			rows.Close()
			return nil, err
		}
		p.salary = sal.String()
		paidParts[line.String()] = append(paidParts[line.String()], p)
		salaries = append(salaries, p.salary)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	due, err := revisionsInForce(ctx, tx, keys)
	if err != nil {
		return nil, err
	}
	for _, refs := range due {
		for _, r := range refs {
			salaries = append(salaries, r.id)
		}
	}
	pays, err := salaryLines(ctx, tx, salaries)
	if err != nil {
		return nil, err
	}
	for i := range months {
		m := &months[i]
		paidFrom := map[string]bool{}
		for _, p := range paidParts[m.line] {
			m.month.Paid = append(m.month.Paid, payrun.Part{Salary: pays[p.salary], PaidTenths: p.tenths})
			paidFrom[p.salary] = true
		}
		// A line with a salary but no recorded parts (only a direct write could make one) is
		// taken as paid wholly from its salary, never as paid nothing.
		if len(paidParts[m.line]) == 0 && m.src.paid != "" {
			m.month.Paid = []payrun.Part{{Salary: pays[m.src.paid], PaidTenths: m.month.PaidTenths}}
			paidFrom[m.src.paid] = true
		}
		refs := due[keys[i]]
		m.month.Due = revisions(refs, pays)
		var latest time.Time
		for _, r := range refs {
			if !paidFrom[r.id] && r.recorded.After(latest) {
				m.src.due, latest = r.id, r.recorded
			}
		}
	}
	// The arrears already paid for each person and month by other approved or paid runs.
	prior := map[string]map[time.Time]payrun.Arrear{}
	rows, err = tx.Query(ctx, `SELECT a.employee_id, a.for_period, sum(a.amount)::text, sum(a.taxable)::text, sum(a.wages)::text, sum(a.excluded)::text
		FROM payroll_run_arrears a JOIN payroll_runs p ON p.tenant_id = a.tenant_id AND p.id = a.run_id
		WHERE p.status IN ('approved', 'disbursed') AND a.run_id <> $1 AND a.employee_id = ANY ($2::uuid[])
		GROUP BY a.employee_id, a.for_period`, run, order)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		var month time.Time
		var v [4]string
		if err := rows.Scan(&emp, &month, &v[0], &v[1], &v[2], &v[3]); err != nil {
			rows.Close()
			return nil, err
		}
		var a payrun.Arrear
		for i, to := range []*statutory.Paise{&a.Amount, &a.Taxable, &a.Wages, &a.Excluded} {
			if *to, err = paise(v[i]); err != nil {
				rows.Close()
				return nil, err
			}
		}
		if prior[emp.String()] == nil {
			prior[emp.String()] = map[time.Time]payrun.Arrear{}
		}
		prior[emp.String()][month] = a
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}

	// Each month's unpaid leave as it stands now weights the revisions in force now (IMP-095).
	byMonth := map[time.Time][]string{}
	for _, m := range months {
		byMonth[m.month.Period] = append(byMonth[m.month.Period], m.employee)
	}
	leave := map[monthOf][]payrun.DatedLOP{}
	for month, emps := range byMonth {
		days, err := unpaidLeave(ctx, tx, emps, month, lastOfMonth(month))
		if err != nil {
			return nil, err
		}
		for emp, d := range days {
			leave[monthOf{emp, month}] = dated(d)
		}
	}

	byEmployee := map[string][]owedMonth{}
	for _, m := range months {
		m.month.Prior = prior[m.employee][m.month.Period]
		m.month.LOPDays = leave[monthOf{m.employee, m.month.Period}]
		byEmployee[m.employee] = append(byEmployee[m.employee], m)
	}
	for emp, list := range byEmployee {
		e := people[emp]
		if e == nil {
			continue
		}
		in := make([]payrun.ArrearMonth, len(list))
		src := map[time.Time]arrearSource{}
		for i, m := range list {
			in[i] = m.month
			src[m.month.Period] = m.src
		}
		owed, err := payrun.Arrears(in)
		if err != nil {
			return nil, err
		}
		e.Arrears = owed
		out[emp] = src
	}
	return out, nil
}

// salaryLines reads the components of each salary revision, in their order.
func salaryLines(ctx context.Context, tx db.Tx, salaries []string) (map[string][]payrun.Pay, error) {
	out := map[string][]payrun.Pay{}
	rows, err := tx.Query(ctx, `SELECT l.salary_id, c.id, c.code, c.name, c.kind, c.wage_class, c.taxable, l.monthly_amount::text
		FROM employee_salary_lines l JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id
		WHERE l.salary_id = ANY ($1::uuid[]) ORDER BY l.salary_id, l.id`, salaries)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	for rows.Next() {
		var sal, cid openapi_types.UUID
		var code, name, kind, class, monthly string
		var taxable bool
		if err := rows.Scan(&sal, &cid, &code, &name, &kind, &class, &taxable, &monthly); err != nil {
			return nil, err
		}
		amount, err := paise(monthly)
		if err != nil {
			return nil, err
		}
		out[sal.String()] = append(out[sal.String()], payrun.Pay{Component: component(cid, code, name, kind, class, taxable), Amount: amount})
	}
	return out, rows.Err()
}

// arrearArrays holds a run's arrears rows column by column for one INSERT.
type arrearArrays struct {
	emp, sal                           []string
	paid                               []*string
	month                              []time.Time
	amt, taxable, wages, excluded, pri []string
}

func (a *arrearArrays) add(employee string, src arrearSource, x payrun.Arrear) {
	a.emp = append(a.emp, employee)
	a.sal = append(a.sal, src.due)
	if src.paid == "" {
		a.paid = append(a.paid, nil)
	} else {
		a.paid = append(a.paid, module.Ptr(src.paid))
	}
	a.month = append(a.month, x.Period)
	a.amt = append(a.amt, x.Amount.String())
	a.taxable = append(a.taxable, x.Taxable.String())
	a.wages = append(a.wages, x.Wages.String())
	a.excluded = append(a.excluded, x.Excluded.String())
	a.pri = append(a.pri, x.Prior.String())
}

func storeArrears(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, a arrearArrays) error {
	if _, err := tx.Exec(ctx, `DELETE FROM payroll_run_arrears WHERE run_id = $1`, run); err != nil {
		return err
	}
	if len(a.emp) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO payroll_run_arrears (tenant_id, run_id, employee_id, for_period, salary_id, paid_salary_id,
		amount, taxable, wages, excluded, prior)
		SELECT $1, $2, u.emp, u.month, u.sal, u.paid, u.amt, u.tax, u.wag, u.exc, u.pri
		FROM unnest($3::uuid[], $4::date[], $5::uuid[], $6::uuid[], $7::numeric[], $8::numeric[], $9::numeric[], $10::numeric[], $11::numeric[])
		  AS u(emp, month, sal, paid, amt, tax, wag, exc, pri)`,
		b.TenantID, run, a.emp, a.month, a.sal, a.paid, a.amt, a.taxable, a.wages, a.excluded, a.pri)
	return err
}

// readArrears lists a run's arrears by employee, months oldest first.
func readArrears(ctx context.Context, tx db.Tx, run openapi_types.UUID) ([]api.RunArrears, error) {
	rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, to_char(a.for_period, 'YYYY-MM'), a.amount::text,
		a.effective_from, a.recorded_at FROM payroll_run_arrears a
		JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
		WHERE a.run_id = $1 ORDER BY e.employee_code, a.for_period`, run)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.RunArrears{}
	var sum statutory.Paise
	for rows.Next() {
		var p api.RunPeople
		var m api.RunArrearsMonth
		var from, at time.Time
		if err := rows.Scan(&p.Id, &p.Code, &p.Name, &m.Period, &m.Value, &from, &at); err != nil {
			return nil, err
		}
		v, err := paise(m.Value)
		if err != nil {
			return nil, err
		}
		if n := len(out); n == 0 || out[n-1].Employee.Id != p.Id {
			out = append(out, api.RunArrears{Employee: p, Months: []api.RunArrearsMonth{}})
			sum = 0
		}
		x := &out[len(out)-1]
		x.Months = append(x.Months, m)
		sum += v
		x.Value = sum.String()
		// The latest revision recorded is the one shown.
		if at.After(x.RecordedAt) {
			x.RecordedAt, x.EffectiveFrom = at, openapi_types.Date{Time: from}
		}
	}
	return out, rows.Err()
}

// arrearsChanged reports whether another approved or paid run has paid arrears for a person
// and month of this run since it was computed. It takes the lock the database's approval
// check takes, so approvals with arrears are serialised.
func arrearsChanged(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || $1::text, 0))`, b.TenantID); err != nil {
		return false, err
	}
	var changed bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_run_arrears a WHERE a.run_id = $1
		AND a.prior <> coalesce((SELECT sum(o.amount) FROM payroll_run_arrears o
		    JOIN payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
		    WHERE o.employee_id = a.employee_id AND o.for_period = a.for_period AND o.run_id <> a.run_id
		      AND p.status IN ('approved', 'disbursed')), 0))`, run).Scan(&changed)
	return changed, err
}
