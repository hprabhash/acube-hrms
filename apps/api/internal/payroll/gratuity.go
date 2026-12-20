package payroll

// Gratuity liability (PAY-010, IMP-103, BR-GRT-001 open): for each employee employed on the
// day with a salary in force, the Code on Social Security gratuity on the rate of wages last
// drawn, accrued (whatever the service) and payable on resignation (after the minimum
// service). The rule is statutory.Defaults' provisional GratuityRule; no actuarial valuation.

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

var tagWords = map[statutory.Tag]string{
	statutory.TagPrimary: "primary", statutory.TagSecondary: "secondary", statutory.TagKnown: "known", statutory.TagConflict: "conflict",
}

// GetPayrollGratuityLiability reports gratuity on a day (the company's today by default).
func (h *Handlers) GetPayrollGratuityLiability(ctx context.Context, req api.GetPayrollGratuityLiabilityRequestObject) (api.GetPayrollGratuityLiabilityResponseObject, error) {
	var out api.GratuityReport
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = gratuityOf(ctx, tx, b, req.Params.AsOf); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_report.gratuity_viewed", "payroll_report", "")
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollGratuityLiability200JSONResponse{Body: out}, nil
}

// gratuityOf reads gratuity on a day; the caller audits: the view, or the export (Z-09b3b).
func gratuityOf(ctx context.Context, tx db.Tx, b db.Binding, asOf *openapi_types.Date) (api.GratuityReport, error) {
	out := api.GratuityReport{Rows: []api.GratuityRow{}}
	err := func() error {
		if err := needSalaryRead(ctx, tx); err != nil {
			return err
		}
		var on time.Time
		if asOf != nil {
			on = asOf.Time
		} else if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE timezone)::date FROM tenants WHERE id = $1`, b.TenantID).Scan(&on); err != nil {
			return err
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		rule, err := rules.GratuityRuleOn(on)
		if err != nil {
			return module.Conflict("no_gratuity_rule", "No gratuity rule is in force on that day.")
		}
		out.AsOf = openapi_types.Date{Time: on}
		out.Rule.EffectiveFrom = openapi_types.Date{Time: rule.EffectiveFrom}
		out.Rule.Source, out.Rule.Tag, out.Rule.MinYears, out.Rule.Ceiling = rule.Source.Ref, tagWords[rule.Source.Tag], rule.MinYears, rule.Ceiling.String()
		out.Rule.FixedTermMinYears = rule.FixedTermMinYears
		// The company's coverage and whose rules apply (Z-22b); covered, under the Central rules, until set.
		out.Covered, out.Rules = true, api.Central
		var whose string
		switch err := tx.QueryRow(ctx, `SELECT gratuity_covered, gratuity_rules FROM payroll_settings`).Scan(&out.Covered, &whose); {
		case err == nil:
			out.Rules = api.GratuityRules(whose)
		case !errors.Is(err, pgx.ErrNoRows):
			return err
		}

		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+`, e.joining_date, e.employment_type,
			       coalesce(sum(l.monthly_amount) FILTER (WHERE c.wage_class = 'wages'), 0)::text,
			       coalesce(sum(l.monthly_amount) FILTER (WHERE c.wage_class = 'excluded'), 0)::text
			FROM employees e
			JOIN LATERAL (SELECT s.id FROM employee_salaries s WHERE s.tenant_id = e.tenant_id AND s.employee_id = e.id AND s.effective_from <= $1
			              ORDER BY s.effective_from DESC, s.created_at DESC LIMIT 1) s ON true
			LEFT JOIN employee_salary_lines l ON l.tenant_id = e.tenant_id AND l.salary_id = s.id
			LEFT JOIN salary_components c ON c.tenant_id = l.tenant_id AND c.id = l.component_id AND c.kind = 'earning'
			WHERE e.joining_date <= $1 AND (e.exit_date IS NULL OR e.exit_date >= $1)
			  AND NOT app.joiner_never_joined(e.id) -- IMP-121, BR-ONB-001: only people who joined
			GROUP BY e.id, e.employee_code, e.preferred_name, e.first_name, e.last_name, e.joining_date, e.employment_type
			ORDER BY e.employee_code`, on)
		if err != nil {
			return err
		}
		defer rows.Close()
		var accrued, payable int64
		for rows.Next() {
			var r api.GratuityRow
			var joined time.Time
			var wagesText, excludedText, employment string
			if err := rows.Scan(&r.Employee.Id, &r.Employee.Code, &r.Employee.Name, &joined, &employment, &wagesText, &excludedText); err != nil {
				return err
			}
			r.ServiceYears, r.ServiceMonths = statutory.CompletedService(joined, on)
			wages, err := paise(wagesText)
			if err != nil {
				return err
			}
			excluded, err := paise(excludedText)
			if err != nil {
				return err
			}
			monthly := statutory.CodeWages(wages, excluded, payrun.ExcludedShare)
			// A fixed term is payable after its shorter minimum (IMP-249); the type is today's.
			r.EmploymentType = api.EmploymentType(employment)
			g, err := rules.Gratuity(monthly, r.ServiceYears, r.ServiceMonths, r.EmploymentType == api.FixedTerm, on)
			if err != nil {
				return err
			}
			r.JoiningDate = openapi_types.Date{Time: joined}
			r.Wages, r.YearsCounted, r.Accrued, r.Payable = monthly.String(), g.Years, g.Accrued.String(), g.Amount.String()
			accrued += int64(g.Accrued)
			payable += int64(g.Amount)
			if g.Eligible {
				out.Totals.Eligible++
			}
			out.Rows = append(out.Rows, r)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Totals.Employees = len(out.Rows)
		out.Totals.Accrued, out.Totals.Payable = rupees(accrued), rupees(payable)
		return nil
	}()
	return out, err
}
