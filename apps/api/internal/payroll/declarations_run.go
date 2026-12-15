package payroll

// Tax declarations in payroll runs (IMP-105): each person's latest submitted declaration of
// the tax year chooses their regime and, under the old regime, the deductions the engine applies.
// IMP-137: once the tax year's proofs are due before the run's month ends, only verified proofs
// count for the sections that need one (80C items, house rent, home-loan interest), each at most
// the declared amount; a section without a verified proof counts as nil.

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// c80Sum is the SQL sum of the declared 80C items (Provident Fund comes from payroll).
const c80Sum = `(c80_fixed_deposit + c80_tuition + c80_nsc + c80_nss + c80_post_office + c80_infra_bonds + c80_nsc_interest
	+ c80_life_insurance + c80_elss + c80_nhb + c80_home_principal + c80_ppf + c80_pension_80ccc)`

// otherIncomeSum is the SQL sum of the declared income outside salary.
const otherIncomeSum = `(income_savings + income_deposits + income_rental + income_other)`

func addDeclarations(ctx context.Context, tx db.Tx, period time.Time, people map[string]*payrun.Employee, order []string) error {
	taxYear := taxYearStart(period).Year()
	rows, err := tx.Query(ctx, `SELECT DISTINCT ON (employee_id) employee_id, regime, `+c80Sum+`::text, home_loan_interest::text,
		       rent_monthly::text, rent_metro, `+otherIncomeSum+`::text, previous_income::text, previous_pf::text, previous_tds::text
		FROM tax_declaration_submissions
		WHERE tax_year = $1 AND employee_id = ANY ($2::uuid[])
		ORDER BY employee_id, submitted_at DESC, id DESC`, taxYear, order)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var emp openapi_types.UUID
		var regime, c80, loan, rent, other, prevIncome, prevPF, prevTDS string
		var metro bool
		if err := rows.Scan(&emp, &regime, &c80, &loan, &rent, &metro, &other, &prevIncome, &prevPF, &prevTDS); err != nil {
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		d := &payrun.Declaration{Regime: statutory.Regime(regime), Metro: metro}
		var errs [7]error
		d.Section80C, errs[0] = paise(c80)
		d.HomeLoanInterest, errs[1] = paise(loan)
		d.RentMonthly, errs[2] = paise(rent)
		d.OtherIncome, errs[3] = paise(other)
		d.PreviousIncome, errs[4] = paise(prevIncome)
		d.PreviousPF, errs[5] = paise(prevPF)
		d.PreviousTDS, errs[6] = paise(prevTDS)
		if err := errors.Join(errs[:]...); err != nil {
			return err
		}
		e.Declaration = d
	}
	if err := rows.Err(); err != nil {
		return err
	}
	rows.Close()
	return applyProofs(ctx, tx, period, taxYear, people, order)
}

// applyProofs replaces the declared amounts that need a proof by the verified ones (never more
// than declared) when the tax year's proofs are due before the run's month ends (IMP-137).
func applyProofs(ctx context.Context, tx db.Tx, period time.Time, taxYear int, people map[string]*payrun.Employee, order []string) error {
	var due time.Time
	err := tx.QueryRow(ctx, `SELECT proofs_due FROM tax_declaration_windows WHERE tax_year = $1`, taxYear).Scan(&due)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil
	} else if err != nil {
		return err
	}
	last := period.AddDate(0, 1, -1)
	if !due.Before(last) {
		return nil
	}
	verified := map[string]map[string]statutory.Paise{}
	rows, err := tx.Query(ctx, `SELECT employee_id, section, verified_amount::text FROM tax_proofs
		WHERE tax_year = $1 AND employee_id = ANY ($2::uuid[]) AND status = 'verified'`, taxYear, order)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var emp openapi_types.UUID
		var section, amount string
		if err := rows.Scan(&emp, &section, &amount); err != nil {
			return err
		}
		p, err := paise(amount)
		if err != nil {
			return err
		}
		if verified[emp.String()] == nil {
			verified[emp.String()] = map[string]statutory.Paise{}
		}
		verified[emp.String()][section] = p
	}
	if err := rows.Err(); err != nil {
		return err
	}
	for id, e := range people {
		d := e.Declaration
		if d == nil || d.Regime != statutory.RegimeOld {
			continue
		}
		v := verified[id]
		d.Section80C = min(d.Section80C, v["c80"])
		d.HomeLoanInterest = min(d.HomeLoanInterest, v["home_loan"])
		d.RentMonthly = min(d.RentMonthly*12, v["hra"]) / 12
	}
	return nil
}
