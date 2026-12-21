package org

// The letterhead images (Z-27e; owner decision D-14 (4)): the company logo and the authorised
// signatory's signature, which letters and settlement statements print. Changed like the legal details
// (all-branch organization settings managers, If-Match, the legal_details lock and version, audited),
// through their own endpoint so the form's text fields and the images are saved apart. A new image is a
// ready letterhead_image upload of the caller's (scanned); migration 00151 checks it again.

import (
	"context"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitUpdateLetterheadResponse(w http.ResponseWriter) error { return x.Write(w) }

func sameFile(a, b *openapi_types.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// UpdateLetterhead sets the logo and the signature image; nothing changes when both are the same.
func (h *Handlers) UpdateLetterhead(ctx context.Context, req api.UpdateLetterheadRequestObject) (api.UpdateLetterheadResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var l api.LegalDetails
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		all, err := allScope(ctx, tx, settingsManage)
		if err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, at, err := readLegal(ctx, tx, true)
		if err != nil {
			return err
		}
		if !at.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		var changed []string
		for _, s := range []struct {
			pointer  string
			cur, new *openapi_types.UUID
		}{{"/logoFileId", cur.LogoFileId, req.Body.LogoFileId}, {"/signatureFileId", cur.SignatureFileId, req.Body.SignatureFileId}} {
			if sameFile(s.cur, s.new) {
				continue
			}
			if s.new != nil {
				var ok bool
				if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files f WHERE f.tenant_id = app.current_tenant_id() AND f.id = $1
					AND f.purpose = 'letterhead_image' AND f.status = 'ready' AND f.uploaded_by_user_id = $2)`, *s.new, b.UserID).Scan(&ok); err != nil {
					return err
				}
				if !ok {
					return module.Invalid(s.pointer, "upload", "Upload a PNG or JPG for the letterhead, then choose it.")
				}
			}
			changed = append(changed, strings.TrimPrefix(s.pointer, "/"))
		}
		if len(changed) == 0 {
			l, v = cur, at
			l.CanChange = true
			return nil
		}
		if _, err := tx.Exec(ctx, `UPDATE organization_legal_details SET logo_file_id = $1, signature_file_id = $2 WHERE tenant_id = app.current_tenant_id()`,
			req.Body.LogoFileId, req.Body.SignatureFileId); err != nil {
			return err
		}
		if l, v, err = readLegal(ctx, tx, false); err != nil {
			return err
		}
		l.Source, l.DetailsVersion, l.CanChange = "Company setting", l.DetailsVersion+1, true
		var day time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&day); err != nil {
			return err
		}
		l.EffectiveFrom = &openapi_types.Date{Time: day}
		return db.RecordAuditDetails(ctx, tx, b, "organization.legal_details_updated", "organization", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"fields": strings.Join(changed, ","), "detailsVersion": strconv.Itoa(l.DetailsVersion)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLetterhead200JSONResponse{Body: l, Headers: api.UpdateLetterhead200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
