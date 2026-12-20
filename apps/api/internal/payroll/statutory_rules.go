package payroll

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/filings"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Z-20 (owner decision D-10): the statutory rules, configurable per company, versioned with their
// date, source and reliability tag, and confirmed and locked by a payroll adviser
// (payroll.statutory.confirm). The database keeps them (migration 00122); this file serves them and
// builds the rules every computation uses.

const codeStatutoryConfirm = "payroll.statutory.confirm"

func (x problem) VisitListStatutoryRulesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitAddStatutoryRuleVersionResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitConfirmStatutoryRuleResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitConfirmStatutoryFormatResponse(w http.ResponseWriter) error { return x.Write(w) }

// storedRule is one row of app.company_statutory_rules().
type storedRule struct {
	statutory.FamilyVersion
	Origin      string
	Sha         string
	ConfirmedBy *string
	ConfirmedAt *time.Time
}

func readStoredRules(ctx context.Context, tx db.Tx) ([]storedRule, error) {
	rows, err := tx.Query(ctx, `SELECT r.family, r.effective_from, r.rule::text, r.source_ref, r.tag, coalesce(r.alternative, ''),
		r.origin, r.rule_sha, u.display_name, r.confirmed_at
		FROM app.company_statutory_rules() r
		LEFT JOIN users u ON u.id = r.confirmed_by
		ORDER BY r.family, r.effective_from`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var out []storedRule
	for rows.Next() {
		var s storedRule
		var rule, tag string
		if err := rows.Scan(&s.Family, &s.EffectiveFrom, &rule, &s.Source.Ref, &tag, &s.Source.Alternative,
			&s.Origin, &s.Sha, &s.ConfirmedBy, &s.ConfirmedAt); err != nil {
			return nil, err
		}
		s.Rule = json.RawMessage(rule)
		s.Source.Tag = statutory.Tag(tag)
		out = append(out, s)
	}
	return out, rows.Err()
}

// companyRules are the bound company's statutory rules (D-10): the owner-approved defaults with the
// company's versions over them. Every computation reads its rules here.
func companyRules(ctx context.Context, tx db.Tx) (*statutory.Rules, error) {
	stored, err := readStoredRules(ctx, tx)
	if err != nil {
		return nil, err
	}
	list := make([]statutory.FamilyVersion, 0, len(stored))
	for _, s := range stored {
		list = append(list, s.FamilyVersion)
	}
	return statutory.FromVersions(list)
}

func ruleOf(raw json.RawMessage) (api.StatutoryRule, error) {
	var r api.StatutoryRule
	err := r.UnmarshalJSON(raw)
	return r, err
}

func families(stored []storedRule) ([]api.StatutoryRuleFamily, error) {
	var out []api.StatutoryRuleFamily
	for _, s := range stored {
		if len(out) == 0 || out[len(out)-1].Family != s.Family {
			out = append(out, api.StatutoryRuleFamily{Family: s.Family, Versions: []api.StatutoryRuleVersion{}})
		}
		f := &out[len(out)-1]
		rule, err := ruleOf(s.Rule)
		if err != nil {
			return nil, err
		}
		v := api.StatutoryRuleVersion{
			EffectiveFrom: openapi_types.Date{Time: s.EffectiveFrom},
			Rule:          rule,
			Source:        api.StatutoryRuleSource{Ref: s.Source.Ref, Tag: api.StatutoryRuleTag(s.Source.Tag)},
			Origin:        api.StatutoryRuleVersionOrigin(s.Origin),
			RuleSha:       s.Sha,
		}
		if s.Source.Alternative != "" {
			alt := s.Source.Alternative
			v.Source.Alternative = &alt
		}
		if s.ConfirmedAt != nil {
			by := "A former adviser"
			if s.ConfirmedBy != nil {
				by = *s.ConfirmedBy
			}
			v.Confirmation = &api.StatutoryRuleConfirmation{ConfirmedBy: by, ConfirmedAt: *s.ConfirmedAt}
			f.Locked = true
		}
		f.Versions = append(f.Versions, v)
	}
	return out, nil
}

func familyOf(stored []storedRule, family string) (api.StatutoryRuleFamily, bool, error) {
	all, err := families(stored)
	if err != nil {
		return api.StatutoryRuleFamily{}, false, err
	}
	for _, f := range all {
		if f.Family == family {
			return f, true, nil
		}
	}
	return api.StatutoryRuleFamily{}, false, nil
}

func allScope(ctx context.Context, tx db.Tx, code string) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, code).Scan(&ok)
	return ok, err
}

