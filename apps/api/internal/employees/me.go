package employees

// The signed-in person's own records (S6c; PORT-002, HR-009): their account and employee
// record, and their bank accounts, masked. Permission "self": any signed-in user, for their
// own records only. Self-service edits wait for BR-APR-001 (HR-008).

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// GetMyProfile answers the caller's account and, when one is linked, their employee record
// with today's position.
func (h *Handlers) GetMyProfile(ctx context.Context, _ api.GetMyProfileRequestObject) (api.GetMyProfileResponseObject, error) {
	var out api.MyProfile
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var addr string
		if err := tx.QueryRow(ctx, `SELECT id, email, display_name FROM users WHERE id = $1`, b.UserID).
			Scan(&out.User.Id, &addr, &out.User.DisplayName); err != nil {
			return err
		}
		out.User.Email = *email(&addr)
		var s api.EmployeeSummary
		var work *string
		var status string
		var pr positionRow
		err := tx.QueryRow(ctx, `SELECT e.id, e.employee_code, e.first_name, e.last_name, e.preferred_name, `+displayName+`,
			e.work_email, e.status, `+positionCols+`
			FROM employees e`+positionJoin+` WHERE e.user_id = $1`, b.UserID).
			Scan(append([]any{&s.Id, &s.EmployeeCode, &s.FirstName, &s.LastName, &s.PreferredName, &s.DisplayName, &work, &status}, pr.dest()...)...)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		s.WorkEmail, s.Status, s.Position = email(work), api.EmployeeStatus(status), pr.summary()
		out.Employee = &s
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyProfile200JSONResponse{Body: out}, nil
}

// ListMyBankAccounts answers the caller's own accounts, masked, primary first (00021 lets a
// person read their own rows); none when no employee record is linked.
func (h *Handlers) ListMyBankAccounts(ctx context.Context, _ api.ListMyBankAccountsRequestObject) (api.ListMyBankAccountsResponseObject, error) {
	out := []api.BankAccount{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT a.id, a.account_holder_name, a.account_number_last4, a.ifsc, a.is_primary, a.verified_at
			FROM employee_bank_accounts a JOIN employees e ON e.tenant_id = a.tenant_id AND e.id = a.employee_id
			WHERE e.user_id = $1 ORDER BY a.is_primary DESC, a.created_at, a.id`, b.UserID)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a api.BankAccount
			if err := rows.Scan(&a.Id, &a.AccountHolderName, &a.AccountNumberLast4, &a.Ifsc, &a.IsPrimary, &a.VerifiedAt); err != nil {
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
