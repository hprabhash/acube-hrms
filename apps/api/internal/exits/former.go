package exits

// Z-27f (owner decision D-14 (3); KL-111, AUTH-013): former-employee access. Sign-in ends on the
// last working day; HR may then invite the person, at their personal email, to read their own
// payslips, tax declaration and proofs, exit, letters and settlement statement for the months the
// exit settings give (12 by default) after the last working day. The database does the work
// (app.admin_grant_former_access, migration 00154); the session binding refuses a former
// employee every other operation (authn.FormerAllowed).

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitGrantFormerAccessResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitEndFormerAccessResponse(w http.ResponseWriter) error   { return x.Write(w) }

// DefaultFormerAccessMonths is D-14 (3)'s 12 months, used until the company sets another.
const DefaultFormerAccessMonths = 12

// formerAccessMonths is the company's setting, or the default.
func formerAccessMonths(ctx context.Context, tx db.Tx) (int, error) {
	var m *int
	err := tx.QueryRow(ctx, `SELECT former_access_months FROM exit_settings`).Scan(&m)
	if err != nil && !errors.Is(err, pgx.ErrNoRows) {
		return 0, err
	}
	if m == nil {
		return DefaultFormerAccessMonths, nil
	}
	return *m, nil
}

// formerAccessOf is the access HR gave last on the exit's employee, or nil.
func formerAccessOf(ctx context.Context, tx db.Tx, exitID openapi_types.UUID) (*api.FormerAccess, error) {
	var f api.FormerAccess
	var last time.Time
	err := tx.QueryRow(ctx, `SELECT u.email, a.granted_at, a.expires_at, ((a.expires_at AT TIME ZONE t.timezone) - interval '1 microsecond')::date,
		  i.accepted_at IS NOT NULL, a.ended_at, a.ended_at IS NULL AND a.expires_at > now()
		FROM former_employee_access a
		JOIN tenants t ON t.id = a.tenant_id
		JOIN users u ON u.tenant_id = a.tenant_id AND u.id = a.user_id
		JOIN invitations i ON i.tenant_id = a.tenant_id AND i.id = a.invitation_id
		WHERE a.employee_id = (SELECT employee_id FROM exit_cases WHERE id = $1)
		ORDER BY a.granted_at DESC, a.id DESC LIMIT 1`, exitID).
		Scan(&f.Email, &f.GrantedAt, &f.ExpiresAt, &last, &f.Accepted, &f.EndedAt, &f.Open)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	f.GrantedAt, f.ExpiresAt, f.LastDay = f.GrantedAt.UTC(), f.ExpiresAt.UTC(), openapi_types.Date{Time: last}
	if f.EndedAt != nil {
		t := f.EndedAt.UTC()
		f.EndedAt = &t
	}
	return &f, nil
}

// lwdEnded says whether the exit is confirmed and its final last working day is over.
func lwdEnded(x api.Exit, today time.Time) bool {
	ready := false
	for _, s := range letterReady {
		ready = ready || x.Status == s
	}
	return ready && x.FinalLastWorkingDay != nil && today.After(x.FinalLastWorkingDay.Time)
}

// GrantFormerAccess invites the former employee (exits.manage covering them, never one's own exit).
func (h *Handlers) GrantFormerAccess(ctx context.Context, req api.GrantFormerAccessRequestObject) (api.GrantFormerAccessResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	email := strings.TrimSpace(string(req.Body.PersonalEmail))
	var out *api.FormerAccess
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		r, err := managedExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		if !lwdEnded(r.x, now) {
			return module.Conflict("not_due", "Former-employee access is given after the last working day of a confirmed exit.")
		}
		months, err := formerAccessMonths(ctx, tx)
		if err != nil {
			return err
		}
		if !now.Before(r.x.FinalLastWorkingDay.Time.AddDate(0, months, 1)) {
			return module.Conflict("window_passed", "The months of former-employee access after the last working day have passed.")
		}
		var id openapi_types.UUID
		err = tx.QueryRow(ctx, `SELECT app.admin_grant_former_access($1, $2)`, req.ExitId, email).Scan(&id)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			// managedExit passed, so what the database refused is the email: another account's.
			return module.Conflict("email_taken", "This email belongs to another account. Ask for another personal email.")
		case db.StateInvalid:
			return module.Invalid("/personalEmail", "format", "Enter a valid email.")
		case "ACB02":
			return module.Conflict("mailer_unavailable", "Email can't be sent yet. Ask an org admin to set up email sending.")
		case "55000":
			return module.Conflict("not_due", "Former-employee access is given after the last working day of a confirmed exit.")
		default:
			return err
		}
		out, err = formerAccessOf(ctx, tx, req.ExitId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GrantFormerAccess200JSONResponse{Body: *out}, nil
}

// EndFormerAccess ends the open access early (409 not_open when there is none).
func (h *Handlers) EndFormerAccess(ctx context.Context, req api.EndFormerAccessRequestObject) (api.EndFormerAccessResponseObject, error) {
	var out *api.FormerAccess
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if _, err := managedExit(ctx, tx, req.ExitId); err != nil {
			return err
		}
		var ended bool
		if err := tx.QueryRow(ctx, `SELECT app.admin_end_former_access($1)`, req.ExitId).Scan(&ended); err != nil {
			return err
		}
		if !ended {
			return module.Conflict("not_open", "No former-employee access is open.")
		}
		var err error
		out, err = formerAccessOf(ctx, tx, req.ExitId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.EndFormerAccess200JSONResponse{Body: *out}, nil
}
