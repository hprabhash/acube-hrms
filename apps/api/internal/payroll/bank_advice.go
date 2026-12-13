package payroll

// The bank advice of an approved or paid run (PAY-011, IMP-088): each line's net pay, except
// held salaries, into the employee's primary account, with the account number in full.
//
// The first export fixes the batch: it records the advice and, per employee, the account and
// the amount (migration 00032). Every later export reads those rows back, so a retry repeats
// the same batch to the same accounts, even if an employee's primary account has changed
// since; one run never has two payment files. Account numbers are opened only here, from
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
		adviceID, err := adviceOf(ctx, tx, b, req.RunId, period)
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

// adviceOf returns the run's advice, recording it and its payments on the first export.
func adviceOf(ctx context.Context, tx db.Tx, b db.Binding, run openapi_types.UUID, period time.Time) (uuid.UUID, error) {
	var id uuid.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM payroll_bank_advices WHERE run_id = $1`, run).Scan(&id)
	if err == nil || !errors.Is(err, pgx.ErrNoRows) {
		return id, err
	}
	type pay struct {
		employee uuid.UUID
		net      string
		account  *uuid.UUID
	}
	rows, err := tx.Query(ctx, `SELECT employee_id, net::text FROM payroll_run_lines
		WHERE run_id = $1 AND NOT held AND error IS DISTINCT FROM 'no_salary' AND net > 0`, run)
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
	if _, err := tx.Exec(ctx, `INSERT INTO payroll_bank_advices (tenant_id, id, run_id, reference) VALUES ($1, $2, $3, $4)`,
		b.TenantID, id, run, ref); err != nil {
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
	if err := tx.QueryRow(ctx, `SELECT a.reference, a.run_id, to_char(r.period, 'YYYY-MM'), r.pay_date, a.created_at, u.display_name,
		(SELECT count(*)::int FROM payroll_bank_advice_payments p WHERE p.advice_id = a.id),
		(SELECT coalesce(sum(p.amount), 0.00)::text FROM payroll_bank_advice_payments p WHERE p.advice_id = a.id)
		FROM payroll_bank_advices a
		JOIN payroll_runs r ON r.tenant_id = a.tenant_id AND r.id = a.run_id
		JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.created_by
		WHERE a.id = $1`, id).Scan(&a.Reference, &a.RunId, &a.Period, &payDate, &a.CreatedAt, &a.CreatedBy, &a.Count, &a.Total); err != nil {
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
