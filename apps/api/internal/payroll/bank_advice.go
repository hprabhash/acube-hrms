package payroll

// The bank advice of an approved or paid run (PAY-011, IMP-088): each line's net pay, except
// held salaries, into the employee's primary account, with the account number in full.
//
// The first export fixes batch 1: it records the advice and, per employee, the account and
// the amount (migration 00032). A later export reads the latest batch back, so a retry repeats
// the same batch to the same accounts, even if an employee's primary account has changed
// since. Only when a held salary has been released since (IMP-090, migration 00033) does an
// export make the next batch, paying just those; nobody is paid twice in a run. Account
// numbers are opened only here, from
// employee_bank_accounts, whose policies need bank-detail access covering each employee
// (HR-009): when the caller's does not cover everyone paid, nothing is exported (bank_scope).

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/employees"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

var errBankScope = module.Refuse(httpx.Refused("bank_scope",
	"Your access to bank details does not cover everyone paid in this run, so nothing was exported."))

func (h *Handlers) ExportPayrollBankAdvice(ctx context.Context, req api.ExportPayrollBankAdviceRequestObject) (api.ExportPayrollBankAdviceResponseObject, error) {
	var out api.BankAdvice
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		// Locking the run makes concurrent first exports wait for one another.
		period, status, err := openRun(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if status != "approved" && status != "disbursed" {
			return module.Conflict("not_approved", "The bank advice is ready once the run is approved.")
		}
		adviceID, err := nextAdvice(ctx, tx, b, req.RunId, period)
		if err != nil {
			return err
		}
		if out, err = h.readAdvice(ctx, tx, b, adviceID); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.bank_advice_exported", "payroll_run", req.RunId.String())
	})
	if p, ok, err := runAnswer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ExportPayrollBankAdvice200JSONResponse{Body: out}, nil
}

