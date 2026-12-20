package payroll

// A CTC that holds the employer's costs (IMP-189; owner decision 2026-12-16 item 7, BR-PAY-002; the
// Codex High finding on IMP-162). A structure records its basis (migration 00078). On the
// with_employer_costs basis a salary's CTC first reserves the employer's PF (EPF and EPS) when the
// company deducts PF, the employer's ESI when it deducts ESI, counts it in CTC and the gross is
// covered, and the gratuity provision on Basic; the structure splits the gross that is left
// (structure.GrossFromCTC). The rules are the provisional dated statutory defaults on the effective
// month, as the run takes them; no compliance is claimed.

import (
	"context"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/structure"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// ctcReserve is what a with-employer-costs CTC holds by the company's settings, for the month of
// a date: PF and ESI amounts by the rules in force on the month's last day (as the run takes them),
// ESI coverage by the rule at the start of the contribution period. classes are the wage classes of
// the structure's lines, in their order.
// IMP-187: rules carry the company's PF wage ceiling; a month in which the ceiling changes reserves on
// the month-end ceiling for the whole month (the run splits it).
// Z-24 (D-16b): disabled says the employee is a person with a disability, covered by ESI to its own
// ceiling (₹25,000, D-10).
func ctcReserve(rules *statutory.Rules, s api.PayrollSettings, classes []string, on time.Time, disabled bool) (structure.Reserve, error) {
	gratuity, err := percentBP(s.GratuityPercent, "/gratuityPercent")
	if err != nil {
		return structure.Reserve{}, err
	}
	end := time.Date(on.Year(), on.Month()+1, 0, 0, 0, 0, 0, time.UTC)
	r := structure.Reserve{GratuityBP: gratuity}
	esi := s.EsiEnabled && s.CtcIncludesEmployerEsi
	if s.PfEnabled || esi {
		r.Costs = func(amounts []structure.Amount, gross statutory.Paise, covered bool) (statutory.Paise, statutory.Paise, error) {
			var wages, excluded, pf, employer statutory.Paise
			for i, a := range amounts {
				switch classes[i] {
				case payrun.ClassWages:
					wages += a.Monthly
				case payrun.ClassExcluded:
					excluded += a.Monthly
				}
			}
			if s.PfEnabled {
				p, err := rules.PF(statutory.CodeWages(wages, excluded, payrun.ExcludedShare), end)
				if err != nil {
					return 0, 0, err
				}
				pf = p.EmployerEPF + p.EPS
			}
			if covered {
				x, err := rules.ESI(gross, true, end)
				if err != nil {
					return 0, 0, err
				}
				employer = x.Employer
			}
			return pf, employer, nil
		}
	}
	if esi {
		from, _ := statutory.ESIPeriod(end)
		r.Covered = func(gross statutory.Paise) (bool, error) { return rules.ESICovered(gross, disabled, from) }
	}
	return r, nil
}

// lineClasses are the wage classes of a stored structure's lines, in their order.
func lineClasses(ctx context.Context, tx db.Tx, s api.SalaryStructure) ([]string, error) {
	ids := make([]string, len(s.Lines))
	for i, l := range s.Lines {
		ids[i] = l.ComponentId.String()
	}
	rows, err := tx.Query(ctx, `SELECT id::text, wage_class FROM salary_components WHERE id = ANY ($1::uuid[])`, ids)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	class := map[string]string{}
	for rows.Next() {
		var id, c string
		if err := rows.Scan(&id, &c); err != nil {
			return nil, err
		}
		class[id] = c
	}
	out := make([]string, len(ids))
	for i, id := range ids {
		out[i] = class[id]
	}
	return out, rows.Err()
}

// deriveGross splits an annual CTC on a with-employer-costs structure, by the company's settings and
// the rules for the month of the effective date.
func deriveGross(ctx context.Context, tx db.Tx, s api.SalaryStructure, lines []structure.Line, annual statutory.Paise, on time.Time, disabled bool) (structure.Derived, error) {
	settings, err := readSettings(ctx, tx)
	if err != nil {
		return structure.Derived{}, err
	}
	classes, err := lineClasses(ctx, tx, s)
	if err != nil {
		return structure.Derived{}, err
	}
	rules, err := payrollRules(ctx, tx)
	if err != nil {
		return structure.Derived{}, err
	}
	r, err := ctcReserve(rules, settings, classes, on, disabled)
	if err != nil {
		return structure.Derived{}, err
	}
	return structure.GrossFromCTC(annual, lines, r)
}
