package payroll

// The employee's own gratuity (IMP-110; Loans.dc.html "Your gratuity" and "Estimate for an exit
// date"): the engine of payroll's liability report (IMP-103) on the caller's salary in force,
// read through the caller's own rows (employees read their salary, 00029/00030). The rule is the
// provisional statutory.Defaults GratuityRule (BR-GRT-001 open): permanent staff after the
// minimum years, fixed-term after one, a part year over six months counted. Not a payout
// statement; final settlement is not built (KL-103).

import (
	"context"
	"errors"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// ownGratuityBasis is the caller's joining date and Code wages on a day (nil without a salary).
func ownGratuityBasis(ctx context.Context, tx db.Tx, b db.Binding, on time.Time) (joined time.Time, wages *statutory.Paise, err error) {
	me, err := leave.OwnEmployee(ctx, tx, b)
	if err != nil {
		return joined, nil, err
	}
	var w, x *string
	err = tx.QueryRow(ctx, `SELECT e.joining_date,
		       (SELECT coalesce(sum(l.monthly_amount) FILTER (WHERE c.wage_class = 'wages'), 0)::text FROM employee_salary_lines l
		          JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id AND c.kind = 'earning' WHERE l.tenant_id = s.tenant_id AND l.salary_id = s.id),
		       (SELECT coalesce(sum(l.monthly_amount) FILTER (WHERE c.wage_class = 'excluded'), 0)::text FROM employee_salary_lines l
		          JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id AND c.kind = 'earning' WHERE l.tenant_id = s.tenant_id AND l.salary_id = s.id)
		FROM employees e
		LEFT JOIN LATERAL (SELECT s.id, s.tenant_id FROM employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id AND s.effective_from <= $2
		                   ORDER BY s.effective_from DESC, s.created_at DESC LIMIT 1) s ON true
		WHERE e.id = $1`, me, on).Scan(&joined, &w, &x)
	if err != nil {
		return joined, nil, err
	}
	if w == nil || x == nil {
		return joined, nil, nil
	}
	wp, err1 := paise(*w)
	xp, err2 := paise(*x)
	if err := errors.Join(err1, err2); err != nil {
		return joined, nil, err
	}
	v := statutory.CodeWages(wp, xp, payrun.ExcludedShare)
	return joined, &v, nil
}

func (h *Handlers) GetMyGratuity(ctx context.Context, _ api.GetMyGratuityRequestObject) (api.GetMyGratuityResponseObject, error) {
	var out api.MyGratuity
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		on, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		rule, err := rules.GratuityRuleOn(on)
		if err != nil {
			return module.Conflict("no_gratuity_rule", "No gratuity rule is in force today.")
		}
		joined, wages, err := ownGratuityBasis(ctx, tx, b, on)
		if err != nil {
			return err
		}
		out.AsOf, out.JoiningDate = openapi_types.Date{Time: on}, openapi_types.Date{Time: joined}
		out.Rule.EffectiveFrom = openapi_types.Date{Time: rule.EffectiveFrom}
		out.Rule.Source, out.Rule.Tag, out.Rule.MinYears, out.Rule.FixedTermMinYears, out.Rule.Ceiling =
			rule.Source.Ref, tagWords[rule.Source.Tag], rule.MinYears, rule.FixedTermMinYears, rule.Ceiling.String()
		out.EligibleFrom = openapi_types.Date{Time: joined.AddDate(rule.MinYears, 0, 0)}
		out.ServiceYears, out.ServiceMonths = statutory.CompletedService(joined, on)
		w := statutory.Paise(0)
		if wages != nil {
			w = *wages
			out.Wages = module.Ptr(w.String())
		}
		g, err := rules.Gratuity(w, out.ServiceYears, out.ServiceMonths, false, on)
		if err != nil {
			return err
		}
		out.YearsCounted, out.Accrued, out.Payable, out.Eligible = g.Years, g.Accrued.String(), g.Amount.String(), g.Eligible
		one, err := rules.Gratuity(w, 1, 0, false, on)
		if err != nil {
			return err
		}
		out.PerYear = one.Formula.String()
		out.Projection = make([]struct {
			Payable api.Rupees `json:"payable"`
			Years   int        `json:"years"`
		}, 0, 3)
		for _, more := range []int{1, 3, 5} {
			p, err := rules.Gratuity(w, g.Years+more, 0, false, on)
			if err != nil {
				return err
			}
			out.Projection = append(out.Projection, struct {
				Payable api.Rupees `json:"payable"`
				Years   int        `json:"years"`
			}{Payable: p.Amount.String(), Years: g.Years + more}) // payable at that service: zero before the minimum (Codex IMP-110)
		}
		return nil
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyGratuity200JSONResponse{Body: out}, nil
}

func (h *Handlers) EstimateMyGratuity(ctx context.Context, req api.EstimateMyGratuityRequestObject) (api.EstimateMyGratuityResponseObject, error) {
	var out api.GratuityEstimate
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		on, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		exit := req.Params.ExitDate.Time
		joined, wages, err := ownGratuityBasis(ctx, tx, b, on)
		if err != nil {
			return err
		}
		if !exit.After(joined) {
			return module.Invalid("/exitDate", "after_joining", "The exit date must be after the joining date.")
		}
		w := statutory.Paise(0)
		if wages != nil {
			w = *wages
		}
		if req.Params.Wages != nil {
			if w, err = paise(*req.Params.Wages); err != nil || w <= 0 {
				return module.Invalid("/wages", "positive", "Enter monthly wages more than zero.")
			}
		}
		if w <= 0 {
			return module.Invalid("/wages", "positive", "Enter monthly wages more than zero.")
		}
		fixed := req.Params.FixedTerm != nil && *req.Params.FixedTerm
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		rule, err := rules.GratuityRuleOn(on)
		if err != nil {
			return module.Conflict("no_gratuity_rule", "No gratuity rule is in force today.")
		}
		years, months := statutory.CompletedService(joined, exit)
		g, err := rules.Gratuity(w, years, months, fixed, on)
		if err != nil {
			return err
		}
		out = api.GratuityEstimate{
			ExitDate: openapi_types.Date{Time: exit}, JoiningDate: openapi_types.Date{Time: joined}, FixedTerm: fixed, Wages: w.String(),
			ServiceYears: years, ServiceMonths: months, YearsCounted: g.Years, NeedYears: rule.MinYears, Eligible: g.Eligible,
			Formula: g.Formula.String(), Payable: g.Amount.String(), Capped: g.Formula > rule.Ceiling,
		}
		if fixed {
			out.NeedYears = rule.FixedTermMinYears
		}
		return nil
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.EstimateMyGratuity200JSONResponse{Body: out}, nil
}
