package reimbursements

// The reimbursement settings (IMP-166; owner decision 2026-12-16 item 13, BR-CLM-001): the bill
// threshold above which a claim needs an uploaded bill, whether every claim goes to the manager
// first, and whether tax-free benefit types may be claimed. A payroll setting (area claims of the
// policy settings framework, IMP-152, which also covers the claim types): versioned, audited, with
// its source, lockable by an org admin; an approved payroll run dates a change forward. A claim keeps
// the settings version it was submitted under (migration 00079 sets it).

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/claimplan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetClaimSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateClaimSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }

// rulesJSON is app.claim_rules() (migration 00079): the values a new claim of the bound company
// follows today, with the claims version in force, its source and its date.
type rulesJSON struct {
	Version             int         `json:"version"`
	Source              string      `json:"source"`
	EffectiveFrom       string      `json:"effective_from"`
	BillThreshold       json.Number `json:"bill_threshold"`
	ManagerFirst        bool        `json:"manager_first"`
	BenefitTypesEnabled bool        `json:"benefit_types_enabled"`
}

// claimRules reads the settings a new claim of the bound company follows today.
func claimRules(ctx context.Context, tx db.Tx) (claimplan.Settings, error) {
	var raw *string
	if err := tx.QueryRow(ctx, `SELECT app.claim_rules()::text`).Scan(&raw); err != nil {
		return claimplan.Settings{}, err
	}
	if raw == nil {
		return claimplan.Settings{}, errors.New("reimbursements: the company has no claim settings")
	}
	var x rulesJSON
	d := json.NewDecoder(strings.NewReader(*raw))
	d.UseNumber()
	if err := d.Decode(&x); err != nil {
		return claimplan.Settings{}, err
	}
	from, err := time.Parse(time.DateOnly, x.EffectiveFrom)
	if err != nil {
		return claimplan.Settings{}, err
	}
	threshold, err := paise(x.BillThreshold.String())
	if err != nil {
		return claimplan.Settings{}, err
	}
	return claimplan.Settings{Version: x.Version, EffectiveFrom: from, Source: x.Source, BillThreshold: threshold,
		ManagerFirst: x.ManagerFirst, BenefitTypesEnabled: x.BenefitTypesEnabled}, nil
}

// rulesAnswer is the settings in force as the employee's page reads them.
func rulesAnswer(s claimplan.Settings) api.ClaimRules {
	return api.ClaimRules{BillThreshold: s.BillThreshold.String(), ManagerFirst: s.ManagerFirst, BenefitTypesEnabled: s.BenefitTypesEnabled,
		Version: s.Version, Source: s.Source}
}

// errBenefitOff refuses a tax-free benefit type while the company has them off.
func errBenefitOff() error {
	return module.Invalid("/typeId", "benefit_off", "Tax-free benefit claims are off in your company. Choose another type.")
}

// usableBills refuses bills that are not the caller's own ready claim_bill uploads, or that are on
// another claim, or the same file twice (the database checks again, migration 00079).
func usableBills(ctx context.Context, tx db.Tx, b db.Binding, bills []openapi_types.UUID) error {
	if len(bills) == 0 {
		return nil
	}
	seen := map[openapi_types.UUID]bool{}
	for _, f := range bills {
		if seen[f] {
			return module.Invalid("/billFileIds", "duplicate", "Attach each bill once.")
		}
		seen[f] = true
	}
	var n int
	if err := tx.QueryRow(ctx, `SELECT count(*) FROM files f WHERE f.id = ANY($1) AND f.purpose = 'claim_bill' AND f.status = 'ready'
		AND f.uploaded_by_user_id = $2 AND NOT EXISTS (SELECT 1 FROM reimbursement_claim_files x WHERE x.tenant_id = f.tenant_id AND x.file_id = f.id)`,
		bills, b.UserID).Scan(&n); err != nil {
		return err
	}
	if n != len(bills) {
		return module.Invalid("/billFileIds", "unusable", "Attach bills you uploaded for this claim, once they have finished uploading.")
	}
	return nil
}

// changesApplyFrom is the first day a change made now applies: the company's today, or the day
// after the last approved payroll month when that is later (the claims area's period kind).
func changesApplyFrom(ctx context.Context, tx db.Tx) (time.Time, error) {
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return today, err
	}
	var closed *time.Time
	if err := tx.QueryRow(ctx, `SELECT app.policy_closed_through('claims')`).Scan(&closed); err != nil {
		return today, err
	}
	if closed != nil && !closed.Before(today) {
		return closed.AddDate(0, 0, 1), nil
	}
	return today, nil
}

func readClaimSettings(ctx context.Context, tx db.Tx) (api.ClaimSettings, time.Time, error) {
	var s api.ClaimSettings
	var v time.Time
	var from *time.Time
	// The source is the latest version's (IMP-152), else the area's default; effectiveFrom is when
	// the latest version applies (null: from the start).
	err := tx.QueryRow(ctx, `SELECT s.bill_threshold::text, s.manager_first, s.benefit_types_enabled, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.area = 'claims' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'claims')),
		(SELECT x.effective_from FROM policy_setting_versions x WHERE x.area = 'claims' ORDER BY x.version DESC LIMIT 1)
		FROM claim_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&s.BillThreshold, &s.ManagerFirst, &s.BenefitTypesEnabled,
		&v, &s.Source, &from)
	if err != nil {
		return s, v, err
	}
	if from != nil {
		s.EffectiveFrom = &openapi_types.Date{Time: *from}
	}
	apply, err := changesApplyFrom(ctx, tx)
	s.ChangesApplyFrom = openapi_types.Date{Time: apply}
	s.Version = module.ETag(v)
	return s, v, err
}

func (h *Handlers) GetClaimSettings(ctx context.Context, _ api.GetClaimSettingsRequestObject) (api.GetClaimSettingsResponseObject, error) {
	var s api.ClaimSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		// The settings holder and salary readers (the row's policy).
		if err := needAll(ctx, tx, codeSettings, codeSalaryView, codeSalaryManage); err != nil {
			return err
		}
		var err error
		s, v, err = readClaimSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetClaimSettings200JSONResponse{Body: s, Headers: api.GetClaimSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// validThreshold checks the bill threshold before it is written (the database checks again).
func validThreshold(s string) (statutory.Paise, error) {
	p, err := paise(s)
	if err != nil || p < 0 || p > claimplan.MaxAmount {
		return 0, module.Invalid("/billThreshold", "range", "Give ₹0 to ₹10,00,000.")
	}
	return p, nil
}

func (h *Handlers) UpdateClaimSettings(ctx context.Context, req api.UpdateClaimSettingsRequestObject) (api.UpdateClaimSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("reimbursements: no body")
	}
	in := *req.Body
	var s api.ClaimSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		threshold, err := validThreshold(in.BillThreshold)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE claim_settings SET bill_threshold = $2, manager_first = $3, benefit_types_enabled = $4
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, threshold.String(), in.ManagerFirst, in.BenefitTypesEnabled)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readClaimSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source, from
		// the day a change made now applies.
		s.Source = "Company setting"
		s.EffectiveFrom = &s.ChangesApplyFrom
		return db.RecordAuditDetails(ctx, tx, b, "claim.settings_updated", "claim_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{
				"billThreshold":       threshold.String(),
				"managerFirst":        fmt.Sprint(in.ManagerFirst),
				"benefitTypesEnabled": fmt.Sprint(in.BenefitTypesEnabled),
				"appliesFrom":         s.ChangesApplyFrom.Format(time.DateOnly),
			})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateClaimSettings200JSONResponse{Body: s, Headers: api.UpdateClaimSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
