package employees

// Bank accounts (HR-009, SEC-004) and invitations (HR-005) for an employee record. Bank
// account numbers are sealed with the field cipher (D4) bound to the row, so a ciphertext
// copied to another row does not open; only the last four digits are stored and answered.
// Migration 00020 limits the rows to the caller's branch scope in the database as well.

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"time"

	"github.com/google/uuid"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	bankView     = "employees.bank.view"
	bankManage   = "employees.bank.manage"
	invite       = "employees.invitations.create"
	ifscPattern  = `^[A-Z]{4}0[A-Z0-9]{6}$`
	bankContextV = "acube-bank-account-v1\x00"

	// invitationLifetime is the approved invitation_max_seconds (owner approval A12, D21,
	// 2026-12-10; db/security/install-approved-parameters.sql). The database checks it again.
	invitationLifetime = 604800 * time.Second
)

var ifsc = regexp.MustCompile(ifscPattern)

// bankNumberOK is owner decision D-28 (1): a bank account number is 9 to 18 digits.
func bankNumberOK(n string) bool {
	return len(n) >= 9 && len(n) <= 18 && strings.Trim(n, "0123456789") == ""
}

// BankAccountContext binds an account number's ciphertext to its company and row.
func BankAccountContext(tenantID, accountID string) []byte {
	return []byte(bankContextV + tenantID + "\x00" + accountID)
}

