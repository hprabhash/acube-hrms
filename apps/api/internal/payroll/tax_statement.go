package payroll

// The tax statement (PAY-012, IMP-385; Payslips.dc.html "Tax statement"): the estimate's
// computation under the regime the employee declared (the new regime when none is declared), step
// by step, with the TDS deducted in this year's disbursed payroll and the tax per month still to
// come, spread as payroll spreads it (statutory.MonthlyTDS). The engine's provisional rates; an
// estimate, not a certificate.

import (
	"context"
	"net/http"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitGetMyTaxStatementResponse(w http.ResponseWriter) error { return x.Write(w) }

func (h *Handlers) GetMyTaxStatement(ctx context.Context, req api.GetMyTaxStatementRequestObject) (api.GetMyTaxStatementResponseObject, error) {
	var out api.TaxStatement
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, req.Params.TaxYear)
		if err != nil {
			return err
		}
		ti, err := myTaxInputs(ctx, tx, me, year)
		if err != nil {
			return err
		}
		in := ti.in
		out.Regime, out.RegimeDeclared = api.TaxRegimeNew, false
		if ti.decl.Status != api.TaxDeclarationStatusNotStarted {
			out.Regime, out.RegimeDeclared = ti.decl.Values.Regime, true
		}
		in.Regime = statutory.Regime(out.Regime)
		r, err := ti.rules.AnnualTax(in)
		if err != nil {
			return err
		}
		prevTDS, err := paise(ti.decl.Values.PreviousEmployer.Tds)
		if err != nil {
			return err
		}

		// The TDS of this year's disbursed payroll, by month.
		rows, err := tx.Query(ctx, `SELECT to_char(r.period, 'YYYY-MM'), sum(l.tds)::text
			FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status = 'disbursed' AND l.error IS DISTINCT FROM 'no_salary'
			  AND r.period >= make_date($2, 4, 1) AND r.period < make_date($2 + 1, 4, 1)
			GROUP BY 1`, me, year)
		if err != nil {
			return err
		}
		deducted := map[string]statutory.Paise{}
		var paid statutory.Paise
		for rows.Next() {
			var period, tds string
			if err := rows.Scan(&period, &tds); err != nil {
				rows.Close()
				return err
			}
			p, err := paise(tds)
			if err != nil {
				rows.Close()
				return err
			}
			deducted[period] = p
			paid += p
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		var today time.Time
		if err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t`).Scan(&today); err != nil {
			return err
		}

		// The months left: from the later of this month and the month after the last disbursed one.
		april := time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC)
		period := func(i int) string { return april.AddDate(0, i, 0).Format("2006-01") }
		first := (today.Year()-year)*12 + int(today.Month()) - int(time.April)
		first = min(max(first, 0), 12)
		for i := 11; i >= 0; i-- {
			if _, ok := deducted[period(i)]; ok {
				first = max(first, i+1)
				break
			}
		}
		out.MonthsLeft = 12 - first
		var perMonth statutory.Paise
		if out.MonthsLeft > 0 {
			perMonth = statutory.MonthlyTDS(r.Total, paid+prevTDS, int64(out.MonthsLeft))
		}
		out.Months = make([]struct {
			Deducted bool   `json:"deducted"`
			Period   string `json:"period"`
			Tds      string `json:"tds"`
		}, 12)
		for i := range out.Months {
			m := &out.Months[i]
			m.Period, m.Tds = period(i), statutory.Paise(0).String()
			if p, ok := deducted[m.Period]; ok {
				m.Tds, m.Deducted = p.String(), true
			} else if i >= first {
				m.Tds = perMonth.String()
			}
		}

		out.TaxYear = year
		out.GrossSalary, out.OtherIncome = in.GrossSalary.String(), in.OtherIncome.String()
		out.PreviousEmployment.Salary, out.PreviousEmployment.TaxDeducted = ti.prevSalary.String(), prevTDS.String()
		out.HraExempt, out.ProfessionalTax, out.StandardDeduction = r.HRAExempt.String(), r.ProfessionalTax.String(), r.StandardDeduction.String()
		out.ChapterVIA, out.HomeLoanInterest = r.ChapterVIA.String(), r.HomeLoanInterest.String()
		out.Taxable, out.SlabTax, out.Rebate = max(r.Taxable, 0).String(), r.SlabTax.String(), r.Rebate.String()
		out.Surcharge, out.Cess, out.NetTax = r.Surcharge.String(), r.Cess.String(), r.Total.String()
		out.TaxDeducted, out.PerMonth = paid.String(), perMonth.String()
		out.TaxDue = max(r.Total-paid-prevTDS, 0).String()
		return nil
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyTaxStatement200JSONResponse{Body: out}, nil
}
