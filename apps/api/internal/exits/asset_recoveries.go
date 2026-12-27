package exits

// UX-E-110 (owner decision D-78 (5), 2026-12-27; migration 00283): a device not returned is on exit
// clearance; HR who manage the exit may add a recovery for it to the final settlement by hand, with a
// note. Nothing is worked out or added by the system: the settlement engine recovers what HR entered
// after loans and advances within what is left of the deduction cap (package settlement). Provisional
// (BR-EXT-001).

import (
	"context"
	"errors"
	"math/big"
	"net/http"
	"strings"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitListExitAssetRecoveriesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAddExitAssetRecoveryResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitWithdrawExitAssetRecoveryResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

const recoveryColumns = `x.id, x.custody_id, x.asset_label, x.amount::text, x.note, x.status, u.display_name, x.added_at, x.withdrawn_at
	FROM exit_asset_recoveries x LEFT JOIN users u ON u.tenant_id = x.tenant_id AND u.id = x.added_by`

func scanRecovery(row pgx.Row) (api.ExitAssetRecovery, error) {
	var r api.ExitAssetRecovery
	var status string
	err := row.Scan(&r.Id, &r.CustodyId, &r.Asset, &r.Value, &r.Note, &status, &r.AddedBy, &r.AddedAt, &r.WithdrawnAt)
	r.Status = api.ExitAssetRecoveryStatus(status)
	return r, err
}

// recoveryOpen: a recovery may be added or withdrawn while the exit is neither withdrawn nor
// cancelled and its settlement is not approved (the database refuses otherwise too).
func recoveryOpen(ctx context.Context, tx db.Tx, x api.Exit) (bool, error) {
	if x.Status == api.ExitStatusWithdrawn || x.Status == api.ExitStatusCancelled {
		return false, nil
	}
	var approved bool
	err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_runs r WHERE r.exit_case_id = $1 AND r.kind = 'settlement'
		AND r.status IN ('approved', 'disbursed'))`, x.Id).Scan(&approved)
	return !approved, err
}

var errNotOpen = module.Conflict("not_open", "Recoveries are not changed on a withdrawn or cancelled exit, or once the settlement is approved.")

// ListExitAssetRecoveries: the devices still held, each with its recovery in force, and every recovery.
func (h *Handlers) ListExitAssetRecoveries(ctx context.Context, req api.ListExitAssetRecoveriesRequestObject) (api.ListExitAssetRecoveriesResponseObject, error) {
	out := api.ExitAssetRecoveries{Assets: []api.ExitHeldAsset{}, Recoveries: []api.ExitAssetRecovery{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		r, err := managedExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		if out.CanChange, err = recoveryOpen(ctx, tx, r.x); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+recoveryColumns+` WHERE x.exit_case_id = $1 ORDER BY x.added_at DESC, x.id DESC`, req.ExitId)
		if err != nil {
			return err
		}
		active := map[openapi_types.UUID]api.ExitAssetRecovery{}
		for rows.Next() {
			rec, err := scanRecovery(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out.Recoveries = append(out.Recoveries, rec)
			if rec.Status == api.ExitAssetRecoveryStatusActive {
				active[rec.CustodyId] = rec
			}
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		rows, err = tx.Query(ctx, `SELECT custody_id, asset_id, tag, name, category, assigned_on, purchase_value::text FROM app.exit_assets_held($1)`, req.ExitId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var a api.ExitHeldAsset
			if err := rows.Scan(&a.CustodyId, &a.AssetId, &a.Tag, &a.Name, &a.Category, &a.AssignedOn.Time, &a.PurchaseValue); err != nil {
				return err
			}
			if rec, ok := active[a.CustodyId]; ok {
				a.Recovery = &rec
			}
			out.Assets = append(out.Assets, a)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListExitAssetRecoveries200JSONResponse{Body: out}, nil
}

// AddExitAssetRecovery: HR's amount and note for a device the leaver still holds.
func (h *Handlers) AddExitAssetRecovery(ctx context.Context, req api.AddExitAssetRecoveryRequestObject) (api.AddExitAssetRecoveryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	note := strings.TrimSpace(req.Body.Note)
	amount, ok := new(big.Rat).SetString(req.Body.Value)
	var out api.ExitAssetRecovery
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := managedExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		if !ok || amount.Sign() <= 0 {
			return module.Invalid("/value", "range", "Enter a value above zero.")
		}
		if runes(note) < 3 || runes(note) > 300 {
			return module.Invalid("/note", "length", "Say why, in 3 to 300 characters.")
		}
		if open, err := recoveryOpen(ctx, tx, r.x); err != nil {
			return err
		} else if !open {
			return errNotOpen
		}
		var id openapi_types.UUID
		err = tx.QueryRow(ctx, `INSERT INTO exit_asset_recoveries (tenant_id, exit_case_id, employee_id, custody_id, amount, note)
			VALUES (app.current_tenant_id(), $1, $2, $3, $4::numeric, $5) RETURNING id`,
			req.ExitId, r.x.Employee.Id, req.Body.CustodyId, req.Body.Value, note).Scan(&id)
		switch db.SQLState(err) {
		case "":
		case db.StateUnique:
			return module.Conflict("recovery_exists", "A recovery for this device is already in force. Withdraw it first to change it.")
		case db.StateCheck:
			return module.Invalid("/custodyId", "not_held", "The leaver no longer holds this device.")
		case "55000":
			return errNotOpen
		default:
			return err
		}
		if out, err = scanRecovery(tx.QueryRow(ctx, `SELECT `+recoveryColumns+` WHERE x.id = $1`, id)); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "exit.asset_recovery_added", req.ExitId.String(),
			map[string]string{"recovery_id": id.String(), "custody_id": req.Body.CustodyId.String(), "value": out.Value})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddExitAssetRecovery201JSONResponse{Body: out, Headers: api.AddExitAssetRecovery201ResponseHeaders{
		ETag: module.Ptr(`"` + out.Id.String() + `"`), Location: module.Location("/hr/exits/%s/asset-recoveries", req.ExitId)}}, nil
}

// WithdrawExitAssetRecovery withdraws a recovery in force; it stays on record.
func (h *Handlers) WithdrawExitAssetRecovery(ctx context.Context, req api.WithdrawExitAssetRecoveryRequestObject) (api.WithdrawExitAssetRecoveryResponseObject, error) {
	var out api.ExitAssetRecovery
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := managedExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		var status string
		err = tx.QueryRow(ctx, `SELECT status FROM exit_asset_recoveries WHERE id = $1 AND exit_case_id = $2 FOR UPDATE`, req.RecoveryId, req.ExitId).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != string(api.ExitAssetRecoveryStatusActive) {
			return module.Conflict("not_active", "This recovery is already withdrawn.")
		}
		if open, err := recoveryOpen(ctx, tx, r.x); err != nil {
			return err
		} else if !open {
			return errNotOpen
		}
		_, err = tx.Exec(ctx, `UPDATE exit_asset_recoveries SET status = 'withdrawn' WHERE id = $1`, req.RecoveryId)
		switch db.SQLState(err) {
		case "":
		case "55000":
			return errNotOpen
		default:
			return err
		}
		if out, err = scanRecovery(tx.QueryRow(ctx, `SELECT `+recoveryColumns+` WHERE x.id = $1`, req.RecoveryId)); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "exit.asset_recovery_withdrawn", req.ExitId.String(), map[string]string{"recovery_id": req.RecoveryId.String()})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.WithdrawExitAssetRecovery200JSONResponse{Body: out}, nil
}