func (h *Handlers) ListStatutoryRules(ctx context.Context, _ api.ListStatutoryRulesRequestObject) (api.ListStatutoryRulesResponseObject, error) {
	var out api.StatutoryRuleList
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeSettings, codeStatutoryConfirm); err != nil {
			return err
		}
		var err error
		if out.CanEdit, err = allScope(ctx, tx, codeSettings); err != nil {
			return err
		}
		if out.CanConfirm, err = allScope(ctx, tx, codeStatutoryConfirm); err != nil {
			return err
		}
		out.CanEdit = out.CanEdit || out.CanConfirm
		var closed *time.Time
		if err := tx.QueryRow(ctx, `SELECT app.policy_closed_through('payroll')`).Scan(&closed); err != nil {
			return err
		}
		if closed != nil {
			out.ClosedThrough = &openapi_types.Date{Time: *closed}
		}
		stored, err := readStoredRules(ctx, tx)
		if err != nil {
			return err
		}
		out.Data, err = families(stored)
		if err != nil {
			return err
		}
		confirmed, err := formatConfirmations(ctx, tx)
		out.Formats = apiFormats(confirmed)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListStatutoryRules200JSONResponse{Body: out}, nil
}

// outcomeConflict turns a database action outcome's conflict into the API's.
var ruleConflicts = map[string]string{
	"closed_period":     "A payroll month on or after this date is closed. Choose a date after the last closed month.",
	"no_change":         "This version is already in force from this date.",
	"changed":           "This version changed since you read it. Read it again before confirming.",
	"already_confirmed": "This is already confirmed.",
}

func ruleOutcome(row pgx.Row) error {
	var kind string
	var reason *string
	var id *openapi_types.UUID
	if err := row.Scan(&kind, &reason, &id); err != nil {
		return module.Translate(err)
	}
	if kind == "done" {
		return nil
	}
	code := ""
	if reason != nil {
		code = *reason
	}
	title, ok := ruleConflicts[code]
	if !ok {
		return errors.New("payroll: unexpected statutory rule outcome " + kind + "/" + code)
	}
	return module.Conflict(code, title)
}

