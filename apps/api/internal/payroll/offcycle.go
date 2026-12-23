package payroll

// Off-cycle runs (PAY-005, IMP-092): one-time pay outside the monthly run. Only the people
// with one-time pay in the run are computed, with payrun.ComputeOffCycle; TDS is the tax at
// the margin of a projection rebuilt from what approved runs paid this tax year and the
// regular salary still to be paid (payrun.OffCycleProjection). PF is charged only on the headroom
// the month's approved runs left under the ceiling (IMP-193, M1); a run computed before another run of
// the month is approved shows its inputs changed (earlier_pay) and is computed again before approval.

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func computeOffCycle(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, period time.Time, s payrun.Settings) error {
	people := map[string]*payrun.Employee{}
	codes := map[string]string{}
	var order []string
	// IMP-193 (L1): the gender too, for a state whose professional tax has a women's table.
	rows, err := tx.Query(ctx, `SELECT DISTINCT e.id, e.employee_code, e.joining_date, e.exit_date, e.birth_date, e.gender IS NOT DISTINCT FROM 'female'
		FROM payroll_run_variable v JOIN employees e ON e.tenant_id = v.tenant_id AND e.id = v.employee_id
		WHERE v.run_id = $1 AND NOT app.joiner_never_joined(e.id) ORDER BY e.employee_code`, run) // IMP-121: paid once joined
	if err != nil {
		return err
	}
	for rows.Next() {
		var id openapi_types.UUID
		var code string
		e := &payrun.Employee{}
		if err := rows.Scan(&id, &code, &e.Joined, &e.Exited, &e.Born, &e.Female); err != nil {
			rows.Close()
			return err
		}
		e.ID = id.String()
		people[e.ID], codes[e.ID] = e, code
		order = append(order, e.ID)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	if len(order) == 0 {
		return module.Conflict("no_inputs", "Add one-time pay to the off-cycle run before computing it.")
	}
	if _, err := loadInputs(ctx, tx, run, period, people, order); err != nil {
		return err
	}

	// What approved runs of any kind paid this tax year up to this month, this run aside, and
	// whether this month's monthly run is already approved (its salary is then in that sum). IMP-193
	// (M1): and the PF wages the month's approved runs of any kind charged, for the ceiling's headroom;
	// and the gross this professional-tax half-year so far, for a half-yearly state's projection (the
	// review of IMP-193; as computeRegular reads it).
	rows, err = tx.Query(ctx, `SELECT l.employee_id, sum(l.taxable)::text, sum(l.tds)::text, sum(l.pt)::text,
		coalesce(sum(coalesce(l.pf_edli_wages, l.pf_wages)) FILTER (WHERE p.period = $2), 0)::text,
		coalesce(sum(l.gross - l.reimbursed) FILTER (WHERE p.period >= $5), 0.00)::text,
		coalesce(sum(l.pf_wages) FILTER (WHERE p.period = $2), 0)::text
		FROM payroll_run_lines l JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		WHERE p.status IN ('approved', 'disbursed') AND p.period >= $1 AND p.period <= $2 AND p.id <> $3
		  AND l.employee_id = ANY ($4::uuid[])
		GROUP BY l.employee_id`, taxYearStart(period), period, run, order, halfYearStart(period))
	if err != nil {
		return err
	}
	for rows.Next() {
		var emp openapi_types.UUID
		// Z-21c: the capped (EDLI) wages and the PF wages charged in full.
		var taxable, tds, pt, pfWages, half, pfFull string
		if err := rows.Scan(&emp, &taxable, &tds, &pt, &pfWages, &half, &pfFull); err != nil {
			rows.Close()
			return err
		}
		e := people[emp.String()]
		var errs [6]error
		e.YTD.Taxable, errs[0] = paise(taxable)
		e.YTD.TDS, errs[1] = paise(tds)
		e.YTD.PT, errs[2] = paise(pt) // IMP-191 (F1)
		e.PFWagesCharged, errs[3] = paise(pfWages)
		e.YTD.HalfGross, errs[4] = paise(half)
		e.PFFullCharged, errs[5] = paise(pfFull)
		if err := errors.Join(errs[:]...); err != nil {
			rows.Close()
			return err
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	// Z-43e (IMP-356): and what the earlier system paid this tax year, before ACUBE.
	if err := addOpeningYTD(ctx, tx, period, people, order); err != nil {
		return err
	}
	var monthPaid bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_runs WHERE period = $1 AND kind = 'regular'
		AND status IN ('approved', 'disbursed'))`, period).Scan(&monthPaid); err != nil {
		return err
	}

	// IMP-187: with the company's PF wage ceiling.
	rules, err := payrollRules(ctx, tx)
	if err != nil {
		return err
	}
	var l lineArrays
	var it itemArrays
	for _, id := range order {
		e := people[id]
		line, err := payrun.ComputeOffCycle(rules, period, s, *e, payrun.OffCycleProjection(period, *e, monthPaid), monthPaid)
		if errors.Is(err, payrun.ErrInput) {
			return module.Conflict("invalid_inputs", fmt.Sprintf("The one-time pay for %s cannot be computed. Check this run's changes.", codes[id]))
		}
		if err != nil {
			return err
		}
		lineID, err := uuid.NewV7()
		if err != nil {
			return err
		}
		l.add(lineID.String(), "", line, e.PANLast5)
		for i, x := range line.Items {
			it.add(lineID.String(), x, i+1)
		}
	}
	return storeLines(ctx, tx, b, run, l, it, arrearArrays{}, partArrays{})
}
