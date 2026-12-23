package payroll

// Year-end leave encashment (Z-27g, KL-122; owner decision 2026-12-16, F2). Closing a leave year
// under the OSH Code records the days above the carry-forward cap as encashed (00072). The first
// monthly run of a later month pays each person's unpaid days, at the leave policy's encashment rate
// (package settlement's EncashAt: fixed gross ÷ 26, or the previous month's daily average when
// higher), as taxable one-time pay that is not wages (package payrun); a leaver's unpaid days are
// paid in their settlement instead. Each closing line paid is stored with its run, so approval
// refuses one another run has paid since (migration 00155).

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/settlement"
)

// yearEndDue is one closing line's encashed days, or one approved request's (request; Z-92c,
// D-43), that no approved or paid run has paid.
type yearEndDue struct {
	ref, typ, days string
	year           int
	hundredths     settlement.Hundredths
	request        bool
}

// yearEndLeaveDue lists the unpaid year-end encashment of closed years before the period's, by
// employee (app.leave_encashments_due: all-branch payroll run managers only).
func yearEndLeaveDue(ctx context.Context, tx db.Tx, period time.Time) (map[string][]yearEndDue, error) {
	rows, err := tx.Query(ctx, `SELECT closing_line_id, employee_id, leave_type, year, days::text, request FROM app.leave_encashments_due($1)`, period)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[string][]yearEndDue{}
	for rows.Next() {
		var ref, emp openapi_types.UUID
		var d yearEndDue
		if err := rows.Scan(&ref, &emp, &d.typ, &d.year, &d.days, &d.request); err != nil {
			return nil, err
		}
		h, err := ParseDecimal(d.days)
		if err != nil {
			return nil, err
		}
		d.ref, d.hundredths = ref.String(), settlement.Hundredths(h)
		d.days = strings.TrimSuffix(d.days, ".0") // "4", not "4.0", in the line's name
		out[emp.String()] = append(out[emp.String()], d)
	}
	return out, rows.Err()
}

// encashmentSettings is the settlement's encashment pricing with the leave policy's rate setting.
func encashmentSettings(ctx context.Context, tx db.Tx) (settlement.Settings, error) {
	s := settlement.DefaultSettings()
	var rate string
	err := tx.QueryRow(ctx, `SELECT encashment_rate FROM leave_policy_settings`).Scan(&rate)
	switch {
	case err == nil:
		s.EncashmentRate = settlement.Value[string]{Value: rate, Source: "Company setting (leave policy, IMP-154)"}
	case !errors.Is(err, pgx.ErrNoRows):
		return s, err
	}
	return s, nil
}

// loadLeaveEncashments fills each person's LeaveEncash in a monthly run.
func loadLeaveEncashments(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee) error {
	due, err := yearEndLeaveDue(ctx, tx, period)
	if err != nil || len(due) == 0 {
		return err
	}
	s, err := encashmentSettings(ctx, tx)
	if err != nil {
		return err
	}
	for id, lines := range due {
		e := people[id]
		if e == nil {
			continue // not in this run (a leaver's are paid in the settlement)
		}
		var fixed payrun.Paise
		for _, p := range e.Salary {
			if p.Kind == payrun.Earning {
				fixed += p.Amount
			}
		}
		if fixed <= 0 {
			continue // no salary in force: nothing to price it on; a later run pays it
		}
		prevEarnings, prevWorked, err := previousMonthAverage(ctx, tx, id, period)
		if err != nil {
			return err
		}
		for _, d := range lines {
			amt, _ := settlement.EncashAt(s, fixed, prevEarnings, prevWorked, d.hundredths, "leave")
			if amt <= 0 {
				continue
			}
			name := []rune(fmt.Sprintf("Leave encashed at the %d year end: %s, %s days", d.year, d.typ, d.days))
			if d.request {
				name = []rune(fmt.Sprintf("Leave encashed on request in %d: %s, %s days", d.year, d.typ, d.days))
			}
			e.LeaveEncash = append(e.LeaveEncash, payrun.LeaveEncash{Ref: d.ref, Days: d.days, Name: string(name[:min(len(name), 80)]), Amount: amt, Request: d.request})
		}
	}
	return nil
}

// encashArrays holds a run's paid closing lines and requests column by column for one INSERT.
type encashArrays struct {
	emp, ref, days, amount []string
	request                []bool
}

func (a *encashArrays) add(employee string, x payrun.LeaveEncash) {
	a.emp, a.ref, a.days, a.amount = append(a.emp, employee), append(a.ref, x.Ref), append(a.days, x.Days), append(a.amount, x.Amount.String())
	a.request = append(a.request, x.Request)
}

// storeLeaveEncashments replaces the closing lines a run pays.
func storeLeaveEncashments(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, a encashArrays) error {
	if _, err := tx.Exec(ctx, `DELETE FROM payroll_run_leave_encashments WHERE run_id = $1`, run); err != nil {
		return err
	}
	if len(a.emp) == 0 {
		return nil
	}
	_, err := tx.Exec(ctx, `INSERT INTO payroll_run_leave_encashments (tenant_id, run_id, employee_id, closing_line_id, request_id, days, amount)
		SELECT $1, $2, u.e, CASE WHEN u.q THEN NULL ELSE u.r END, CASE WHEN u.q THEN u.r END, u.d, u.a
		  FROM unnest($3::uuid[], $4::uuid[], $5::numeric[], $6::numeric[], $7::boolean[]) AS u(e, r, d, a, q)`,
		b.TenantID, run, a.emp, a.ref, a.days, a.amount, a.request)
	return err
}

// leaveEncashmentsPaid reports whether another approved or paid run has paid a closing line this run
// pays (under the company's arrears lock, as the database's approval check takes it).
func leaveEncashmentsPaid(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID) (bool, error) {
	if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-arrears:' || $1::text, 0))`, b.TenantID); err != nil {
		return false, err
	}
	var paid bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_run_leave_encashments a
		JOIN payroll_run_leave_encashments o ON (o.closing_line_id = a.closing_line_id OR o.request_id = a.request_id) AND o.run_id <> a.run_id
		JOIN payroll_runs p ON p.tenant_id = o.tenant_id AND p.id = o.run_id
		WHERE a.run_id = $1 AND p.status IN ('approved', 'disbursed'))`, run).Scan(&paid)
	return paid, err
}
