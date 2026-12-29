package payroll

// The payslip template (UX-D-027; owner decision D-79, 2026-12-27; migration 00284; IMP-399): what
// the payslip PDF shows beyond the earnings and deductions, a payroll setting in the policy settings
// framework (area payslip_template), versioned and lockable. The employee's PDF reads it through
// app.payslip_template(). Provisional (BR-PAY-SLIP).

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

func (x problem) VisitGetPayslipTemplateResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdatePayslipTemplateResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetPayslipTemplateSampleResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// savedSlipShow is the company's template, or the default when it has none.
func savedSlipShow(ctx context.Context, tx db.Tx) (slipShow, error) {
	var s slipShow
	err := tx.QueryRow(ctx, `SELECT show_pan, show_bank, show_uan, show_days, show_leave, show_ytd, show_projected_tax, show_signatory
		FROM app.payslip_template()`).Scan(&s.pan, &s.bank, &s.uan, &s.days, &s.leave, &s.ytd, &s.projectedTax, &s.signatory)
	if errors.Is(err, pgx.ErrNoRows) {
		return defaultSlipShow, nil
	}
	return s, err
}

// slipExtrasFor is the template (show, or the saved one when nil) with what it adds: the employee's
// leave left this year and the signatory the run's legal details recorded, with their signature.
func (h *Handlers) slipExtrasFor(ctx context.Context, tx db.Tx, employee openapi_types.UUID, issuer legaldetails.Details, show *slipShow) (slipExtras, error) {
	var x slipExtras
	var err error
	if show != nil {
		x.show = *show
	} else if x.show, err = savedSlipShow(ctx, tx); err != nil {
		return x, err
	}
	if x.show.leave {
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return x, err
		}
		if x.leave, err = leave.LeftThisYear(ctx, tx, employee, today.Year()); err != nil {
			return x, err
		}
	}
	if x.show.signatory && issuer.SignatoryName != nil {
		x.signatory = *issuer.SignatoryName
		if issuer.SignatoryDesignation != nil {
			x.signatoryRole = *issuer.SignatoryDesignation
		}
		if x.signature, err = legaldetails.Image(ctx, tx, h.Store, issuer.SignatureFileID); err != nil {
			return x, err
		}
	}
	return x, nil
}

