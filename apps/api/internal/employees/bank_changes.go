package employees

// Bank account changes after an account is added (IMP-220, KL-83; provisional defaults recorded
// in BUSINESS_RULE_DECISIONS, "Bank account changes"). HR with employees.bank.manage covering the
// employee makes an open account primary, marks one verified (once), or closes one with a reason
// (never the primary; final). Nobody acts on their own record: the employee's path is a profile
// change request (IMP-142). The guard trigger of 00099 holds the same rules in the database.

import (
	"context"
	"errors"
	"strings"

	"github.com/jackc/pgx/v5"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// notOwn refuses a bank change on the caller's own employee record.
func notOwn(ctx context.Context, tx db.Tx, b db.Binding, employee openapi_types.UUID) error {
	var own bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE id = $1 AND user_id = $2)`, employee, b.UserID).Scan(&own); err != nil {
		return err
	}
	if own {
		return authn.Refuse(httpx.Refused("own_record", "You can't change bank accounts on your own record. Ask for the change from My profile."))
	}
	return nil
}

type bankRow struct {
	primary, verified, closed bool
}

// bankChange runs one change on an account of the employee: scope, own record and a lock first,
// then the account's state for the precondition, then the change and its audit.
func (h *Handlers) bankChange(ctx context.Context, employee, account openapi_types.UUID, audit string,
	change func(ctx context.Context, tx db.Tx, b db.Binding, row bankRow) error) error {
	return h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankManage, employee); err != nil {
			return err
		}
		if err := notOwn(ctx, tx, b, employee); err != nil {
			return err
		}
		if err := lockEmployee(ctx, tx, "bank", employee); err != nil {
			return err
		}
		var row bankRow
		err := tx.QueryRow(ctx, `SELECT is_primary, verified_at IS NOT NULL, closed_at IS NOT NULL
			FROM employee_bank_accounts WHERE id = $1 AND employee_id = $2 FOR UPDATE`, account, employee).
			Scan(&row.primary, &row.verified, &row.closed)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if row.closed {
			return module.Conflict("account_closed", "This account is closed and can't change")
		}
		if err := change(ctx, tx, b, row); err != nil {
			return module.Translate(err)
		}
		return db.RecordAudit(ctx, tx, b, audit, "employee", employee.String(), httpx.RequestIDFrom(ctx))
	})
}

func (h *Handlers) SetPrimaryBankAccount(ctx context.Context, req api.SetPrimaryBankAccountRequestObject) (api.SetPrimaryBankAccountResponseObject, error) {
	err := h.bankChange(ctx, req.EmployeeId, req.AccountId, "employee.bank_account_primary_set", func(ctx context.Context, tx db.Tx, _ db.Binding, row bankRow) error {
		if row.primary {
			return module.Conflict("already_primary", "This account is already the primary one")
		}
		// One statement, so the one-primary index never sees two.
		_, err := tx.Exec(ctx, `UPDATE employee_bank_accounts SET is_primary = (id = $1)
			WHERE employee_id = $2 AND closed_at IS NULL AND (is_primary OR id = $1)`, req.AccountId, req.EmployeeId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetPrimaryBankAccount204Response{}, nil
}

func (h *Handlers) VerifyBankAccount(ctx context.Context, req api.VerifyBankAccountRequestObject) (api.VerifyBankAccountResponseObject, error) {
	err := h.bankChange(ctx, req.EmployeeId, req.AccountId, "employee.bank_account_verified", func(ctx context.Context, tx db.Tx, b db.Binding, row bankRow) error {
		if row.verified {
			return module.Conflict("already_verified", "This account is already verified")
		}
		_, err := tx.Exec(ctx, `UPDATE employee_bank_accounts SET verified_at = now(), verified_by = $1 WHERE id = $2`, b.UserID, req.AccountId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.VerifyBankAccount204Response{}, nil
}

func (h *Handlers) CloseBankAccount(ctx context.Context, req api.CloseBankAccountRequestObject) (api.CloseBankAccountResponseObject, error) {
	reason := ""
	if req.Body != nil {
		reason = strings.TrimSpace(req.Body.Reason)
	}
	if reason == "" || len([]rune(reason)) > 200 {
		p, _, err := answer(ctx, module.Invalid("/reason", "required", "Say why the account is closed, in up to 200 characters."))
		return p, err
	}
	err := h.bankChange(ctx, req.EmployeeId, req.AccountId, "employee.bank_account_closed", func(ctx context.Context, tx db.Tx, b db.Binding, row bankRow) error {
		if row.primary {
			return module.Conflict("primary_account", "Make another account primary before closing this one")
		}
		_, err := tx.Exec(ctx, `UPDATE employee_bank_accounts SET closed_at = now(), closed_by = $1, close_reason = $2 WHERE id = $3`, b.UserID, reason, req.AccountId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CloseBankAccount204Response{}, nil
}
