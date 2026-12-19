package exits

// HR's side of the full-and-final settlement (IMP-125): reading the settlement of an exit HR
// manages, handing over its statement, and the service certificate and relieving letter. The
// letters are plain, provisional templates (fictional wording, no company letterhead yet; KL-111):
// they state only the facts the records hold.

import (
	"bytes"
	"context"
	"net/http"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
	"github.com/hprabhash/acube-hrms/apps/api/internal/settlementdoc"
)

func (x problem) VisitGetExitSettlementResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetExitSettlementStatementPdfResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetExitLetterPdfResponse(w http.ResponseWriter) error { return x.Write(w) }

// managedExit is an exit the caller manages under exits.manage (403 without the code, 404 when
// it is not theirs to manage).
func managedExit(ctx context.Context, tx db.Tx, id openapi_types.UUID) (exitRow, error) {
	ok, err := db.HasPermission(ctx, tx, codeManage)
	if err != nil {
		return exitRow{}, err
	}
	if !ok {
		return exitRow{}, module.Refuse(httpx.Forbidden())
	}
	r, err := readExit(ctx, tx, id)
	if err != nil {
		return exitRow{}, err
	}
	if !r.manage || r.self {
		return exitRow{}, module.NotFound()
	}
	return r, nil
}

func (h *Handlers) GetExitSettlement(ctx context.Context, req api.GetExitSettlementRequestObject) (api.GetExitSettlementResponseObject, error) {
	var out api.Settlement
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, err := managedExit(ctx, tx, req.ExitId); err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		s, found, err := settlementdoc.Read(ctx, tx, settlementdoc.ByExit, req.ExitId, now)
		if err != nil {
			return err
		}
		if !found {
			return module.NotFound()
		}
		out = s
		return db.RecordAudit(ctx, tx, b, "settlement.viewed", "payroll_run", s.RunId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitSettlement200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetExitSettlementStatementPdf(ctx context.Context, req api.GetExitSettlementStatementPdfRequestObject) (api.GetExitSettlementStatementPdfResponseObject, error) {
	var body []byte
	var name string
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if _, err := managedExit(ctx, tx, req.ExitId); err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		s, found, err := settlementdoc.Read(ctx, tx, settlementdoc.ByExit, req.ExitId, now)
		if err != nil {
			return err
		}
		if !found {
			return module.NotFound()
		}
		if s.Status != api.ExitStatusSettled && s.Status != api.ExitStatusClosed {
			return module.Conflict("not_approved", "The statement is issued once the settlement is approved.")
		}
		company, err := settlementdoc.Company(ctx, tx, b)
		if err != nil {
			return err
		}
		// KL-150: the legal details the settlement run's approval recorded.
		legal, err := legaldetails.ForRun(ctx, tx, s.RunId.String())
		if err != nil {
			return err
		}
		body, name = settlementdoc.StatementPDF(company, s, legal, time.Now())
		return db.RecordAudit(ctx, tx, b, "settlement.statement_downloaded", "payroll_run", s.RunId.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitSettlementStatementPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetExitSettlementStatementPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// letterReady are the statuses an exit has once it is certain: confirmed and after.
var letterReady = []api.ExitStatus{api.ExitStatusConfirmed, api.ExitStatusClearing, api.ExitStatusSettling, api.ExitStatusSettled, api.ExitStatusClosed}

func (h *Handlers) GetExitLetterPdf(ctx context.Context, req api.GetExitLetterPdfRequestObject) (api.GetExitLetterPdfResponseObject, error) {
	if req.Letter != api.ServiceCertificate && req.Letter != api.RelievingLetter {
		return nil, module.Invalid("/letter", "enum", "Choose the service certificate or the relieving letter.")
	}
	var body []byte
	var name string
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := managedExit(ctx, tx, req.ExitId)
		if err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		x := r.x
		ready := false
		for _, s := range letterReady {
			ready = ready || x.Status == s
		}
		if !ready || x.FinalLastWorkingDay == nil || now.Before(x.FinalLastWorkingDay.Time) {
			return module.Conflict("not_due", "The letters are issued from the last working day of a confirmed exit.")
		}
		var joined time.Time
		if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, r.employee).Scan(&joined); err != nil {
			return err
		}
		company, err := settlementdoc.Company(ctx, tx, b)
		if err != nil {
			return err
		}
		// IMP-174: the company's legal details in force now, "Not set" until the org admin enters them.
		legal, err := legaldetails.At(ctx, tx, nil)
		if err != nil {
			return err
		}
		designation := ""
		if x.Designation != nil {
			designation = x.Designation.Name
		}
		body, name = letterPDF(req.Letter, company, legal, x.Employee, designation, joined, x.FinalLastWorkingDay.Time, now)
		return auditDetails(ctx, tx, b, "exit.letter_downloaded", req.ExitId.String(), map[string]string{"letter": string(req.Letter)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitLetterPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetExitLetterPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// letterPDF draws a letter on one A4 page.
func letterPDF(letter api.ExitLetter, company string, legal legaldetails.Details, who api.PersonRef, designation string, joined, lwd, issued time.Time) ([]byte, string) {
	const left, right = 64.0, pdf.PageWidth - 64
	top := 72.0
	d := pdf.New()
	d.Page()
	d.Gray(0.42)
	d.Text(left, top, 9, true, strings.ToUpper(company))
	// IMP-174: the registered name and office under the company's name, "Not set" until entered.
	signer := company
	if set(legal.LegalName) {
		signer = *legal.LegalName
		d.Gray(0)
		for _, line := range d.Wrap(signer, 10, true, right-left) {
			top += 14
			d.Text(left, top, 10, true, line)
		}
		d.Gray(0.42)
	} else {
		top += 14
		d.Text(left, top, 9, false, "Registered name: "+legaldetails.NotSet)
	}
	office := []string{"Registered office: " + legaldetails.NotSet}
	if set(legal.RegisteredAddress) {
		office = wrapText(d, strings.Join(legaldetails.AddressLines(legal.RegisteredAddress), ", "), 9, right-left)
	}
	for _, line := range office {
		top += 12
		d.Text(left, top, 9, false, line)
	}
	d.Gray(0)
	d.Text(left, top+20, 10, false, issued.Format("2 January 2006"))
	title, file := "Service certificate", "Service_certificate_"
	role := ""
	if designation != "" {
		role = " as " + designation
	}
	var paragraphs []string
	switch letter {
	case api.ServiceCertificate:
		paragraphs = []string{
			"To whom it may concern",
			"This is to certify that " + who.DisplayName + " (employee code " + who.EmployeeCode + ") was employed with " + signer + role +
				" from " + joined.Format("2 January 2006") + " to " + lwd.Format("2 January 2006") + ".",
			"This certificate is issued at the employee's request on leaving the company.",
		}
	default:
		title, file = "Relieving letter", "Relieving_letter_"
		paragraphs = []string{
			"Dear " + who.DisplayName + ",",
			"This is to confirm that you are relieved of your duties" + role + " with " + signer + " at the close of business on " +
				lwd.Format("2 January 2006") + ", your last working day.",
			"Your full-and-final settlement is handled separately, and its statement is issued once it is approved.",
			"We thank you for your contribution and wish you well.",
		}
	}
	// The company's registrations at the foot of every page, "Not set" for each not entered. The body
	// stops above them and continues on a new page when it would reach them (Codex, Medium).
	show := legaldetails.Show
	var foot []string
	for _, f := range []string{
		"PAN: " + show(legal.Pan) + "; TAN: " + show(legal.Tan) + "; GSTIN: " + show(legal.Gstin),
		"EPF: " + show(legal.EpfEstablishmentCode) + "; ESI: " + show(legal.EsiEmployerCode) + "; PT: " + show(legal.PtRegistration),
		"LWF: " + show(legal.LwfRegistration) + "; Shops and establishments: " + show(legal.ShopsActRegistration),
	} {
		foot = append(foot, wrapText(d, f, 8, right-left)...)
	}
	footTop := 790 - 11*float64(len(foot))
	drawFoot := func() {
		d.Gray(0.42)
		fy := footTop
		for _, line := range foot {
			d.Text(left, fy, 8, false, line)
			fy += 11
		}
		d.Text(left, 805, 8, false, "Generated by ACUBE HRMS from the exit record; a provisional template (KL-111).")
		d.Gray(0)
	}
	y := top + 60
	put := func(size float64, bold bool, line string, advance float64) {
		if y > footTop-size-6 {
			drawFoot()
			d.Page()
			y = 72
		}
		d.Text(left, y, size, bold, line)
		y += advance
	}
	put(18, true, title, 40)
	for _, p := range paragraphs {
		for _, line := range wrapText(d, p, 11, right-left) {
			put(11, false, line, 16)
		}
		y += 10
	}
	y += 30
	for _, line := range wrapText(d, "For "+signer, 11, right-left) {
		put(11, false, line, 16)
	}
	// The signatory's name and role under the space for the signature, "Authorised signatory" alone
	// until a name is entered.
	y += 24
	signs := []string{"Authorised signatory"}
	if set(legal.SignatoryName) {
		role := "Authorised signatory"
		if set(legal.SignatoryDesignation) {
			role = *legal.SignatoryDesignation + ", authorised signatory"
		}
		signs = append(wrapText(d, *legal.SignatoryName, 11, right-left), wrapText(d, role, 11, right-left)...)
	}
	for _, line := range signs {
		put(11, false, line, 16)
	}
	drawFoot()
	return d.Bytes(pdf.Info{Title: title + " · " + who.DisplayName, Created: issued}), file + who.EmployeeCode + ".pdf"
}

// set reports whether a legal detail has been entered.
func set(v *string) bool { return v != nil && strings.TrimSpace(*v) != "" }

func wrapText(d *pdf.Doc, s string, size, w float64) []string { return d.Wrap(s, size, false, w) }
