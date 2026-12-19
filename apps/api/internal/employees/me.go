package employees

// The signed-in person's own records (S6c; PORT-002, HR-009): their account and employee
// record, and their bank accounts, masked. Permission "self": any signed-in user, for their
// own records only. Contact edits and change requests are in changes.go (IMP-142, HR-008).

import (
	"context"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// GetMyProfile answers the caller's account and, when one is linked, their employee record
// with today's position.
func (h *Handlers) GetMyProfile(ctx context.Context, _ api.GetMyProfileRequestObject) (api.GetMyProfileResponseObject, error) {
	var out api.MyProfile
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, v, err = readMyProfile(ctx, tx, b)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	// The ETag is the employee record's version, for updateMyContact (IMP-142); none without one.
	var etag *string
	if out.Employee != nil {
		etag = module.Ptr(module.ETag(v))
	}
	return api.GetMyProfile200JSONResponse{Body: out, Headers: api.GetMyProfile200ResponseHeaders{ETag: etag}}, nil
}

// ListMyBankAccounts answers the caller's own accounts, masked, primary first (00021 lets a
// person read their own rows); none when no employee record is linked.
func (h *Handlers) ListMyBankAccounts(ctx context.Context, _ api.ListMyBankAccountsRequestObject) (api.ListMyBankAccountsResponseObject, error) {
	out := []api.BankAccount{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT a.id, a.account_holder_name, a.account_number_last4, a.ifsc, a.is_primary, a.verified_at, a.bank_name, a.branch_name, a.account_type,
			a.closed_at, a.close_reason
			FROM employee_bank_accounts a JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
			WHERE e.user_id = $1 ORDER BY a.is_primary DESC, a.closed_at IS NOT NULL, a.created_at, a.id`, b.UserID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			a, err := scanBank(rows)
			if err != nil {
				return err
			}
			out = append(out, a)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyBankAccounts200JSONResponse{Body: api.BankAccountList{Data: out}}, nil
}

// scanBank reads an account's masked columns, the IMP-142 bank, branch and account type, and
// when and why it was closed (IMP-220).
func scanBank(row interface{ Scan(...any) error }) (api.BankAccount, error) {
	var a api.BankAccount
	var kind *string
	err := row.Scan(&a.Id, &a.AccountHolderName, &a.AccountNumberLast4, &a.Ifsc, &a.IsPrimary, &a.VerifiedAt, &a.BankName, &a.BranchName, &kind, &a.ClosedAt, &a.CloseReason)
	if kind != nil {
		a.AccountType = module.Ptr(api.AccountType(*kind))
	}
	return a, err
}