func readPayslipTemplate(ctx context.Context, tx db.Tx) (api.PayslipTemplate, time.Time, error) {
	var t api.PayslipTemplate
	var v time.Time
	err := tx.QueryRow(ctx, `SELECT s.show_pan, s.show_bank, s.show_uan, s.show_days, s.show_leave, s.show_ytd, s.show_projected_tax, s.show_signatory,
		s.updated_at, coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.area = 'payslip_template' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'payslip_template'))
		FROM payslip_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&t.ShowPan, &t.ShowBank, &t.ShowUan, &t.ShowDays, &t.ShowLeave,
		&t.ShowYtd, &t.ShowProjectedTax, &t.ShowSignatory, &v, &t.Source)
	if errors.Is(err, pgx.ErrNoRows) {
		return t, v, module.Refuse(httpx.Forbidden()) // the row's policy hides it from anyone else
	}
	t.Version = module.ETag(v)
	return t, v, err
}

func (h *Handlers) GetPayslipTemplate(ctx context.Context, _ api.GetPayslipTemplateRequestObject) (api.GetPayslipTemplateResponseObject, error) {
	var t api.PayslipTemplate
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var err error
		t, v, err = readPayslipTemplate(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetPayslipTemplate200JSONResponse{Body: t, Headers: api.GetPayslipTemplate200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func (h *Handlers) UpdatePayslipTemplate(ctx context.Context, req api.UpdatePayslipTemplateRequestObject) (api.UpdatePayslipTemplateResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var t api.PayslipTemplate
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeSettings); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `UPDATE payslip_settings SET show_pan = $2, show_bank = $3, show_uan = $4, show_days = $5, show_leave = $6,
			show_ytd = $7, show_projected_tax = $8, show_signatory = $9
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, in.ShowPan, in.ShowBank, in.ShowUan, in.ShowDays,
			in.ShowLeave, in.ShowYtd, in.ShowProjectedTax, in.ShowSignatory)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if t, v, err = readPayslipTemplate(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source.
		t.Source = "Company setting"
		flag := func(on bool) string { return strconv.FormatBool(on) }
		return db.RecordAuditDetails(ctx, tx, b, "payroll.payslip_template_updated", "payslip_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"pan": flag(in.ShowPan), "bank": flag(in.ShowBank), "uan": flag(in.ShowUan), "days": flag(in.ShowDays),
				"leave": flag(in.ShowLeave), "ytd": flag(in.ShowYtd), "projectedTax": flag(in.ShowProjectedTax), "signatory": flag(in.ShowSignatory)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdatePayslipTemplate200JSONResponse{Body: t, Headers: api.UpdatePayslipTemplate200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// samplePayslip is the design's sample (PayrollSettings.dc.html DOC.slip): a fictional employee.
func samplePayslip(period string) api.Payslip {
	var p api.Payslip
	p.Kind, p.Period = api.PayrollRunKindRegular, period
	p.PayDate = openapi_types.Date{Time: time.Date(2026, 11, 30, 0, 0, 0, 0, time.UTC)}
	p.Employee = api.RunPeople{Code: "ACU-0418", Name: "Divya Natarajan (sample)"}
	branch, pan, uan, account, designation, department := "Chennai HQ", "•••••3412K", "•••• •••• 7781", "••••4417", "Senior Software Engineer", "Engineering"
	p.Branch, p.Pan, p.Uan, p.BankAccount, p.Designation, p.Department = &branch, &pan, &uan, &account, &designation, &department
	p.JoiningDate = openapi_types.Date{Time: time.Date(2021, 7, 12, 0, 0, 0, 0, time.UTC)}
	p.NetInWords = "Rupees One lakh nine thousand nine hundred sixty only"
	p.YearToDate.Gross, p.YearToDate.Deductions, p.YearToDate.Tds = "985600.00", "106080.00", "91520.00"
	p.PeriodDays, p.PaidDays, p.LopDays = 30, 30, 0
	p.Gross, p.Deductions, p.Net, p.Tds = "123200.00", "13240.00", "109960.00", "11440.00"
	p.Taxable, p.ProjectedTaxable = "123200.00", "1478400.00"
	tax := "137280.00"
	p.ProjectedTax = &tax
	p.Employer.Epf, p.Employer.Eps, p.Employer.Edli, p.Employer.Esi, p.Employer.Lwf = "550.00", "1250.00", "75.00", "0.00", "0.00"
	p.Items = []api.PayslipItem{
		{Code: "BASIC", Name: "Basic", Kind: api.PayslipItemKindEarning, Value: "61600.00"},
		{Code: "HRA", Name: "House rent allowance", Kind: api.PayslipItemKindEarning, Value: "30800.00"},
		{Code: "PHONE", Name: "Phone & internet", Kind: api.PayslipItemKindEarning, Value: "1000.00"},
		{Code: "SPECIAL", Name: "Special allowance", Kind: api.PayslipItemKindEarning, Value: "29800.00"},
		{Code: "EPF", Name: "Employee PF", Kind: api.PayslipItemKindDeduction, Value: "1800.00"},
		{Code: "TDS", Name: "Income tax (TDS)", Kind: api.PayslipItemKindDeduction, Value: "11440.00"},
	}
	return p
}

// GetPayslipTemplateSample draws the sample payslip with the details given (none without show), with
// the company's letterhead in force today. Nothing is stored.
func (h *Handlers) GetPayslipTemplateSample(ctx context.Context, req api.GetPayslipTemplateSampleRequestObject) (api.GetPayslipTemplateSampleResponseObject, error) {
	var body []byte
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		var show slipShow
		if req.Params.Show != nil {
			for _, k := range *req.Params.Show {
				switch k {
				case api.GetPayslipTemplateSampleParamsShowPan:
					show.pan = true
				case api.GetPayslipTemplateSampleParamsShowBank:
					show.bank = true
				case api.GetPayslipTemplateSampleParamsShowUan:
					show.uan = true
				case api.GetPayslipTemplateSampleParamsShowDays:
					show.days = true
				case api.GetPayslipTemplateSampleParamsShowLeave:
					show.leave = true
				case api.GetPayslipTemplateSampleParamsShowYtd:
					show.ytd = true
				case api.GetPayslipTemplateSampleParamsShowProjectedTax:
					show.projectedTax = true
				case api.GetPayslipTemplateSampleParamsShowSignatory:
					show.signatory = true
				}
			}
		}
		legal, err := legaldetails.At(ctx, tx, nil)
		if err != nil {
			return err
		}
		x := slipExtras{show: show}
		if show.leave {
			x.leave = []leave.Left{{Code: "EL", Name: "Earned leave", Days: "14"}, {Code: "CL", Name: "Casual leave", Days: "4"}, {Code: "SL", Name: "Sick leave", Days: "6"}}
		}
		if show.signatory && legal.SignatoryName != nil {
			x.signatory = *legal.SignatoryName
			if legal.SignatoryDesignation != nil {
				x.signatoryRole = *legal.SignatoryDesignation
			}
			if x.signature, err = legaldetails.Image(ctx, tx, h.Store, legal.SignatureFileID); err != nil {
				return err
			}
		}
		var logo *pdf.Image
		if logo, err = legaldetails.Image(ctx, tx, h.Store, legal.LogoFileID); err != nil {
			return err
		}
		var company string
		if err := tx.QueryRow(ctx, `SELECT name FROM tenants WHERE id = $1`, b.TenantID).Scan(&company); err != nil {
			return err
		}
		p := samplePayslip("2026-11")
		p.Issuer = legal.OnDocument()
		body, _ = payslipPDFWith(logo, company, p, time.Now(), x)
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	disposition, noStore := `attachment; filename="Payslip_sample.pdf"`, "no-store"
	return api.GetPayslipTemplateSample200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetPayslipTemplateSample200ResponseHeaders{ContentDisposition: &disposition, CacheControl: &noStore}}, nil
}
