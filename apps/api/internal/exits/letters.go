package exits

// HR's side of the full-and-final settlement (IMP-125): reading the settlement of an exit HR
// manages, handing over its statement, and the service certificate and relieving letter. The
// letters are plain, provisional templates (fictional wording, no company letterhead yet; KL-111):
// they state only the facts the records hold.

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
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
		var err error
		body, name, err = h.statement(ctx, tx, b, req.ExitId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitSettlementStatementPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetExitSettlementStatementPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// statement draws the exit's approved settlement statement and audits its download.
func (h *Handlers) statement(ctx context.Context, tx db.Tx, b db.Binding, exitID openapi_types.UUID) ([]byte, string, error) {
	now, err := today(ctx, tx)
	if err != nil {
		return nil, "", err
	}
	s, found, err := settlementdoc.Read(ctx, tx, settlementdoc.ByExit, exitID, now)
	if err != nil {
		return nil, "", err
	}
	if !found {
		return nil, "", module.NotFound()
	}
	if s.Status != api.ExitStatusSettled && s.Status != api.ExitStatusClosed {
		return nil, "", module.Conflict("not_approved", "The statement is issued once the settlement is approved.")
	}
	company, err := settlementdoc.Company(ctx, tx, b)
	if err != nil {
		return nil, "", err
	}
	// KL-150: the legal details the settlement run's approval recorded.
	legal, err := legaldetails.ForRun(ctx, tx, s.RunId.String())
	if err != nil {
		return nil, "", err
	}
	// Z-28b (D-28 (4)): the leaver's branch's own registrations, on the last working day.
	if legal, err = legal.ForEmployee(ctx, tx, s.Employee.Id.String(), s.LastWorkingDay.Time); err != nil {
		return nil, "", err
	}
	logo, err := legaldetails.Image(ctx, tx, h.Store, legal.LogoFileID)
	if err != nil {
		return nil, "", err
	}
	body, name := settlementdoc.StatementOn(logo, company, s, legal, time.Now())
	return body, name, db.RecordAudit(ctx, tx, b, "settlement.statement_downloaded", "payroll_run", s.RunId.String(), httpx.RequestIDFrom(ctx))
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
		body, name, err = h.letter(ctx, tx, b, r, req.ExitId, req.Letter)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitLetterPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetExitLetterPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// letter draws one of the exit's letters, from its final last working day, and audits it.
func (h *Handlers) letter(ctx context.Context, tx db.Tx, b db.Binding, r exitRow, exitID openapi_types.UUID, letter api.ExitLetter) ([]byte, string, error) {
	now, err := today(ctx, tx)
	if err != nil {
		return nil, "", err
	}
	x := r.x
	ready := false
	for _, s := range letterReady {
		ready = ready || x.Status == s
	}
	if !ready || x.FinalLastWorkingDay == nil || now.Before(x.FinalLastWorkingDay.Time) {
		return nil, "", module.Conflict("not_due", "The letters are issued from the last working day of a confirmed exit.")
	}
	var joined time.Time
	if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, r.employee).Scan(&joined); err != nil {
		return nil, "", err
	}
	company, err := settlementdoc.Company(ctx, tx, b)
	if err != nil {
		return nil, "", err
	}
	// IMP-174: the company's legal details in force now, "Not set" until the org admin enters them.
	legal, err := legaldetails.At(ctx, tx, nil)
	if err != nil {
		return nil, "", err
	}
	// Z-28b (D-28 (4)): the leaver's branch's own registrations, on the last working day.
	if legal, err = legal.ForEmployee(ctx, tx, r.employee.String(), x.FinalLastWorkingDay.Time); err != nil {
		return nil, "", err
	}
	designation := ""
	if x.Designation != nil {
		designation = x.Designation.Name
	}
	// Z-27e: the company's wording and letterhead images.
	lh, err := h.letterhead(ctx, tx, letter, legal)
	if err != nil {
		return nil, "", err
	}
	body, name := letterOn(lh, letter, company, legal, x.Employee, designation, joined, x.FinalLastWorkingDay.Time, now)
	return body, name, auditDetails(ctx, tx, b, "exit.letter_downloaded", exitID.String(), map[string]string{"letter": string(letter)})
}

// ownExit is the caller's own latest exit (Z-27f; a former employee's included), 404 without one.
func ownExit(ctx context.Context, tx db.Tx, b db.Binding) (exitRow, error) {
	me, _, _, err := ownEmployee(ctx, tx, b)
	if err != nil {
		return exitRow{}, err
	}
	var id openapi_types.UUID
	err = tx.QueryRow(ctx, `SELECT id FROM exit_cases WHERE employee_id = $1 AND status NOT IN ('withdrawn', 'cancelled')
		ORDER BY created_at DESC LIMIT 1`, me).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return exitRow{}, module.NotFound()
	}
	if err != nil {
		return exitRow{}, err
	}
	r, err := readExit(ctx, tx, id)
	if err != nil {
		return exitRow{}, err
	}
	if !r.self {
		return exitRow{}, module.NotFound()
	}
	return r, nil
}

func (x problem) VisitGetMyExitLetterPdfResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitGetMyExitSettlementResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetMyExitSettlementStatementPdfResponse(w http.ResponseWriter) error {
	return x.Write(w)
}

