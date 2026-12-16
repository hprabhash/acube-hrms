package payroll

// The loan and advance settings (IMP-164; owner decision 2026-12-16 item 12, BR-LOAN-001): which
// products employees may request and their limits, a payroll setting (area loans of the policy
// settings framework, IMP-152): versioned, audited, with its source, lockable by an org admin. A
// change applies to requests made after it; a loan keeps the terms and the settings version it was
// requested under, so switching a product off never touches loans already requested.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/loanplan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitGetLoanSettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateLoanSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }

// rulesJSON is app.loan_rules() (migration 00077): the company's values in force for a new
// request, with the loans area's latest version, source and date.
type rulesJSON struct {
	Version              int         `json:"version"`
	Source               string      `json:"source"`
	EffectiveFrom        string      `json:"effective_from"`
	AdvancesEnabled      bool        `json:"advances_enabled"`
	AdvanceNetPercent    int         `json:"advance_net_percent"`
	AdvanceMinMonths     int         `json:"advance_min_months"`
	AdvanceMaxMonths     int         `json:"advance_max_months"`
	PersonalLoansEnabled bool        `json:"personal_loans_enabled"`
	LoanLimit            json.Number `json:"loan_limit"`
	LoanMinServiceYears  int         `json:"loan_min_service_years"`
	LoanMinMonths        int         `json:"loan_min_months"`
	LoanMaxMonths        int         `json:"loan_max_months"`
	InterestFreeUpTo     json.Number `json:"loan_interest_free_up_to"`
	AnnualRateBP         int         `json:"loan_annual_rate_bp"`
	ShareGuidelinePct    int         `json:"share_guideline_percent"`
}

// loanRule reads the rule a new request of the bound company follows, on the company's today.
func loanRule(ctx context.Context, tx db.Tx, today time.Time) (loanplan.Rule, error) {
	var raw *string
	if err := tx.QueryRow(ctx, `SELECT app.loan_rules()::text`).Scan(&raw); err != nil {
		return loanplan.Rule{}, err
	}
	if raw == nil {
		return loanplan.Rule{}, errors.New("payroll: the company has no loan settings")
	}
	var x rulesJSON
	d := json.NewDecoder(strings.NewReader(*raw))
	d.UseNumber()
	if err := d.Decode(&x); err != nil {
		return loanplan.Rule{}, err
	}
	from, err := time.Parse(time.DateOnly, x.EffectiveFrom)
	if err != nil {
		return loanplan.Rule{}, err
	}
	var errs [2]error
	s := loanplan.Settings{
		Version: x.Version, EffectiveFrom: from, Source: x.Source,
		AdvancesEnabled: x.AdvancesEnabled, AdvanceNetPercent: x.AdvanceNetPercent,
		AdvanceMinMonths: x.AdvanceMinMonths, AdvanceMaxMonths: x.AdvanceMaxMonths,
		PersonalLoansEnabled: x.PersonalLoansEnabled, LoanMinServiceYears: x.LoanMinServiceYears,
		LoanMinMonths: x.LoanMinMonths, LoanMaxMonths: x.LoanMaxMonths,
		AnnualRate: statutory.BP(x.AnnualRateBP), ShareGuidelinePct: x.ShareGuidelinePct,
	}
	s.LoanLimit, errs[0] = paise(x.LoanLimit.String())
	s.InterestFreeUpTo, errs[1] = paise(x.InterestFreeUpTo.String())
	if err := errors.Join(errs[:]...); err != nil {
		return loanplan.Rule{}, err
	}
	return loanplan.FromSettings(s, today)
}

// ---- Settings ----

