package org

// The company's legal details (IMP-174; owner decision 2026-12-16 item 28, BR-ORG-002; ORG-002): read by
// organization settings viewers, changed by all-branch settings managers (the org admin) with If-Match.
// Each change is a version of the legal_details area (IMP-152), audited, and an org admin's lock stops
// it (409 setting_locked). Formats only: the API normalises and checks each field (422 with its
// pointer, never shortened) and migration 00083 checks again; nothing is verified with a department and
// nothing is a compliance claim. Payslips and letters print the details (legaldetails), "Not set" while
// a field is empty.

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetLegalDetailsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateLegalDetailsResponse(w http.ResponseWriter) error { return x.Write(w) }

const legalColumns = `legal_name, registered_address, pan, tan, gstin, epf_establishment_code, esi_employer_code, pt_registration,
	lwf_registration, shops_act_registration, signatory_name, signatory_designation`

// legalTargets are the response's fields in legaldetails.Fields order.
func legalTargets(l *api.LegalDetails) []**string {
	return []**string{&l.LegalName, &l.RegisteredAddress, &l.Pan, &l.Tan, &l.Gstin, &l.EpfEstablishmentCode, &l.EsiEmployerCode,
		&l.PtRegistration, &l.LwfRegistration, &l.ShopsActRegistration, &l.SignatoryName, &l.SignatoryDesignation}
}

func legalInputs(p *api.LegalDetailsPut) []*string {
	return []*string{p.LegalName, p.RegisteredAddress, p.Pan, p.Tan, p.Gstin, p.EpfEstablishmentCode, p.EsiEmployerCode,
		p.PtRegistration, p.LwfRegistration, p.ShopsActRegistration, p.SignatoryName, p.SignatoryDesignation}
}

// readLegal reads the details with the version in force, its source and date; lock holds the row
// until the transaction ends, so two saves with the same ETag cannot both pass the version check.
func readLegal(ctx context.Context, tx db.Tx, lock bool) (api.LegalDetails, time.Time, error) {
	var l api.LegalDetails
	var v time.Time
	var from *time.Time
	q := ``
	if lock {
		q = ` FOR NO KEY UPDATE OF s`
	}
	targets := []any{}
	for _, t := range legalTargets(&l) {
		targets = append(targets, t)
	}
	targets = append(targets, &l.LogoFileId, &l.SignatureFileId, &v, &l.Source, &from, &l.DetailsVersion)
	// The source and date are the latest version's (IMP-152), else the area's default; the company
	// filter is explicit as well as row-level security's.
	err := tx.QueryRow(ctx, `SELECT `+legalColumns+`, s.logo_file_id, s.signature_file_id, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'legal_details' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'legal_details')),
		(SELECT x.effective_from FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'legal_details' ORDER BY x.version DESC LIMIT 1),
		coalesce((SELECT max(x.version) FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'legal_details'), 0)
		FROM organization_legal_details s WHERE s.tenant_id = app.current_tenant_id()`+q).Scan(targets...)
	if err != nil {
		return l, v, err
	}
	if from != nil {
		l.EffectiveFrom = &openapi_types.Date{Time: *from}
	}
	l.Version = module.ETag(v)
	if l.Formats, err = formatsInForce(ctx, tx); err != nil {
		return l, v, err
	}
	return l, v, nil
}

// formatsInForce are the registration number formats in force today (Z-28a2; owner decision D-28 (3)):
// the statutory rule family id_formats, the company's version over the default; each field's own
// format if the family has none. Today is the company's business date (app.company_today is not
// executable by the app).
func formatsInForce(ctx context.Context, tx db.Tx) (api.IdFormats, error) {
	out := api.IdFormats{}
	var raw *string
	err := tx.QueryRow(ctx, `SELECT (SELECT r.rule::text FROM app.company_statutory_rules() r
		WHERE r.family = 'id_formats'
		  AND r.effective_from <= (SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id())
		ORDER BY r.effective_from DESC LIMIT 1)`).Scan(&raw)
	if err != nil {
		return out, err
	}
	if raw != nil {
		if err := json.Unmarshal([]byte(*raw), &out); err != nil {
			return out, err
		}
	}
	for _, f := range legaldetails.Fields {
		if p := formatOf(&out, f.Format); p != nil && *p == "" {
			*p = f.Pattern()
		}
	}
	return out, nil
}

