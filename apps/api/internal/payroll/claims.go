package payroll

import (
	"context"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// addClaims gives each person their verified reimbursement claims with an expense up to the
// month's end that no other approved or paid run has paid, in claim-number order (IMP-112). The
// claim keeps the tax treatment it was filed under; the engine taxes it by the person's regime.
func addClaims(ctx context.Context, tx db.Tx, run openapi_types.UUID, period time.Time, people map[string]*payrun.Employee) error {
	rows, err := tx.Query(ctx, `SELECT c.id, c.employee_id, t.code, t.name, c.amount::text, c.tax_treatment
		FROM reimbursement_claims c JOIN claim_types t ON t.tenant_id = c.tenant_id AND t.id = c.claim_type_id
		WHERE c.status = 'verified' AND c.expense_date < $2::date + interval '1 month'
		  AND NOT EXISTS (SELECT 1 FROM payroll_run_claim_payments x JOIN payroll_runs p ON p.tenant_id = x.tenant_id AND p.id = x.run_id
		                   WHERE x.tenant_id = c.tenant_id AND x.claim_id = c.id AND x.run_id <> $1 AND p.status IN ('approved', 'disbursed'))
		ORDER BY c.number`, run, period)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id, emp openapi_types.UUID
		var code, name, amount, treatment string
		if err := rows.Scan(&id, &emp, &code, &name, &amount, &treatment); err != nil {
			return err
		}
		e := people[emp.String()]
		if e == nil {
			continue
		}
		v, err := paise(amount)
		if err != nil {
			return err
		}
		e.Claims = append(e.Claims, payrun.ClaimDue{ID: id.String(), Code: code, Name: name, Amount: v, Treatment: treatment})
	}
	return rows.Err()
}