func (h *Handlers) AddStatutoryRuleVersion(ctx context.Context, req api.AddStatutoryRuleVersionRequestObject) (api.AddStatutoryRuleVersionResponseObject, error) {
	if req.Body == nil {
		p, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return p, err
	}
	in := *req.Body
	family := req.Family
	raw, err := in.Rule.MarshalJSON()
	if err != nil {
		p, _, err := answer(ctx, module.Invalid("/rule", "invalid", "Send the rule as its family's fields."))
		return p, err
	}
	fv := statutory.FamilyVersion{Family: family, EffectiveFrom: in.EffectiveFrom.Time, Rule: raw,
		Source: statutory.Source{Ref: strings.TrimSpace(in.Source.Ref), Tag: statutory.Tag(in.Source.Tag)}}
	if in.Source.Alternative != nil {
		fv.Source.Alternative = strings.TrimSpace(*in.Source.Alternative)
	}
	reason := strings.TrimSpace(in.Reason)
	if err := checkRuleVersion(fv, reason); err != nil {
		p, _, err := answer(ctx, err)
		return p, err
	}
	canonical, _ := statutory.CheckVersion(fv)
	var out api.StatutoryRuleFamily
	err = h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeSettings, codeStatutoryConfirm); err != nil {
			return err
		}
		adviser, err := allScope(ctx, tx, codeStatutoryConfirm)
		if err != nil {
			return err
		}
		stored, err := readStoredRules(ctx, tx)
		if err != nil {
			return err
		}
		current, _, err := familyOf(stored, family)
		if err != nil {
			return err
		}
		if current.Locked && !adviser {
			return module.Refuse(httpx.Refused("statutory_rule_locked",
				"A payroll adviser has confirmed this rule. Only a payroll adviser may change it."))
		}
		var alt *string
		if fv.Source.Alternative != "" {
			alt = &fv.Source.Alternative
		}
		if err := ruleOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id
			FROM app.add_statutory_rule_version($1, $2, $3::jsonb, $4, $5, $6, $7)`,
			family, fv.EffectiveFrom, string(canonical), fv.Source.Ref, string(fv.Source.Tag), alt, reason)); err != nil {
			return err
		}
		if stored, err = readStoredRules(ctx, tx); err != nil {
			return err
		}
		out, _, err = familyOf(stored, family)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddStatutoryRuleVersion201JSONResponse{Body: out}, nil
}

// checkRuleVersion validates a proposed version: its family, rule, source and reason.
func checkRuleVersion(fv statutory.FamilyVersion, reason string) error {
	if !statutory.ValidFamily(fv.Family) {
		return module.NotFound()
	}
	if fv.Source.Ref == "" {
		return module.Invalid("/source/ref", "required", "Say where the value comes from.")
	}
	if (fv.Source.Tag == statutory.TagConflict) != (fv.Source.Alternative != "") {
		return module.Invalid("/source/alternative", "conflict_reading",
			"Give the other reading when the sources conflict (tag C), and only then.")
	}
	if reason == "" {
		return module.Invalid("/reason", "required", "Say why the value changes.")
	}
	if _, err := statutory.CheckVersion(fv); err != nil {
		msg := strings.TrimPrefix(err.Error(), statutory.ErrBadRule.Error()+": ")
		return module.Invalid("/rule", "invalid", "This rule is not valid for its family: "+msg+".")
	}
	return nil
}

func (h *Handlers) ConfirmStatutoryRule(ctx context.Context, req api.ConfirmStatutoryRuleRequestObject) (api.ConfirmStatutoryRuleResponseObject, error) {
	if req.Body == nil {
		p, _, err := answer(ctx, module.Invalid("", "required", "Send the request body."))
		return p, err
	}
	if !statutory.ValidFamily(req.Family) {
		p, _, err := answer(ctx, module.NotFound())
		return p, err
	}
	var out api.StatutoryRuleFamily
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeStatutoryConfirm); err != nil {
			return err
		}
		if err := ruleOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.confirm_statutory_rule($1, $2, $3)`,
			req.Family, req.Body.EffectiveFrom.Time, req.Body.RuleSha)); err != nil {
			return err
		}
		stored, err := readStoredRules(ctx, tx)
		if err != nil {
			return err
		}
		out, _, err = familyOf(stored, req.Family)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ConfirmStatutoryRule201JSONResponse{Body: out}, nil
}

// ConfirmStatutoryFormat: the payroll adviser confirms a statutory file format for the company
// (KL-153, D-10), once per format key.
func (h *Handlers) ConfirmStatutoryFormat(ctx context.Context, req api.ConfirmStatutoryFormatRequestObject) (api.ConfirmStatutoryFormatResponseObject, error) {
	var format *filings.Format
	for i := range allFormats {
		if allFormats[i].Key == string(req.Format) {
			format = &allFormats[i]
		}
	}
	if format == nil {
		p, _, err := answer(ctx, module.NotFound())
		return p, err
	}
	var out api.StatutoryFormat
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeStatutoryConfirm); err != nil {
			return err
		}
		if err := ruleOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.confirm_statutory_format($1)`, format.Key)); err != nil {
			return err
		}
		confirmed, err := formatConfirmations(ctx, tx)
		out = apiFormat(*format, confirmed)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ConfirmStatutoryFormat201JSONResponse{Body: out}, nil
}
