package attendance

// UX-C-032 (owner decision D-82, 2026-12-27; IMP-401): the attendance policy. HR picks one of the
// company's policy documents; the attendance pages link its version in force, as HTML (when it has
// chapters) and as a PDF, to whoever may read it in Policies.

import (
	"context"
	"errors"
	"net/http"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitSetAttendancePolicyDocumentResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetAttendancePolicyResponse(w http.ResponseWriter) error { return x.Write(w) }

// readPolicyDocument is the chosen document, or nil. Policies hides an archived document from people
// who do not manage policies (and only that), so one the caller cannot read is archived.
func readPolicyDocument(ctx context.Context, tx db.Tx) (*api.AttendancePolicyDocument, error) {
	var d api.AttendancePolicyDocument
	err := tx.QueryRow(ctx, `SELECT a.policy_document_id, coalesce(d.title, 'An archived policy'), coalesce(d.archived, true),
		EXISTS (SELECT 1 FROM policy_document_versions v WHERE v.tenant_id = a.tenant_id AND v.document_id = a.policy_document_id)
		FROM attendance_settings a LEFT JOIN policy_documents d ON d.tenant_id = a.tenant_id AND d.id = a.policy_document_id
		WHERE a.tenant_id = app.current_tenant_id() AND a.policy_document_id IS NOT NULL`).Scan(&d.Id, &d.Title, &d.Archived, &d.Published)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &d, nil
}

func (h *Handlers) SetAttendancePolicyDocument(ctx context.Context, req api.SetAttendancePolicyDocumentRequestObject) (api.SetAttendancePolicyDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var s api.AttendanceSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		id := req.Body.DocumentId
		if id != nil {
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM policy_documents d WHERE d.tenant_id = app.current_tenant_id() AND d.id = $1 AND NOT d.archived
				AND EXISTS (SELECT 1 FROM policy_document_versions v WHERE v.tenant_id = d.tenant_id AND v.document_id = d.id))`, *id).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return module.Invalid("/documentId", "invalid", "Choose a published policy that is not archived.")
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE attendance_settings SET policy_document_id = $1 WHERE tenant_id = app.current_tenant_id()`, id); err != nil {
			return err
		}
		var err error
		if s, v, err = readSettings(ctx, tx); err != nil {
			return err
		}
		chosen := "none"
		if id != nil {
			chosen = id.String()
		}
		return auditDetails(ctx, tx, b, "attendance.settings_updated", "attendance_settings", b.TenantID, map[string]string{"policyDocumentId": chosen})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.SetAttendancePolicyDocument200JSONResponse{Body: s, Headers: api.SetAttendancePolicyDocument200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// GetAttendancePolicy is the chosen document's version in force, as Policies would show it to the
// caller: not archived, in force today, and everyone's or in the caller's audience.
func (h *Handlers) GetAttendancePolicy(ctx context.Context, _ api.GetAttendancePolicyRequestObject) (api.GetAttendancePolicyResponseObject, error) {
	out := api.AttendancePolicyLink{}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var l api.AttendancePolicyVersionLink
		var file *openapi_types.UUID
		err := tx.QueryRow(ctx, `SELECT d.id, d.title, v.id, v.version_number, v.version_label,
			(SELECT count(*) FROM policy_version_chapters c WHERE c.tenant_id = v.tenant_id AND c.version_id = v.id)::int, v.file_id
			FROM attendance_settings a
			JOIN policy_documents d ON d.tenant_id = a.tenant_id AND d.id = a.policy_document_id AND NOT d.archived
			CROSS JOIN LATERAL app.policy_version_in_force(d.id, (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)) v
			WHERE a.tenant_id = app.current_tenant_id() AND (v.audience = 'everyone' OR app.bound_user_in_policy_audience(v.id))`).
			Scan(&l.DocumentId, &l.Title, &l.VersionId, &l.VersionNumber, &l.Label, &l.ChapterCount, &file)
		if errors.Is(err, pgx.ErrNoRows) {
			return nil
		}
		if err != nil {
			return err
		}
		l.FileId = file
		out.Policy = &l
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetAttendancePolicy200JSONResponse{Body: out}, nil
}
