package payroll

import (
	"context"
	"encoding/json"
	"errors"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// companyCeilingSource names the company's PF wage ceiling setting as the source of the versions it sets.
var companyCeilingSource = statutory.Source{
	Ref: "Company setting (Payroll › Settings › Statutory outputs): PF wage ceiling; provisional, CA to confirm",
	Tag: statutory.TagKnown,
}

// payrollRules are the statutory rules with the bound company's PF wage ceiling setting (IMP-187): the
// ceiling a month from its date, earlier months as coded (Rs 15,000 before 17 Sep 2026). The run, the
// off-cycle run, the settlement and the CTC preview compute with them.
func payrollRules(ctx context.Context, tx db.Tx) (*statutory.Rules, error) {
	var ceiling *string
	var from *time.Time
	if err := tx.QueryRow(ctx, `SELECT ceiling::text, effective_from FROM app.pf_wage_ceiling()`).Scan(&ceiling, &from); err != nil {
		return nil, err
	}
	if ceiling == nil || from == nil {
		return nil, errors.New("payroll: the PF wage ceiling could not be read")
	}
	c, err := paise(*ceiling)
	if err != nil {
		return nil, err
	}
	rules, err := companyRules(ctx, tx)
	if err != nil {
		return nil, err
	}
	return rules.WithPFCeiling(*from, c, companyCeilingSource)
}

// The range the PF wage ceiling setting takes (IMP-187; an agent default, provisional): whole rupees, and
// no day before the Code on Social Security came into force (the first coded version).
var (
	minPFCeiling         = statutory.Rupees(1000)
	maxPFCeiling         = statutory.Rupees(500000)
	firstCeilingDay      = time.Date(2025, time.November, 21, 0, 0, 0, 0, time.UTC)
	errCeilingUnreadable = errors.New("payroll: the PF wage ceiling setting could not be read")
)

// pfCeilingChange checks a change of the PF wage ceiling setting (IMP-187) and gives the values to write
// (nil keeps one). A change may not reach a closed payroll month: the rules with the new values must give
// every day through the last approved month the ceiling it had (approved runs never change).
func pfCeilingChange(ctx context.Context, tx db.Tx, in api.StatutoryOutputSettingsPut, details map[string]string) (*string, *time.Time, error) {
	if in.PfWageCeiling == nil && in.PfWageCeilingFrom == nil {
		return nil, nil, nil
	}
	var current string
	var currentFrom time.Time
	var closed *time.Time
	if err := tx.QueryRow(ctx, `SELECT s.pf_wage_ceiling::text, s.pf_wage_ceiling_from, app.policy_closed_through('statutory_outputs')
		FROM statutory_output_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&current, &currentFrom, &closed); err != nil {
		return nil, nil, err
	}
	was, err := paise(current)
	if err != nil {
		return nil, nil, errCeilingUnreadable
	}
	ceiling, from := was, currentFrom
	if in.PfWageCeiling != nil {
		p, err := paise(*in.PfWageCeiling)
		if err != nil || p < minPFCeiling || p > maxPFCeiling || p%100 != 0 {
			return nil, nil, module.Invalid("/pfWageCeiling", "range", "Enter whole rupees from 1,000 to 5,00,000.")
		}
		ceiling = p
	}
	if in.PfWageCeilingFrom != nil {
		from = in.PfWageCeilingFrom.Time
		if from.Before(firstCeilingDay) {
			return nil, nil, module.Invalid("/pfWageCeilingFrom", "range", "Enter a date on or after 21 Nov 2025.")
		}
	}
	if ceiling == was && from.Equal(currentFrom) {
		return nil, nil, nil
	}
	if closed != nil {
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return nil, nil, err
		}
		before, err := rules.WithPFCeiling(currentFrom, was, companyCeilingSource)
		if err != nil {
			return nil, nil, err
		}
		after, err := rules.WithPFCeiling(from, ceiling, companyCeilingSource)
		if err != nil {
			return nil, nil, err
		}
		if !statutory.SamePFCeilingThrough(before, after, *closed) {
			return nil, nil, module.Invalid("/pfWageCeilingFrom", "closed_period",
				"Approved payroll months keep their ceiling. Choose a date after "+closed.Format("2 Jan 2006")+".")
		}
	}
	c := ceiling.String()
	details["pfWageCeiling"], details["pfWageCeilingFrom"] = c, from.Format(time.DateOnly)
	return &c, &from, nil
}

// pfWagesOf is a run line's PF wages for its detail (IMP-187).
func pfWagesOf(x lineRow) (*api.PfWages, error) {
	out := &api.PfWages{Epf: x.pf[0], Eps: x.pf[1], Edli: x.pf[2], EpsGovernment: x.pfGovt, Parts: []api.PfCeilingPart{}}
	if x.pfParts == nil {
		return out, nil
	}
	var parts []struct {
		From, To       string
		Ceiling, Wages string
	}
	if err := json.Unmarshal([]byte(*x.pfParts), &parts); err != nil {
		return nil, err
	}
	for _, p := range parts {
		from, err := time.Parse(time.DateOnly, p.From)
		if err != nil {
			return nil, err
		}
		to, err := time.Parse(time.DateOnly, p.To)
		if err != nil {
			return nil, err
		}
		out.Parts = append(out.Parts, api.PfCeilingPart{From: openapi_types.Date{Time: from}, To: openapi_types.Date{Time: to},
			Ceiling: p.Ceiling, Wages: p.Wages})
	}
	return out, nil
}

// ceilingParts is a line's split month as stored (IMP-187): null when one ceiling covered the month.
func ceilingParts(parts []statutory.PFPart) (*string, error) {
	if len(parts) == 0 {
		return nil, nil
	}
	type part struct {
		From    string `json:"from"`
		To      string `json:"to"`
		Ceiling string `json:"ceiling"`
		Wages   string `json:"wages"`
	}
	out := make([]part, len(parts))
	for i, p := range parts {
		out[i] = part{p.From.Format(time.DateOnly), p.To.Format(time.DateOnly), p.Ceiling.String(), p.Wages.String()}
	}
	b, err := json.Marshal(out)
	if err != nil {
		return nil, err
	}
	s := string(b)
	return &s, nil
}

// pfArrearsJSON is a line's pf_arrears (Z-28c2, migration 00162): the PF its arrears charged, or nil
// when they charged none (or there were none). Built from figures only.
func pfArrearsJSON(_ statutory.PFResult, a statutory.PFResult) *string {
	if a.Wages == 0 && a.Employee == 0 && a.EmployerEPF == 0 && a.EPS == 0 {
		return nil
	}
	b, _ := json.Marshal(map[string]string{"wages": a.Wages.String(), "eps_wages": a.EPSWages.String(), "edli_wages": a.EDLIWages.String(),
		"employee": a.Employee.String(), "eps": a.EPS.String(), "employer_epf": a.EmployerEPF.String()})
	s := string(b)
	return &s
}