// ListEmployeeBankAccounts answers the accounts masked, primary first, and records the view.
func (h *Handlers) ListEmployeeBankAccounts(ctx context.Context, req api.ListEmployeeBankAccountsRequestObject) (api.ListEmployeeBankAccountsResponseObject, error) {
	out := []api.BankAccount{}
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankView); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankView, req.EmployeeId); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT id, account_holder_name, account_number_last4, ifsc, is_primary, verified_at, bank_name, branch_name, account_type,
			closed_at, close_reason
			FROM employee_bank_accounts WHERE employee_id = $1 ORDER BY is_primary DESC, closed_at IS NOT NULL, created_at, id`, req.EmployeeId)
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
		if err := rows.Err(); err != nil {
			return err
		}
		// D-80 (4): a read of someone else's bank details is a sensitive view.
		return db.RecordSensitiveRead(ctx, tx, b, "employee.bank_accounts_viewed", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx),
			"bank", req.EmployeeId.String(), nil)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListEmployeeBankAccounts200JSONResponse{Body: api.BankAccountList{Data: out}}, nil
}

// AddEmployeeBankAccount stores a new account, its number sealed; a primary one clears the
// flag on the others.
func (h *Handlers) AddEmployeeBankAccount(ctx context.Context, req api.AddEmployeeBankAccountRequestObject) (api.AddEmployeeBankAccountResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var a api.BankAccount
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, bankManage); err != nil {
			return err
		}
		if err := covered(ctx, tx, bankManage, req.EmployeeId); err != nil {
			return err
		}
		if err := notOwn(ctx, tx, b, req.EmployeeId); err != nil {
			return err
		}
		holder := strings.TrimSpace(in.AccountHolderName)
		if holder == "" || len([]rune(holder)) > 200 {
			return module.Invalid("/accountHolderName", "required", "Enter the account holder's name.")
		}
		number := ""
		if in.AccountNumber != nil {
			number = *in.AccountNumber
		}
		// Owner decision D-28 (1) (Z-43b0): 9 to 18 digits.
		if !bankNumberOK(number) {
			return module.Invalid("/accountNumber", "format", "Enter 9 to 18 digits.")
		}
		if !ifsc.MatchString(in.Ifsc) {
			return module.Invalid("/ifsc", "format", "Enter an IFSC such as HDFC0001234.")
		}
		id, err := uuid.NewV7()
		if err != nil {
			return err
		}
		sealed, err := h.Auth.Fields.Seal(BankAccountContext(b.TenantID, id.String()), []byte(number))
		if err != nil {
			return err
		}
		primary := in.IsPrimary != nil && *in.IsPrimary
		if err := lockEmployee(ctx, tx, "bank", req.EmployeeId); err != nil {
			return err
		}
		if primary {
			if _, err := tx.Exec(ctx, `UPDATE employee_bank_accounts SET is_primary = false WHERE employee_id = $1 AND is_primary`, req.EmployeeId); err != nil {
				return err
			}
		}
		if err := tx.QueryRow(ctx, `INSERT INTO employee_bank_accounts (id, tenant_id, employee_id, account_holder_name, account_number_ciphertext, account_number_last4, ifsc, is_primary)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING id, account_holder_name, account_number_last4, ifsc, is_primary, verified_at`,
			id, b.TenantID, req.EmployeeId, holder, sealed, number[len(number)-4:], in.Ifsc, primary).
			Scan(&a.Id, &a.AccountHolderName, &a.AccountNumberLast4, &a.Ifsc, &a.IsPrimary, &a.VerifiedAt); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "employee.bank_account_added", "employee", req.EmployeeId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddEmployeeBankAccount201JSONResponse{Body: a, Headers: api.AddEmployeeBankAccount201ResponseHeaders{
		Location: module.Location("/employees/%s/bank-accounts", req.EmployeeId)}}, nil
}

// InviteEmployee issues a sign-in invitation (HR-005) through the database's
// admin_issue_invitation: a new invited account with the work email, linked to the employee
// by admin_link_employee_user, or a re-issue to the invited account already linked, which
// revokes the earlier invitation. The database writes user.invited and the encrypted email.
func (h *Handlers) InviteEmployee(ctx context.Context, req api.InviteEmployeeRequestObject) (api.InviteEmployeeResponseObject, error) {
	var out api.Invitation
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, invite); err != nil {
			return err
		}
		// D-05: coverage by the employee's branch, a future joiner's first position included.
		var may bool
		if err := tx.QueryRow(ctx, `SELECT app.current_user_may_invite_employee($1)`, req.EmployeeId).Scan(&may); err != nil {
			return err
		}
		if !may {
			return module.NotFound()
		}
		if err := lockEmployee(ctx, tx, "invite", req.EmployeeId); err != nil {
			return err
		}
		var userID *openapi_types.UUID
		var work *string
		var status *string
		var name string
		if err := tx.QueryRow(ctx, `SELECT e.user_id, e.work_email, u.status, `+displayName+`
			FROM employees e LEFT JOIN users u ON u.tenant_id = e.tenant_id AND u.id = e.user_id WHERE e.id = $1`, req.EmployeeId).
			Scan(&userID, &work, &status, &name); err != nil {
			return err
		}
		// From the transaction's clock: the database caps the expiry at its now() plus the
		// maximum, and now() is when the transaction began, so the application's clock, read
		// later, could overshoot under load (a flaky 422 seen in the full suite).
		var expires time.Time
		if err := tx.QueryRow(ctx, `SELECT date_trunc('second', now()) + make_interval(secs => $1)`, int64(invitationLifetime/time.Second)).Scan(&expires); err != nil {
			return err
		}
		var inv openapi_types.UUID
		switch {
		case userID != nil && (status == nil || *status != "invited"):
			return module.Conflict("already_signed_in", "This person already has a sign-in account.")
		case userID != nil:
			if err := tx.QueryRow(ctx, `SELECT app.admin_issue_invitation($1, NULL, NULL, $2)`, *userID, expires).Scan(&inv); err != nil {
				return refusedInvitation(err)
			}
		case work == nil || strings.TrimSpace(*work) == "":
			return module.Conflict("no_work_email", "Add a work email before inviting this person.")
		default:
			// D-05: the first invitation, tied to the record: its work email and name, linked,
			// with the Employee role only (app.admin_invite_employee).
			if err := tx.QueryRow(ctx, `SELECT app.admin_invite_employee($1, $2)`, req.EmployeeId, expires).Scan(&inv); err != nil {
				return refusedInvitation(err)
			}
			var uid openapi_types.UUID
			if err := tx.QueryRow(ctx, `SELECT user_id FROM invitations WHERE id = $1`, inv).Scan(&uid); err != nil {
				return err
			}
			userID = &uid
		}
		var email string
		if err := tx.QueryRow(ctx, `SELECT u.email, i.expires_at FROM users u JOIN invitations i ON i.tenant_id = u.tenant_id AND i.user_id = u.id
			WHERE i.id = $1`, inv).Scan(&email, &out.ExpiresAt); err != nil {
			return err
		}
		out.UserId, out.Email = *userID, openapi_types.Email(email)
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.InviteEmployee202JSONResponse{Body: out}, nil
}

// lockEmployee serialises one kind of change to one employee until the transaction ends, so
// two concurrent adds of a primary account, or two invitations, run one after the other and
// the second sees the first (CL-S6B-1 #1, #3). The API role cannot lock employee rows.
func lockEmployee(ctx context.Context, tx db.Tx, kind string, id openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended($1 || ':' || $2::text, 0))`, "acube-employee-"+kind, id)
	return err
}

// refusedInvitation answers the database's refusal of an invitation (ACB04: the email is
// used by another account, in any company, or a new account needs an all-branch grant; the
// database gives one answer for every such case, so this does too).
func refusedInvitation(err error) error {
	if db.SQLState(err) == db.StateNotPermitted {
		return module.Conflict("invitation_refused", "This invitation can't be sent. The work email may already belong to another account.")
	}
	return err
}
