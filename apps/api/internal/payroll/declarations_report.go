package payroll

// Tax declarations report (TAX-001, PAY-010, IMP-107; PayrollReports.dc.html tab "itd"): each
// employee's latest submitted declaration of the tax year, which is what payroll runs use
// (IMP-105, addDeclarations), never a later unsubmitted edit. Rows are the old-regime ones.
// The 80C limit is the provisional default in force on the tax year's first day.

import (
	"context"
	"errors"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// GetPayrollTaxDeclarationsReport reports the tax year's submissions (the current one by default).
func (h *Handlers) GetPayrollTaxDeclarationsReport(ctx context.Context, req api.GetPayrollTaxDeclarationsReportRequestObject) (api.GetPayrollTaxDeclarationsReportResponseObject, error) {
	var out api.TaxDeclarationsReport
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		if out, err = taxDeclarationsOf(ctx, tx, b, req.Params.TaxYear); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll_report.tax_declarations_viewed", "payroll_report", "")
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetPayrollTaxDeclarationsReport200JSONResponse{Body: out}, nil
}

// taxDeclarationsOf reads a tax year's declarations; the caller audits: the view, or the export (Z-09b3b).
func taxDeclarationsOf(ctx context.Context, tx db.Tx, b db.Binding, taxYear *int) (api.TaxDeclarationsReport, error) {
	out := api.TaxDeclarationsReport{Rows: []api.TaxDeclarationsReportRow{}}
	err := func() error {
		if err := needSalaryRead(ctx, tx); err != nil {
			return err
		}
		year, err := taxYearOf(ctx, tx, taxYear)
		if err != nil {
			return err
		}
		rules, err := companyRules(ctx, tx)
		if err != nil {
			return err
		}
		rule, err := rules.TaxRuleOn(time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC))
		if err != nil {
			return err
		}
		out.TaxYear, out.Cap80C = year, rule.Cap80C.String()
		// PAY-010 (the design's "Proofs verified"): the year's proofs and the verified ones.
		if err := tx.QueryRow(ctx, `SELECT count(*), count(*) FILTER (WHERE status = 'verified') FROM tax_proofs WHERE tax_year = $1`, year).
			Scan(&out.Counts.Proofs, &out.Counts.ProofsVerified); err != nil {
			return err
		}

		// MATERIALIZED: the latest submissions are read once, not once per employee; each read runs
		// their row security again (performance follow-up 3).
		rows, err := tx.Query(ctx, `WITH latest AS MATERIALIZED (
			  SELECT DISTINCT ON (employee_id) tenant_id, employee_id, regime, submitted_at, `+c80Sum+` AS c80,
			         rent_monthly * 12 AS rent, d80dd, d80ddb, d80e, d80g, home_loan_interest AS loan, d80d_self, d80d_parents, d80ccd_nps
			  FROM tax_declaration_submissions WHERE tax_year = $1
			  ORDER BY employee_id, submitted_at DESC, id DESC)
			SELECT e.id, e.employee_code, `+personName+`, l.regime, l.submitted_at, l.c80::text, l.rent::text,
			       l.d80dd::text, l.d80ddb::text, l.d80e::text, l.d80g::text, l.loan::text,
			       (l.c80 + l.d80dd + l.d80ddb + l.d80e + l.d80g + l.loan + l.d80d_self + l.d80d_parents + l.d80ccd_nps)::text,
			       l.d80d_self::text, l.d80d_parents::text, l.d80ccd_nps::text
			FROM employees e LEFT JOIN latest l ON l.tenant_id = e.tenant_id AND l.employee_id = e.id
			WHERE `+employedIn+` ORDER BY e.employee_code`, year)
		if err != nil {
			return err
		}
		defer rows.Close()
		var declared, c80 statutory.Paise
		for rows.Next() {
			var r api.TaxDeclarationsReportRow
			var regime, sec80C, rent, dd, ddb, de, dg, loan, total, dSelf, dParents, nps *string
			var at *time.Time
			if err := rows.Scan(&r.Employee.Id, &r.Employee.Code, &r.Employee.Name, &regime, &at, &sec80C, &rent, &dd, &ddb, &de, &dg, &loan, &total,
				&dSelf, &dParents, &nps); err != nil {
				return err
			}
			out.Counts.Employees++
			if regime == nil {
				continue
			}
			out.Counts.Submitted++
			if *regime != string(statutory.RegimeOld) {
				out.Counts.NewRegime++
				continue
			}
			out.Counts.OldRegime++
			r.SubmittedAt, r.Section80C, r.RentYearly = *at, *sec80C, *rent
			r.D80dd, r.D80ddb, r.D80e, r.D80g, r.HomeLoanInterest, r.Declared = *dd, *ddb, *de, *dg, *loan, *total
			r.D80dSelf, r.D80dParents, r.Nps = *dSelf, *dParents, *nps
			a, errA := paise(r.Section80C)
			d, errD := paise(r.Declared)
			if err := errors.Join(errA, errD); err != nil {
				return err
			}
			c80 += a
			declared += d
			out.Rows = append(out.Rows, r)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Totals.Declared = declared.String()
		out.Totals.Average80C = statutory.Paise(0).String()
		if n := len(out.Rows); n > 0 {
			out.Totals.Average80C = (c80 / statutory.Paise(n)).String()
		}
		return nil
	}()
	return out, err
}