func readLoanSettings(ctx context.Context, tx db.Tx) (api.LoanSettings, time.Time, error) {
	var s api.LoanSettings
	var v time.Time
	// The source is the latest version's (IMP-152), else the area's default.
	err := tx.QueryRow(ctx, `SELECT s.advances_enabled, s.advance_net_percent, s.advance_min_months, s.advance_max_months, s.personal_loans_enabled,
		s.loan_limit::text, s.loan_min_service_years, s.loan_min_months, s.loan_max_months, s.loan_interest_free_up_to::text, s.loan_annual_rate_bp,
		s.share_guideline_percent, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.area = 'loans' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'loans'))
		FROM loan_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&s.AdvancesEnabled, &s.AdvanceNetPercent, &s.AdvanceMonths.Min,
		&s.AdvanceMonths.Max, &s.PersonalLoansEnabled, &s.LoanLimit, &s.LoanMinServiceYears, &s.LoanMonths.Min, &s.LoanMonths.Max,
		&s.InterestFreeUpTo, &s.AnnualRateBp, &s.ShareGuidelinePct, &v, &s.Source)
	s.Version = module.ETag(v)
	return s, v, err
}

func (h *Handlers) GetLoanSettings(ctx context.Context, _ api.GetLoanSettingsRequestObject) (api.GetLoanSettingsResponseObject, error) {
	var s api.LoanSettings
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		// The settings holder and salary readers (the row's policy).
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var err error
		s, v, err = readLoanSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetLoanSettings200JSONResponse{Body: s, Headers: api.GetLoanSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// validLoanSettings checks a change before it is written (the database checks again).
func validLoanSettings(in api.LoanSettingsPut) (limit, free statutory.Paise, err error) {
	months := func(r api.MonthRangePut, field string) error {
		if r.Min < 1 || r.Max > 60 || r.Min > r.Max {
			return module.Invalid(field, "range", "Choose 1 to 60 months, the shortest first.")
		}
		return nil
	}
	if err := months(in.AdvanceMonths, "/advanceMonths"); err != nil {
		return 0, 0, err
	}
	if err := months(in.LoanMonths, "/loanMonths"); err != nil {
		return 0, 0, err
	}
	if in.AdvanceNetPercent < 1 || in.AdvanceNetPercent > 100 {
		return 0, 0, module.Invalid("/advanceNetPercent", "range", "Give 1% to 100% of a month's net pay.")
	}
	rupees := func(s, field string, low statutory.Paise) (statutory.Paise, error) {
		p, err := paise(s)
		if err != nil || p < low || p > statutory.Rupees(10000000) || p%100 != 0 {
			return 0, module.Invalid(field, "range", fmt.Sprintf("Give whole rupees from %s to ₹1,00,00,000.", money(low)))
		}
		return p, nil
	}
	if limit, err = rupees(in.LoanLimit, "/loanLimit", statutory.Rupees(1)); err != nil {
		return 0, 0, err
	}
	if free, err = rupees(in.InterestFreeUpTo, "/interestFreeUpTo", 0); err != nil {
		return 0, 0, err
	}
	if in.LoanMinServiceYears < 0 || in.LoanMinServiceYears > 40 {
		return 0, 0, module.Invalid("/loanMinServiceYears", "range", "Give 0 to 40 years.")
	}
	if in.AnnualRateBp < 0 || in.AnnualRateBp > 3600 {
		return 0, 0, module.Invalid("/annualRateBp", "range", "Give a rate from 0% to 36% a year.")
	}
	if in.ShareGuidelinePct < 1 || in.ShareGuidelinePct > 100 {
		return 0, 0, module.Invalid("/shareGuidelinePct", "range", "Give 1% to 100% of net pay.")
	}
	return limit, free, nil
}

func (h *Handlers) UpdateLoanSettings(ctx context.Context, req api.UpdateLoanSettingsRequestObject) (api.UpdateLoanSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var s api.LoanSettings
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		limit, free, err := validLoanSettings(in)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE loan_settings SET advances_enabled = $2, advance_net_percent = $3, advance_min_months = $4,
			advance_max_months = $5, personal_loans_enabled = $6, loan_limit = $7, loan_min_service_years = $8, loan_min_months = $9,
			loan_max_months = $10, loan_interest_free_up_to = $11, loan_annual_rate_bp = $12, share_guideline_percent = $13
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, in.AdvancesEnabled, in.AdvanceNetPercent,
			in.AdvanceMonths.Min, in.AdvanceMonths.Max, in.PersonalLoansEnabled, limit.String(), in.LoanMinServiceYears,
			in.LoanMonths.Min, in.LoanMonths.Max, free.String(), in.AnnualRateBp, in.ShareGuidelinePct)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, v, err = readLoanSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source.
		s.Source = "Company setting"
		return db.RecordAuditDetails(ctx, tx, b, "loan.settings_updated", "loan_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{
				"advances":       fmt.Sprintf("%t %d%% %d-%d", in.AdvancesEnabled, in.AdvanceNetPercent, in.AdvanceMonths.Min, in.AdvanceMonths.Max),
				"personalLoans":  fmt.Sprintf("%t %s %dy %d-%d", in.PersonalLoansEnabled, limit.String(), in.LoanMinServiceYears, in.LoanMonths.Min, in.LoanMonths.Max),
				"interest":       fmt.Sprintf("free to %s, %d bp", free.String(), in.AnnualRateBp),
				"shareGuideline": fmt.Sprint(in.ShareGuidelinePct),
			})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateLoanSettings200JSONResponse{Body: s, Headers: api.UpdateLoanSettings200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// productOff is the refusal of a product the company does not offer (409 product_off), from the
// rule or from the database (ACB13, migration 00077).
func productOff(k loanplan.Kind) error {
	if k == loanplan.Loan {
		return module.Conflict("product_off", "Your company does not offer personal loans.")
	}
	return module.Conflict("product_off", "Your company does not offer salary advances.")
}