// nextAdvice returns the batch this export answers with. When someone due is in no batch yet
// (on the first export, everyone not held; later, salaries released since), it records a new
// batch and its payments; otherwise it returns the latest batch.
func nextAdvice(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, period time.Time) (uuid.UUID, error) {
	var id uuid.UUID
	var last int
	err := tx.QueryRow(ctx, `SELECT id, sequence FROM payroll_bank_advices WHERE run_id = $1 ORDER BY sequence DESC LIMIT 1`, run).Scan(&id, &last)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return id, err
	}
	type pay struct {
		employee uuid.UUID
		net      string
		account  *uuid.UUID
	}
	rows, err := tx.Query(ctx, `SELECT l.employee_id, l.net::text FROM payroll_run_lines l
		LEFT JOIN payroll_hold_releases x ON x.tenant_id = l.tenant_id AND x.run_id = l.run_id AND x.employee_id = l.employee_id
		WHERE l.run_id = $1 AND (NOT l.held OR x.employee_id IS NOT NULL) AND l.error IS DISTINCT FROM 'no_salary' AND l.net > 0
		  AND NOT EXISTS (SELECT 1 FROM payroll_bank_advice_payments p
		                    JOIN payroll_bank_advices a ON a.tenant_id = p.tenant_id AND a.id = p.advice_id
		                   WHERE a.run_id = l.run_id AND p.employee_id = l.employee_id)`, run)
	if err != nil {
		return id, err
	}
	pays, err := pgx.CollectRows(rows, func(r pgx.CollectableRow) (*pay, error) {
		p := &pay{}
		return p, r.Scan(&p.employee, &p.net)
	})
	if err != nil {
		return id, err
	}
	if len(pays) == 0 {
		if last > 0 {
			return id, nil
		}
		// No empty batch: a bank file paying nobody is never recorded (IMP-090).
		return id, module.Conflict("all_held", "Everyone due pay in this run is on hold, so there is nothing to export. Release a salary first.")
	}
	ids := make([]uuid.UUID, len(pays))
	for i, p := range pays {
		ids[i] = p.employee
	}
	// Policies show only the accounts the caller's bank-detail access covers.
	rows, err = tx.Query(ctx, `SELECT employee_id, id FROM employee_bank_accounts WHERE employee_id = ANY ($1) AND is_primary`, ids)
	if err != nil {
		return id, err
	}
	seen := map[uuid.UUID]uuid.UUID{}
	for rows.Next() {
		var e, a uuid.UUID
		if err := rows.Scan(&e, &a); err != nil {
			rows.Close()
			return id, err
		}
		seen[e] = a
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return id, err
	}
	for _, p := range pays {
		a, ok := seen[p.employee]
		if !ok {
			// Approval needs an account for everyone paid, and accounts are never removed, so an
			// account the caller cannot see is outside their bank-detail access.
			return id, errBankScope
		}
		p.account = &a
	}
	if id, err = uuid.NewV7(); err != nil {
		return id, err
	}
	ref := fmt.Sprintf("SAL-%s-%s", period.Format("200601"), strings.ToUpper(strings.ReplaceAll(id.String(), "-", "")[24:]))
	if _, err := tx.Exec(ctx, `INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference, sequence) VALUES ($1, $2, $3, $4, $5)`,
		b.TenantID, id, run, ref, last+1); err != nil {
		return id, err
	}
	for _, p := range pays {
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_bank_advice_payments (tenant_id, advice_id, employee_id, bank_account_id, amount)
			VALUES ($1, $2, $3, $4, $5)`, b.TenantID, id, p.employee, *p.account, p.net); err != nil {
			return id, err
		}
	}
	return id, nil
}

// readAdvice reads the recorded batch and opens each account number.
func (h *Handlers) readAdvice(ctx context.Context, tx db.Tx, b db.Binding, id uuid.UUID) (api.BankAdvice, error) {
	a := api.BankAdvice{Payments: []api.BankPayment{}}
	var payDate time.Time
	if err := tx.QueryRow(ctx, `SELECT a.reference, a.sequence, a.run_id, to_char(r.period, 'YYYY-MM'), r.pay_date, a.created_at, u.display_name,
		(SELECT count(*)::int FROM payroll_bank_advice_payments p WHERE p.advice_id = a.id),
		(SELECT coalesce(sum(p.amount), 0.00)::text FROM payroll_bank_advice_payments p WHERE p.advice_id = a.id)
		FROM payroll_bank_advices a
		JOIN payroll_runs r ON r.tenant_id = a.tenant_id AND r.id = a.run_id
		JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.created_by
		WHERE a.id = $1`, id).Scan(&a.Reference, &a.Sequence, &a.RunId, &a.Period, &payDate, &a.CreatedAt, &a.CreatedBy, &a.Count, &a.Total); err != nil {
		return a, err
	}
	a.PayDate = openapi_types.Date{Time: payDate}
	rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, ba.id, ba.account_holder_name,
		ba.account_number_ciphertext, ba.ifsc, p.amount::text
		FROM payroll_bank_advice_payments p
		JOIN employees e ON e.tenant_id = p.tenant_id AND e.id = p.employee_id
		JOIN employee_bank_accounts ba ON ba.tenant_id = p.tenant_id AND ba.id = p.bank_account_id
		WHERE p.advice_id = $1 ORDER BY e.employee_code`, id)
	if err != nil {
		return a, err
	}
	defer rows.Close()
	for rows.Next() {
		var p api.BankPayment
		var account uuid.UUID
		var sealed []byte
		if err := rows.Scan(&p.Employee.Id, &p.Employee.Code, &p.Employee.Name, &account, &p.AccountHolderName, &sealed, &p.Ifsc, &p.NetPay); err != nil {
			return a, err
		}
		number, err := h.Auth.Fields.Open(employees.BankAccountContext(b.TenantID, account.String()), sealed)
		if err != nil {
			return a, fmt.Errorf("bank advice: an account number does not open: %w", err)
		}
		p.AccountNumber = string(number)
		a.Payments = append(a.Payments, p)
	}
	if err := rows.Err(); err != nil {
		return a, err
	}
	// The policies hide accounts outside the caller's bank-detail access: then a retry by
	// someone else must not export part of the batch.
	if len(a.Payments) != a.Count {
		return a, errBankScope
	}
	return a, nil
}
