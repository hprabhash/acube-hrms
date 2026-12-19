package activity

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// ---- Audit export (Z-09a; owner decision D-08; KL-90) ----

const auditExport = "audit.export"

// exportFailures are the words of a failed export's codes.
var exportFailures = map[string]string{
	"too_many_rows": "This period has more events than one export may hold. Choose a shorter period.",
	"failed":        "The export could not be made. Start it again.",
}

// readOperation reads an export its caller started; another's looks absent.
func readOperation(ctx context.Context, tx db.Tx, id string) (api.Operation, error) {
	var op api.Operation
	var kind, status string
	var errCode *string
	var fileID *openapi_types.UUID // set for a succeeded export
	var rows *int
	var expires *time.Time
	err := tx.QueryRow(ctx, `SELECT id, kind, status, created_at, completed_at, file_id, error_code, row_count, expires_at FROM app.get_export($1)`, id).
		Scan(&op.Id, &kind, &status, &op.CreatedAt, &op.CompletedAt, &fileID, &errCode, &rows, &expires)
	if errors.Is(err, pgx.ErrNoRows) {
		return op, module.NotFound()
	} else if err != nil {
		return op, err
	}
	op.Kind, op.Status = api.OperationKind(kind), api.OperationStatus(status)
	if status == "succeeded" && rows != nil && expires != nil && fileID != nil {
		op.Result = &struct {
			ExpiresAt time.Time          `json:"expiresAt"`
			FileId    openapi_types.UUID `json:"fileId"`
			RowCount  int                `json:"rowCount"`
		}{ExpiresAt: *expires, FileId: *fileID, RowCount: *rows}
	}
	if status == "failed" && errCode != nil {
		op.Error = &api.Problem{Type: "/problems/" + strings.ReplaceAll(*errCode, "_", "-"), Title: exportFailures[*errCode], Status: 422,
			Code: *errCode, RequestId: httpx.RequestIDFrom(ctx)}
	}
	return op, nil
}

func (h *Handlers) StartAuditExport(ctx context.Context, req api.StartAuditExportRequestObject) (api.StartAuditExportResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("activity: no body")
	}
	in := *req.Body
	var op api.Operation
	err := module.Translate(h.Auth.Session(ctx, db.Write, ratelimit.Export, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, auditExport); err != nil {
			return err
		}
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, auditExport).Scan(&all); err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		if !in.To.After(in.From) {
			return module.Invalid("/to", "invalid", "The end must be after the start.")
		}
		params := map[string]any{"from": in.From.UTC().Format(time.RFC3339Nano), "to": in.To.UTC().Format(time.RFC3339Nano)}
		if in.Action != nil {
			params["action"] = *in.Action
		}
		if in.EntityType != nil {
			params["entity_type"] = *in.EntityType
		}
		outcome, id, err := exports.Start(ctx, tx, b.TenantID, "audit_export", params)
		if err != nil {
			return err
		}
		switch outcome {
		case exports.Running:
			return module.Conflict("export_running", "Another export is running in this company. Try again when it finishes.")
		case exports.Limit:
			return module.Conflict("export_limit", "The daily export limit is reached. Try again tomorrow.")
		}
		if err := db.RecordAuditDetails(ctx, tx, b, "audit.export_started", "export", id, httpx.RequestIDFrom(ctx),
			map[string]string{"kind": "audit_export"}); err != nil {
			return err
		}
		op, err = readOperation(ctx, tx, id)
		return err
	}))
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.StartAuditExport202JSONResponse{Body: op, Headers: api.StartAuditExport202ResponseHeaders{
		Location: module.Location("/operations/%s", op.Id), XRequestId: module.Ptr(httpx.RequestIDFrom(ctx))}}, nil
}

func (h *Handlers) GetOperation(ctx context.Context, req api.GetOperationRequestObject) (api.GetOperationResponseObject, error) {
	var op api.Operation
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		op, err = readOperation(ctx, tx, req.OperationId.String())
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetOperation200JSONResponse{Body: op}, nil
}
