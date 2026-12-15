package payroll

// Unlocking an approved payroll run (PAY-005, BR-APR-001, IMP-098), provisional rules under the
// owner's directives to go with recommended defaults:
//
//   - A payroll.runs.manage holder asks, with a reason; a payroll.runs.approve holder who did
//     not ask approves or declines (with a note). One open request a run.
//   - Only an approved run: not a paid one, not once its bank advice is exported or a held
//     salary released, and not while a later run is approved or paid. Checked when asked and
//     again when approved.
//   - Approval returns the run to draft, to be computed and approved again. A run computed
//     before an earlier run of its tax year was unlocked is computed again before approval.
//
// Migration 00041 enforces the same rules in the database.

import (
	"context"
	"errors"
	"strings"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// lifecycleLock serialises approving runs and unlocking them in one company (Codex review of
// IMP-098): unlocking one run and approving a later one lock different rows, so each takes
// this lock before checking the other. Migration 00041 takes the same lock in the database.
func lifecycleLock(ctx context.Context, tx db.Tx, b db.Binding) error {
	_, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('payroll-lifecycle:' || $1::text, 0))`, b.TenantID)
	return err
}

// unlockable locks the run and says why it cannot be unlocked, if it cannot.
func unlockable(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	_, status, err := openRun(ctx, tx, id)
	if err != nil {
		return err
	}
	switch status {
	case "disbursed":
		return module.Conflict("run_paid", "This run is marked paid, so it stays locked. Correct it through arrears or an off-cycle run.")
	case "draft", "computed":
		return module.Conflict("not_approved", "Only an approved run is unlocked. This one is open for changes.")
	}
	var advice, released, later bool
	if err := tx.QueryRow(ctx, `SELECT
		EXISTS (SELECT 1 FROM payroll_bank_advices a WHERE a.run_id = r.id),
		EXISTS (SELECT 1 FROM payroll_hold_releases x WHERE x.run_id = r.id),
		EXISTS (SELECT 1 FROM payroll_runs o WHERE o.id <> r.id AND o.status IN ('approved', 'disbursed')
		          AND (o.period > r.period OR (o.period = r.period AND o.approved_at > r.approved_at)))
		FROM payroll_runs r WHERE r.id = $1`, id).Scan(&advice, &released, &later); err != nil {
		return err
	}
	switch {
	case advice:
		return module.Conflict("bank_advice_exported", "The bank advice for this run has been exported, so it stays locked. Correct it through arrears or an off-cycle run.")
	case released:
		return module.Conflict("hold_released", "A held salary in this run has been released for payment, so it stays locked. Correct it through arrears or an off-cycle run.")
	case later:
		return module.Conflict("later_run_approved", "A later payroll run has been approved, and its tax was worked out from this one, so this run stays locked.")
	}
	return nil
}

// openUnlock is the run's open request and whether the caller made it. The caller has locked
// the run (openRun), which serialises decisions; FOR UPDATE here would hide the request from
// its own requester, whom the update policy excludes, and turn 403 into 409.
func openUnlock(ctx context.Context, tx db.Tx, run openapi_types.UUID) (openapi_types.UUID, bool, error) {
	var id openapi_types.UUID
	var mine bool
	err := tx.QueryRow(ctx, `SELECT id, requested_by = app.current_user_id() FROM payroll_run_unlocks
		WHERE run_id = $1 AND status = 'pending'`, run).Scan(&id, &mine)
	if errors.Is(err, pgx.ErrNoRows) {
		return id, false, module.Conflict("no_unlock_request", "Nobody has asked to unlock this run.")
	}
	return id, mine, err
}

func text(s, pointer, missing string) (string, error) {
	s = strings.TrimSpace(s)
	if n := utf8.RuneCountInString(s); n < 3 || n > 300 {
		return "", module.Invalid(pointer, "length", missing)
	}
	return s, nil
}

func runResult(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.PayrollRunDetail, error) {
	r, err := readRun(ctx, tx, id)
	if err != nil {
		return api.PayrollRunDetail{}, err
	}
	return detail(ctx, tx, r)
}

// notifyUnlockDecided tells the requester that another approver decided their unlock request (IMP-135).
func notifyUnlockDecided(ctx context.Context, tx db.Tx, id openapi_types.UUID) error {
	var by *string
	if err := tx.QueryRow(ctx, `SELECT requested_by::text FROM payroll_run_unlocks WHERE id = $1`, id).Scan(&by); err != nil || by == nil {
		return err
	}
	return module.Notify(ctx, tx, module.Notice{Type: "payroll.unlock_decided", Users: []string{*by}, Email: true})
}

func (h *Handlers) RequestPayrollRunUnlock(ctx context.Context, req api.RequestPayrollRunUnlockRequestObject) (api.RequestPayrollRunUnlockResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.PayrollRunDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsManage); err != nil {
			return err
		}
		if err := lifecycleLock(ctx, tx, b); err != nil {
			return err
		}
		if err := unlockable(ctx, tx, req.RunId); err != nil {
			return err
		}
		reason, err := text(req.Body.Reason, "/reason", "Say why the run must change, in 3 to 300 characters.")
		if err != nil {
			return err
		}
		var pending bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_run_unlocks WHERE run_id = $1 AND status = 'pending')`, req.RunId).Scan(&pending); err != nil {
			return err
		}
		if pending {
			return module.Conflict("unlock_pending", "Someone has already asked to unlock this run. An approver decides it.")
		}
		if _, err := tx.Exec(ctx, `INSERT INTO payroll_run_unlocks (tenant_id, run_id, reason) VALUES ($1, $2, $3)`,
			b.TenantID, req.RunId, reason); err != nil {
			return err
		}
		approvers, err := module.Holders(ctx, tx, codeRunsApprove, nil)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "payroll.unlock_requested", Users: module.Without(approvers, b.UserID), Email: true}); err != nil {
			return err
		}
		if out, err = runResult(ctx, tx, req.RunId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.unlock_requested", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RequestPayrollRunUnlock200JSONResponse{Body: out}, nil
}

