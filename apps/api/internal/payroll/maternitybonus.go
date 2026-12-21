package payroll

// The maternity medical bonus (Z-29a; KL-141; owner decision 2026-12-16 F3; Code on Social Security
// 2020 s.64): Rs 3,500 or as notified, to a woman entitled to maternity benefit, where the employer
// provides no pre-natal confinement and post-natal care free of charge. The regular run of the month a
// birth's approved maternity leave starts pays the leave policy's amount (medical_bonus) as taxable
// one-time pay that is not wages; a later regular run pays it when the leave was approved after that
// month's run. Once a birth: its payslip code is MMB_ and the expected delivery date, and no run pays a
// code an approved or paid run, or an earlier month's live run, already carries for the person. Nothing
// is paid while the leave policy records free care (medical_bonus_free_care). Adoption and
// commissioning are left out: the bonus stands in for confinement care. Engineering defaults for the
// adviser to confirm (IMP-293).

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	openapi_types "github.com/oapi-codegen/runtime/types"
)

// loadMedicalBonuses fills each person's MedicalBonuses in a regular run.
func loadMedicalBonuses(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time, people map[string]*payrun.Employee) error {
	var amountText string
	var freeCare bool
	err := tx.QueryRow(ctx, `SELECT medical_bonus::text, medical_bonus_free_care FROM leave_policy_settings`).Scan(&amountText, &freeCare)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && freeCare) {
		return nil // no leave policy (every tenant has one, by trigger), or free care: no bonus
	}
	if err != nil {
		return err
	}
	amount, err := paise(amountText)
	if err != nil || amount <= 0 {
		return err
	}
	ids := make([]string, 0, len(people))
	for id := range people {
		ids = append(ids, id)
	}
	// Leave rows are read through app.payroll_maternity_births (migration 00166), as unpaid leave is.
	rows, err := tx.Query(ctx, `SELECT b.employee_id::text, b.delivery
		FROM app.payroll_maternity_births($4::uuid[], ($1::date + interval '1 month - 1 day')::date) b
		WHERE NOT EXISTS (SELECT 1 FROM payroll_run_line_items i
		    JOIN payroll_run_lines l ON l.tenant_id = i.tenant_id AND l.id = i.line_id
		    JOIN payroll_runs p ON p.tenant_id = l.tenant_id AND p.id = l.run_id
		    WHERE l.employee_id = b.employee_id AND p.id <> $2 AND i.code = $3 || to_char(b.delivery, 'YYYYMMDD')
		      AND (p.status IN ('approved', 'disbursed') OR p.period < $1::date))
		ORDER BY 1, 2`, period, run, payrun.MedicalBonusPrefix, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id string
		var due time.Time
		if err := rows.Scan(&id, &due); err != nil {
			return err
		}
		e := people[id]
		if e == nil {
			continue // not in this run
		}
		e.MedicalBonuses = append(e.MedicalBonuses, payrun.MedicalBonus{Code: payrun.MedicalBonusPrefix + due.Format("20060102"),
			Name: "Maternity medical bonus (expected delivery " + due.Format("2 Jan 2006") + ")", Amount: amount})
	}
	return rows.Err()
}