// formatOf is the place of a field's format in the formats, nil for a field without one.
func formatOf(x *api.IdFormats, key string) *string {
	switch key {
	case "epf":
		return &x.Epf
	case "esi":
		return &x.Esi
	case "pt":
		return &x.Pt
	case "lwf":
		return &x.Lwf
	case "shops":
		return &x.Shops
	}
	return nil
}

func allScope(ctx context.Context, tx db.Tx, code string) (bool, error) {
	var all bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, code).Scan(&all)
	return all, err
}

// GetLegalDetails answers the details to organization settings viewers and managers.
func (h *Handlers) GetLegalDetails(ctx context.Context, _ api.GetLegalDetailsRequestObject) (api.GetLegalDetailsResponseObject, error) {
	var l api.LegalDetails
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		view, err := db.HasPermission(ctx, tx, settingsView)
		if err != nil {
			return err
		}
		manage, err := db.HasPermission(ctx, tx, settingsManage)
		if err != nil {
			return err
		}
		if !view && !manage {
			return module.Refuse(httpx.Forbidden())
		}
		if l, v, err = readLegal(ctx, tx, false); err != nil {
			return err
		}
		l.CanChange, err = allScope(ctx, tx, settingsManage)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetLegalDetails200JSONResponse{Body: l, Headers: api.GetLegalDetails200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// UpdateLegalDetails replaces the details: each field normalised and checked first, so a refusal
// names its field; nothing changes when the values are the same (no version, no audit).
func (h *Handlers) UpdateLegalDetails(ctx context.Context, req api.UpdateLegalDetailsRequestObject) (api.UpdateLegalDetailsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	inputs := legalInputs(req.Body)
	values := make([]*string, len(inputs))
	// Z-28a2 (D-28 (3)): the registration numbers take the formats in force.
	var formats api.IdFormats
	if err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		formats, err = formatsInForce(ctx, tx)
		return err
	}); err != nil {
		p, _, err := answer(ctx, err)
		return p, err
	}
	for i, f := range legaldetails.Fields {
		v, ok := f.Normalize(inputs[i])
		message := f.Message
		if p := formatOf(&formats, f.Format); p != nil {
			v, ok = f.NormalizeAs(inputs[i], *p)
			message = f.MessageFor(*p)
		}
		if !ok {
			p, _, err := answer(ctx, module.Invalid(f.Pointer, "format", message))
			return p, err
		}
		values[i] = v
	}
	// Z-28a (D-28 (3)): a GSTIN's 3rd to 12th characters are the holder's PAN.
	if pan, gstin := values[2], values[4]; pan != nil && gstin != nil && (*gstin)[2:12] != *pan {
		p, _, err := answer(ctx, module.Invalid("/gstin", "pan_mismatch", "The GSTIN's 3rd to 12th characters are the company's PAN; check both."))
		return p, err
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
		for i, t := range legalTargets(&cur) {
			if !sameValue(*t, values[i]) {
				changed = append(changed, strings.TrimPrefix(legaldetails.Fields[i].Pointer, "/"))
			}
		}
		if len(changed) == 0 {
			// Nothing changed: no new version, nothing to audit (IMP-152 records a version only on a change).
			l, v = cur, at
			l.CanChange = true
			return nil
		}
		set := make([]string, len(legaldetails.Fields))
		args := []any{}
		for i, f := range legaldetails.Fields {
			args = append(args, values[i])
			set[i] = f.Column + ` = $` + strconv.Itoa(i+1)
		}
		// The database checks each format again (migration 00083); the checks above already passed.
		if _, err := tx.Exec(ctx, `UPDATE organization_legal_details SET `+strings.Join(set, ", ")+` WHERE tenant_id = app.current_tenant_id()`, args...); err != nil {
			return err
		}
		if l, v, err = readLegal(ctx, tx, false); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), from today.
		l.Source, l.DetailsVersion, l.CanChange = "Company setting", l.DetailsVersion+1, true
		var day time.Time
		// The company's business date, as app.company_today computes it (not executable by the app).
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&day); err != nil {
			return err
		}
		l.EffectiveFrom = &openapi_types.Date{Time: day}
		// The audit names the fields that changed, not their values.
		return db.RecordAuditDetails(ctx, tx, b, "organization.legal_details_updated", "organization", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"fields": strings.Join(changed, ","), "detailsVersion": strconv.Itoa(l.DetailsVersion)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLegalDetails200JSONResponse{Body: l, Headers: api.UpdateLegalDetails200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func sameValue(a, b *string) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}