// GetMyExitLetterPdf is the caller's own letter (Z-27f), on HR's terms.
func (h *Handlers) GetMyExitLetterPdf(ctx context.Context, req api.GetMyExitLetterPdfRequestObject) (api.GetMyExitLetterPdfResponseObject, error) {
	if req.Letter != api.ServiceCertificate && req.Letter != api.RelievingLetter {
		return nil, module.Invalid("/letter", "enum", "Choose the service certificate or the relieving letter.")
	}
	var body []byte
	var name string
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := ownExit(ctx, tx, b)
		if err != nil {
			return err
		}
		body, name, err = h.letter(ctx, tx, b, r, r.x.Id, req.Letter)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyExitLetterPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetMyExitLetterPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// GetMyExitSettlementStatementPdf is the caller's own approved settlement statement (Z-27f).
// GetMyExitSettlement is the caller's own settlement on screen, each line with its basis (Z-27g;
// owner decision D-14 (6)), on the PDF statement's terms: once approved. A former employee's
// read-only access reaches it (Z-27f). Audited as HR's read is.
func (h *Handlers) GetMyExitSettlement(ctx context.Context, _ api.GetMyExitSettlementRequestObject) (api.GetMyExitSettlementResponseObject, error) {
	var out api.Settlement
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := ownExit(ctx, tx, b)
		if err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		s, found, err := settlementdoc.Read(ctx, tx, settlementdoc.ByExit, r.x.Id, now)
		if err != nil {
			return err
		}
		// Before approval the employee's row access hides the run itself; their exit's status says a
		// settlement is open.
		if !found && r.x.Status == api.ExitStatusSettling || found && s.Status != api.ExitStatusSettled && s.Status != api.ExitStatusClosed {
			return module.Conflict("not_approved", "The statement is shown once the settlement is approved.")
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
	return api.GetMyExitSettlement200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetMyExitSettlementStatementPdf(ctx context.Context, _ api.GetMyExitSettlementStatementPdfRequestObject) (api.GetMyExitSettlementStatementPdfResponseObject, error) {
	var body []byte
	var name string
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		r, err := ownExit(ctx, tx, b)
		if err != nil {
			return err
		}
		// Z-27g: before approval the employee's row access hides the run; their exit says it is open.
		if r.x.Status == api.ExitStatusSettling {
			return module.Conflict("not_approved", "The statement is issued once the settlement is approved.")
		}
		body, name, err = h.statement(ctx, tx, b, r.x.Id)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMyExitSettlementStatementPdf200ApplicationpdfResponse{Body: bytes.NewReader(body), ContentLength: int64(len(body)),
		Headers: api.GetMyExitSettlementStatementPdf200ResponseHeaders{ContentDisposition: module.Ptr(`attachment; filename="` + name + `"`),
			CacheControl: module.Ptr("no-store")}}, nil
}

// letterPDF draws a letter on one A4 page.
func letterPDF(letter api.ExitLetter, company string, legal legaldetails.Details, who api.PersonRef, designation string, joined, lwd, issued time.Time) ([]byte, string) {
	return letterOn(letterhead{}, letter, company, legal, who, designation, joined, lwd, issued)
}

// letterhead is what the company sets for its letters (Z-27e; owner decision D-14 (4)): the wording
// (empty for the built-in one), the logo and the signatory's signature (nil when not set).
type letterhead struct {
	wording         string
	logo, signature *pdf.Image
}

// letterOn draws a letter on the company's letterhead.
func letterOn(lh letterhead, letter api.ExitLetter, company string, legal legaldetails.Details, who api.PersonRef, designation string, joined, lwd, issued time.Time) ([]byte, string) {
	const left, right = 64.0, pdf.PageWidth - 64
	top := 72.0
	d := pdf.New()
	d.Page()
	// Z-27e: the logo above the company's name.
	if lh.logo != nil {
		w, h := lh.logo.Fit(160, 48)
		d.Image(left, 36, w, h, lh.logo)
		top = 36 + h + 22
	}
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
	title, file, wording := "Service certificate", "Service_certificate_", DefaultServiceCertificate
	if letter != api.ServiceCertificate {
		title, file, wording = "Relieving letter", "Relieving_letter_", DefaultRelievingLetter
	}
	if lh.wording != "" {
		wording = lh.wording
	}
	// Z-27e: the company's wording, or the built-in one, with the placeholders filled in.
	paragraphs := fillLetter(wording, map[string]string{"name": who.DisplayName, "code": who.EmployeeCode, "designation": designation,
		"company": signer, "joined": joined.Format("2 January 2006"), "lwd": lwd.Format("2 January 2006")})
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
		if lh.wording == "" {
			d.Text(left, 805, 8, false, "Generated by ACUBE HRMS from the exit record; a provisional template (KL-111).")
		} else {
			d.Text(left, 805, 8, false, "Generated by ACUBE HRMS from the exit record, in the company's wording.")
		}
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
	// The signatory's name and role under the signature (Z-27e: the image the org admin set, or a space
	// to sign), "Authorised signatory" alone until a name is entered.
	if lh.signature != nil {
		w, h := lh.signature.Fit(150, 44)
		if y+h > footTop-60 {
			drawFoot()
			d.Page()
			y = 72
		}
		d.Image(left, y-4, w, h, lh.signature)
		y += h + 10
	} else {
		y += 24
	}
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
