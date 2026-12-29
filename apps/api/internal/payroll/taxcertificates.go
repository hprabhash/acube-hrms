package payroll

// UX-D-014 (owner decision D-81 (4)): issued tax certificates. Payroll (payroll.filings.export for all
// branches) attaches each employee's signed Form 16 (tax years to 2025-26) or Form 130 (from 2026-27)
// part from the income-tax portal, a ready tax_certificate PDF it uploaded; issuing a part again
// replaces it (00279 keeps every issue, append-only; the latest is in force). The employee is told and
// downloads their own through the file download link, which is audited. Drafts are never listed: the
// Form 130 Part B/C draft stays payroll's export (statutory_outputs.go).

import (
	"context"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// form130From is the first tax year of Form 130 (Income-tax Act 2025; Income-tax Rules 2026 rule 215).
const form130From = 2026

func certificateForm(taxYear int) api.TaxCertificateForm {
	if taxYear >= form130From {
		return api.TaxCertificateFormForm130
	}
	return api.TaxCertificateFormForm16
}

// certificateParts are the parts a year's form has: A and B for Form 16; A, B and C for Form 130
// (provisional until the CA confirms, BR-TAX-002).
func certificateParts(taxYear int) []api.TaxCertificatePart {
	if taxYear >= form130From {
		return []api.TaxCertificatePart{api.TaxCertificatePartA, api.TaxCertificatePartB, api.TaxCertificatePartC}
	}
	return []api.TaxCertificatePart{api.TaxCertificatePartA, api.TaxCertificatePartB}
}

// certificatesInForce reads the latest issue of each part, of one employee or of everyone (nil).
const certificatesInForce = `SELECT DISTINCT ON (c.employee_id, c.tax_year, c.part) c.employee_id, c.id, c.tax_year, c.part, c.issued_at, ` + files.InfoColumns + `
	FROM tax_certificates c JOIN files f ON f.tenant_id = c.tenant_id AND f.id = c.file_id
	WHERE ($1::uuid IS NULL OR c.employee_id = $1) AND ($2::int IS NULL OR c.tax_year = $2)
	ORDER BY c.employee_id, c.tax_year, c.part, c.issued_at DESC, c.id DESC`

func readCertificates(ctx context.Context, tx db.Tx, employee *openapi_types.UUID, taxYear *int) (map[openapi_types.UUID][]api.TaxCertificate, error) {
	rows, err := tx.Query(ctx, certificatesInForce, employee, taxYear)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[openapi_types.UUID][]api.TaxCertificate{}
	for rows.Next() {
		var emp openapi_types.UUID
		var c api.TaxCertificate
		var part string
		var year int16
		f, err := files.ScanInfo(rows, &emp, &c.Id, &year, &part, &c.IssuedAt)
		if err != nil {
			return nil, err
		}
		c.TaxYear, c.Part, c.File = int(year), api.TaxCertificatePart(part), f
		c.Form = certificateForm(c.TaxYear)
		out[emp] = append(out[emp], c)
	}
	return out, rows.Err()
}

func (h *Handlers) GetMyTaxCertificates(ctx context.Context, _ api.GetMyTaxCertificatesRequestObject) (api.GetMyTaxCertificatesResponseObject, error) {
	out := api.TaxCertificateList{Data: []api.TaxCertificate{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var me *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1`, b.UserID).Scan(&me); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if me == nil {
			return nil // no employee record: nothing issued
		}
		all, err := readCertificates(ctx, tx, me, nil)
		if err != nil {
			return err
		}
		list := all[*me]
		// Newest tax year first, then by part (the query reads year ascending).
		for i := len(list) - 1; i >= 0; {
			j := i
			for j > 0 && list[j-1].TaxYear == list[i].TaxYear {
				j--
			}
			out.Data = append(out.Data, list[j:i+1]...)
			i = j - 1
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyTaxCertificates200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListPayrollTaxCertificates(ctx context.Context, req api.ListPayrollTaxCertificatesRequestObject) (api.ListPayrollTaxCertificatesResponseObject, error) {
	year := req.Params.TaxYear
	out := api.PayrollTaxCertificateList{TaxYear: year, Form: api.PayrollTaxCertificateListForm(certificateForm(year)), Parts: certificateParts(year), Data: []api.PayrollTaxCertificateRow{}}
	from := time.Date(year, time.April, 1, 0, 0, 0, 0, time.UTC)
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAll(ctx, tx, codeFilingsExport); err != nil {
			return err
		}
		issued, err := readCertificates(ctx, tx, nil, &year)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT e.id, e.employee_code, `+personName+` FROM employees e
			WHERE EXISTS (SELECT 1 FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			              WHERE l.employee_id = e.id AND r.status IN ('approved', 'disbursed') AND r.period >= $1 AND r.period < $2
			                AND l.error IS DISTINCT FROM 'no_salary')
			ORDER BY e.employee_code`, from, from.AddDate(1, 0, 0))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var p api.RunPeople
			if err := rows.Scan(&p.Id, &p.Code, &p.Name); err != nil {
				return err
			}
			certs := issued[p.Id]
			if certs == nil {
				certs = []api.TaxCertificate{}
			}
			out.Data = append(out.Data, api.PayrollTaxCertificateRow{Employee: p, Certificates: certs})
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListPayrollTaxCertificates200JSONResponse{Body: out}, nil
}

func (h *Handlers) IssuePayrollTaxCertificate(ctx context.Context, req api.IssuePayrollTaxCertificateRequestObject) (api.IssuePayrollTaxCertificateResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	in := *req.Body
	var out api.TaxCertificate
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, codeFilingsExport); err != nil {
			return err
		}
		var user *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT user_id FROM employees WHERE id = $1`, in.EmployeeId).Scan(&user); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return module.NotFound()
			}
			return err
		}
		if in.Part == api.TaxCertificatePartC && in.TaxYear < form130From {
			return module.Invalid("/part", "not_allowed", "Form 16 has parts A and B; Part C is Form 130's, from 2026-27.")
		}
		from := time.Date(in.TaxYear, time.April, 1, 0, 0, 0, 0, time.UTC)
		var paid bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM payroll_run_lines l JOIN payroll_runs r ON r.tenant_id = l.tenant_id AND r.id = l.run_id
			WHERE l.employee_id = $1 AND r.status IN ('approved', 'disbursed') AND r.period >= $2 AND r.period < $3 AND l.error IS DISTINCT FROM 'no_salary')`,
			in.EmployeeId, from, from.AddDate(1, 0, 0)).Scan(&paid); err != nil {
			return err
		}
		if !paid {
			return module.Conflict("not_paid", "This employee was not paid in an approved or paid run of that tax year.")
		}
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files f WHERE f.id = $1 AND f.purpose = 'tax_certificate' AND f.status = 'ready'
			AND f.uploaded_by_user_id = $2 AND NOT EXISTS (SELECT 1 FROM tax_certificates x WHERE x.file_id = f.id))`, in.FileId, b.UserID).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.Invalid("/fileId", "invalid", "Choose a certificate PDF you uploaded that has finished its check.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO tax_certificates (tenant_id, employee_id, tax_year, part, file_id) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			b.TenantID, in.EmployeeId, in.TaxYear, string(in.Part), in.FileId).Scan(&id); err != nil {
			return err
		}
		issued, err := readCertificates(ctx, tx, &in.EmployeeId, &in.TaxYear)
		if err != nil {
			return err
		}
		for _, c := range issued[in.EmployeeId] {
			if c.Id == id {
				out = c
			}
		}
		year := fmt.Sprintf("%d", in.TaxYear) // the title reads "the tax year from April {year}"
		if err := module.Notify(ctx, tx, module.Notice{Type: "payroll.tax_certificate_issued", Employees: []string{in.EmployeeId.String()},
			Params: map[string]string{"year": year}, Email: true}); err != nil {
			return err
		}
		return audit(ctx, tx, b, "payroll.tax_certificate_issued", "tax_certificate", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.IssuePayrollTaxCertificate201JSONResponse{Body: out}, nil
}
