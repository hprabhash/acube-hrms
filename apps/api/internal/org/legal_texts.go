package org

// The company's Privacy and Acceptable use texts (Z-92f; owner decision D-48; KL-100; IMP-377),
// area legal. The privacy text starts as a provisional notice supplied with the product (D-84,
// migration 00289), for the company to edit; the acceptable use text is null until the company
// supplies it, and its page says so. Everyone signed in to the company
// reads them; an org admin for all branches changes them with If-Match. Each change is a version
// (IMP-152), audited without the text, and an org admin's lock stops it (409 setting_locked).

import (
	"context"
	"errors"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const legalTextMax = 20000

func (x problem) VisitGetLegalTextsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateLegalTextsResponse(w http.ResponseWriter) error { return x.Write(w) }

func readLegalTexts(ctx context.Context, tx db.Tx) (api.LegalTexts, time.Time, error) {
	var s api.LegalTexts
	var v time.Time
	var from *time.Time
	// The source and date are the latest version's (IMP-152), else the area's default; the company
	// filter is explicit as well as row-level security's.
	err := tx.QueryRow(ctx, `SELECT s.privacy_text, s.acceptable_use_text, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'legal' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'legal')),
		(SELECT x.effective_from FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'legal' ORDER BY x.version DESC LIMIT 1),
		app.bound_user_all_scope($1)
		FROM legal_texts s WHERE s.tenant_id = app.current_tenant_id()`, settingsManage).Scan(&s.PrivacyText, &s.AcceptableUseText, &v, &s.Source, &from, &s.CanEdit)
	if err != nil {
		return s, v, err
	}
	if from != nil {
		s.EffectiveFrom = &openapi_types.Date{Time: *from}
	}
	s.Version = module.ETag(v)
	return s, v, nil
}

func (h *Handlers) GetLegalTexts(ctx context.Context, _ api.GetLegalTextsRequestObject) (api.GetLegalTextsResponseObject, error) {
	var s api.LegalTexts
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		s, v, err = readLegalTexts(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetLegalTexts200JSONResponse{Body: s, Headers: api.GetLegalTexts200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// legalText trims a text; blank is none.
func legalText(p *string) *string {
	if p == nil {
		return nil
	}
	t := strings.TrimSpace(strings.ReplaceAll(*p, "\r\n", "\n"))
	if t == "" {
		return nil
	}
	return &t
}

// presence words a text for the audit, which never holds the text.
func presence(p *string) string {
	if p == nil {
		return "empty"
	}
	return "set"
}

func (h *Handlers) UpdateLegalTexts(ctx context.Context, req api.UpdateLegalTextsRequestObject) (api.UpdateLegalTextsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	privacy, use := legalText(req.Body.PrivacyText), legalText(req.Body.AcceptableUseText)
	var s api.LegalTexts
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, settingsManage).Scan(&all); err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if privacy != nil && utf8.RuneCountInString(*privacy) > legalTextMax {
			return module.Invalid("/privacyText", "length", "Keep it to 20,000 characters.")
		}
		if use != nil && utf8.RuneCountInString(*use) > legalTextMax {
			return module.Invalid("/acceptableUseText", "length", "Keep it to 20,000 characters.")
		}
		current, _, err := readLegalTexts(ctx, tx)
		if err != nil {
			return err
		}
		same := func(a, b *string) bool { return (a == nil) == (b == nil) && (a == nil || *a == *b) }
		if same(current.PrivacyText, privacy) && same(current.AcceptableUseText, use) {
			// Nothing changed: no new version, nothing to audit (IMP-152 records a version only on a change).
			s, v, err = readLegalTexts(ctx, tx)
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE legal_texts SET privacy_text = $2, acceptable_use_text = $3
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, privacy, use)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readLegalTexts(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), from today.
		s.Source = "Company setting"
		var day time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&day); err != nil {
			return err
		}
		s.EffectiveFrom = &openapi_types.Date{Time: day}
		return db.RecordAuditDetails(ctx, tx, b, "organization.legal_texts_updated", "legal_texts", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"privacy": presence(privacy), "acceptableUse": presence(use)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLegalTexts200JSONResponse{Body: s, Headers: api.UpdateLegalTexts200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
