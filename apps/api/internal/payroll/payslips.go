package payroll

// Employees' own payslips (PAY-008; IMP-080): their line in every run marked paid. The
// database already limits an employee to their own lines once a run is disbursed (00030);
// these queries also filter on the caller's employee record, so a payroll user's own
// payslips are theirs alone. The PDF (IMP-100) is read the same way and has no password: the
// design's PAN password waits for the privacy review (NFP-06).

import (
	"bytes"
	"context"
	"strconv"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// A payslip is on hold while its salary is held and not released (migration 00253): the employee
// cannot read the releases, so the database answers that one fact for their own line.
func (h *Handlers) ListMyPayslips(ctx context.Context, _ api.ListMyPayslipsRequestObject) (api.ListMyPayslipsResponseObject, error) {
	out := api.PayslipList{Data: []api.PayslipSummary{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT l.id, r.kind, r.label, to_char(r.period, 'YYYY-MM'), r.pay_date, l.gross::text, l.deductions::text,
			l.net::text, l.tds::text, l.held AND NOT app.payslip_own_hold_released(l.id)
			FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status = 'disbursed' AND l.error IS DISTINCT FROM 'no_salary'
			ORDER BY r.period DESC, r.pay_date DESC, r.kind DESC`, me)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.PayslipSummary
			var pay time.Time
			var kind string
			if err := rows.Scan(&p.LineId, &kind, &p.Label, &p.Period, &pay, &p.Gross, &p.Deductions, &p.Net, &p.Tds, &p.Held); err != nil {
				return err
			}
			p.PayDate, p.Kind = openapi_types.Date{Time: pay}, api.PayrollRunKind(kind)
			out.Data = append(out.Data, p)
		}
		return rows.Err()
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyPayslips200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetMyPayslip(ctx context.Context, req api.GetMyPayslipRequestObject) (api.GetMyPayslipResponseObject, error) {
	var out api.Payslip
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		out, _, err = readMyPayslip(ctx, tx, b, req.LineId)
		return err
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyPayslip200JSONResponse{Body: out}, nil
}

// GetMyPayslipPdf answers the caller's payslip as a PDF (IMP-100): the same access as the page,
// no password (NFP-06), never cached.
func (h *Handlers) GetMyPayslipPdf(ctx context.Context, req api.GetMyPayslipPdfRequestObject) (api.GetMyPayslipPdfResponseObject, error) {
	var out api.Payslip
	var company string
	var logo *pdf.Image
	var x slipExtras
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var err error
		var issuer legaldetails.Details
		if out, issuer, err = readOwnPayslip(ctx, tx, b, req.LineId); err != nil {
			return err
		}
		// UX-D-008: the company logo its run's approval recorded, when it has one (Z-27e).
		if logo, err = legaldetails.Image(ctx, tx, h.Store, issuer.LogoFileID); err != nil {
			return err
		}
		// UX-D-027: the company's payslip template, and what it adds.
		if x, err = h.slipExtrasFor(ctx, tx, out.Employee.Id, issuer, nil); err != nil {
			return err
		}
		return tx.QueryRow(ctx, `SELECT name FROM tenants WHERE id = $1`, b.TenantID).Scan(&company)
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	body, name := payslipPDFWith(logo, company, out, time.Now(), x)
	disposition, noStore := `attachment; filename="`+name+`"`, "no-store"
	return api.GetMyPayslipPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetMyPayslipPdf200ResponseHeaders{ContentDisposition: &disposition, CacheControl: &noStore}}, nil
}

// readMyPayslip is one of the caller's own payslips, in a run marked paid, with the logo file its
// run's legal details recorded (nil without one); 404 otherwise.
func readMyPayslip(ctx context.Context, tx db.Tx, b db.Binding, lineID openapi_types.UUID) (api.Payslip, *string, error) {
	out, issuer, err := readOwnPayslip(ctx, tx, b, lineID)
	return out, issuer.LogoFileID, err
}

func readOwnPayslip(ctx context.Context, tx db.Tx, b db.Binding, lineID openapi_types.UUID) (api.Payslip, legaldetails.Details, error) {
	var out api.Payslip
	var issuer legaldetails.Details
	me, err := leave.OwnEmployee(ctx, tx, b)
	if err != nil {
		return out, issuer, err
	}
	var pay, joined time.Time
	var runID, branchID string
	var paid, lop, kind string
	// UX-D-003: the designation and department of the position in force at the month's end, as the branch.
	rows, err := tx.Query(ctx, `SELECT l.id, r.kind, r.label, to_char(r.period, 'YYYY-MM'), r.pay_date, e.id, e.employee_code, `+personName+`, br.name,
		l.period_days, l.paid_days::text, l.lop_days::text, l.gross::text, l.deductions::text, l.net::text, l.tds::text,
		l.held AND NOT app.payslip_own_hold_released(l.id),
		l.taxable::text, l.projected_taxable::text, l.loan_perquisite::text, l.pf_employer_epf::text, l.pf_eps::text, l.pf_edli::text,
		l.esi_employer::text, l.lwf_employer::text, '•••••' || l.pan_last5, r.id::text, coalesce(br.bid, ''),
		br.designation, br.department, e.joining_date, l.projected_tax::text
		FROM payroll_run_lines l
		JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		JOIN employees e ON e.tenant_id = l.tenant_id AND e.id = l.employee_id
		LEFT JOIN LATERAL (SELECT bb.name, bb.id::text AS bid, dg.name AS designation, dp.name AS department
		    FROM employee_positions p JOIN branches bb ON bb.tenant_id = p.tenant_id AND bb.id = p.branch_id
		    LEFT JOIN designations dg ON dg.tenant_id = p.tenant_id AND dg.id = p.designation_id
		    LEFT JOIN departments dp ON dp.tenant_id = p.tenant_id AND dp.id = p.department_id
		    WHERE p.tenant_id = l.tenant_id AND p.employee_id = l.employee_id
		      AND p.effective_from <= (r.period + interval '1 month - 1 day')::date
		    ORDER BY p.effective_from DESC LIMIT 1) br ON true
		WHERE l.id = $1 AND l.employee_id = $2 AND r.status = 'disbursed' AND l.error IS DISTINCT FROM 'no_salary'`, lineID, me)
	if err != nil {
		return out, issuer, err
	}
	found := false
	for rows.Next() {
		found = true
		if err := rows.Scan(&out.LineId, &kind, &out.Label, &out.Period, &pay, &out.Employee.Id, &out.Employee.Code, &out.Employee.Name, &out.Branch,
			&out.PeriodDays, &paid, &lop, &out.Gross, &out.Deductions, &out.Net, &out.Tds, &out.Held, &out.Taxable,
			&out.ProjectedTaxable, &out.LoanPerquisite, &out.Employer.Epf, &out.Employer.Eps, &out.Employer.Edli, &out.Employer.Esi, &out.Employer.Lwf, &out.Pan, &runID, &branchID,
			&out.Designation, &out.Department, &joined, &out.ProjectedTax); err != nil {
			rows.Close()
			return out, issuer, err
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return out, issuer, err
	}
	if !found {
		return out, issuer, module.NotFound()
	}
	out.PayDate, out.Kind, out.JoiningDate = openapi_types.Date{Time: pay}, api.PayrollRunKind(kind), openapi_types.Date{Time: joined}
	out.NetInWords = amountInWords(out.Net)
	// UX-D-003, UX-D-005 (migrations 00251, 00253): only the last four digits of the UAN and the
	// credited account leave the database; they are masked here, never sent whole. The account is the
	// one the run's bank advice paid, so a payslip no advice paid names none.
	var uan, account *string
	if err := tx.QueryRow(ctx, `SELECT x.uan_last4, x.account_last4 FROM (SELECT 1) one LEFT JOIN app.payslip_own_identifiers($1) x ON true`,
		out.LineId).Scan(&uan, &account); err != nil {
		return out, issuer, err
	}
	if uan != nil {
		out.Uan = maskedUAN(*uan)
	}
	if account != nil {
		out.BankAccount = maskedAccount(*account)
	}
	// UX-D-010: the tax year's totals (April to this month) of the employee's paid payslips.
	if err := tx.QueryRow(ctx, `SELECT coalesce(sum(l.gross), 0)::numeric(14, 2)::text, coalesce(sum(l.deductions), 0)::numeric(14, 2)::text,
		coalesce(sum(l.tds), 0)::numeric(14, 2)::text
		FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
		WHERE l.employee_id = $1 AND r.status = 'disbursed' AND l.error IS DISTINCT FROM 'no_salary'
		  AND r.period <= to_date($2, 'YYYY-MM')
		  AND r.period >= make_date(extract(year FROM to_date($2, 'YYYY-MM') - interval '3 months')::int, 4, 1)`, me, out.Period).
		Scan(&out.YearToDate.Gross, &out.YearToDate.Deductions, &out.YearToDate.Tds); err != nil {
		return out, issuer, err
	}
	p, err := strconv.ParseFloat(paid, 32)
	if err != nil {
		return out, issuer, err
	}
	o, err := strconv.ParseFloat(lop, 32)
	if err != nil {
		return out, issuer, err
	}
	out.PaidDays, out.LopDays = float32(p), float32(o)
	// IMP-174: the legal details the run's approval recorded, so a later change never rewrites an issued payslip.
	issuer, err = legaldetails.ForRun(ctx, tx, runID)
	if err != nil {
		return out, issuer, err
	}
	// Z-28b (D-28 (4)): the employee's branch's own registrations, as the approval recorded them.
	out.Issuer = issuer.For(branchID).OnDocument()
	if out.Items, err = readItems(ctx, tx, out.LineId); err != nil {
		return out, issuer, err
	}
	parts, err := readParts(ctx, tx, out.LineId)
	out.SalaryParts = &parts
	return out, issuer, err
}

// EmailMyPayslipLink sends the caller an email with a link to sign in and open one of their
// payslips (UX-D-006; D-80 (8)): the month and the link only, never the payslip or its figures.
// One a month's payslip in 10 minutes, read from the caller's own notifications.
func (h *Handlers) EmailMyPayslipLink(ctx context.Context, req api.EmailMyPayslipLinkRequestObject) (api.EmailMyPayslipLinkResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, _, err := readOwnPayslip(ctx, tx, b, req.LineId); err != nil {
			return err
		}
		var period time.Time
		if err := tx.QueryRow(ctx, `SELECT r.period FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.id = $1`, req.LineId).Scan(&period); err != nil {
			return err
		}
		month := module.MonthTitle(period)
		var recent bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM notifications WHERE recipient_user_id = $1 AND notification_type = 'payroll.payslip_link'
			AND created_at > now() - interval '10 minutes' AND title = replace((SELECT title FROM app.notification_types WHERE notification_type = 'payroll.payslip_link'), '{month}', $2))`,
			b.UserID, month).Scan(&recent); err != nil {
			return err
		}
		if recent {
			return module.Conflict("recently_sent", "The link was emailed a few minutes ago. Check your inbox, or ask again in 10 minutes.")
		}
		return module.Notify(ctx, tx, module.Notice{Type: "payroll.payslip_link", Users: []string{b.UserID}, Params: map[string]string{"month": month}, Email: true})
	})
	if pr, ok, err := runAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.EmailMyPayslipLink204Response{}, nil
}