func (h *Handlers) ApprovePayrollRunUnlock(ctx context.Context, req api.ApprovePayrollRunUnlockRequestObject) (api.ApprovePayrollRunUnlockResponseObject, error) {
	var out api.PayrollRunDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsApprove); err != nil {
			return err
		}
		if err := lifecycleLock(ctx, tx, b); err != nil {
			return err
		}
		if _, _, err := openRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		id, mine, err := openUnlock(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if mine {
			return module.Refuse(httpx.Refused("maker_checker", "You asked to unlock this run, so another approver decides."))
		}
		if err := unlockable(ctx, tx, req.RunId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_run_unlocks SET status = 'approved' WHERE id = $1`, id); err != nil {
			return err
		}
		if err := notifyUnlockDecided(ctx, tx, id); err != nil {
			return err
		}
		if out, err = runResult(ctx, tx, req.RunId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.unlocked", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ApprovePayrollRunUnlock200JSONResponse{Body: out}, nil
}

func (h *Handlers) DeclinePayrollRunUnlock(ctx context.Context, req api.DeclinePayrollRunUnlockRequestObject) (api.DeclinePayrollRunUnlockResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.PayrollRunDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeRunsApprove); err != nil {
			return err
		}
		if _, _, err := openRun(ctx, tx, req.RunId); err != nil {
			return err
		}
		id, mine, err := openUnlock(ctx, tx, req.RunId)
		if err != nil {
			return err
		}
		if mine {
			return module.Refuse(httpx.Refused("maker_checker", "You asked to unlock this run, so another approver decides."))
		}
		note, err := text(req.Body.Note, "/note", "Say why the unlock is declined, in 3 to 300 characters.")
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE payroll_run_unlocks SET status = 'declined', decision_note = $2 WHERE id = $1`, id, note); err != nil {
			return err
		}
		if err := notifyUnlockDecided(ctx, tx, id); err != nil {
			return err
		}
		if out, err = runResult(ctx, tx, req.RunId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_run.unlock_declined", "payroll_run", req.RunId.String())
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.DeclinePayrollRunUnlock200JSONResponse{Body: out}, nil
}

// earlierRunUnlocked: an earlier run of the tax year was unlocked after this run was last
// computed, so this run's year-to-date figures may be out of date (IMP-098).
func earlierRunUnlocked(ctx context.Context, tx db.Tx, run openapi_types.UUID) (bool, error) {
	var changed bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (
		SELECT 1 FROM payroll_run_unlocks u
		JOIN payroll_runs o ON o.id = u.run_id
		JOIN payroll_runs r ON r.id = $1
		WHERE u.status = 'approved' AND u.decided_at > r.computed_at AND o.id <> r.id
		  AND o.period <= r.period
		  AND o.period >= make_date(extract(year FROM r.period - interval '3 months')::int, 4, 1))`, run).Scan(&changed)
	return changed, err
}
