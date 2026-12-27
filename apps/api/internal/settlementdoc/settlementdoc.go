// Package settlementdoc reads a full-and-final settlement statement as stored (IMP-125) and draws
// it as a PDF, for payroll (package payroll) and for HR covering the employee (package exits).
// Row security decides who reads it: payroll, HR covering the employee, and the employee once
// approved (migration 00058).
package settlementdoc

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

const personName = `concat_ws(' ', coalesce(nullif(e.preferred_name, ''), e.first_name), e.last_name)`

const selectSettlement = `SELECT s.run_id, s.exit_case_id, e.id, e.employee_code, ` + personName + `, c.separation_type, c.status,
	s.last_working_day, s.fixed_gross::text, s.gross::text, s.deductions::text, s.net::text, s.receivable::text,
	s.shortfall_days, s.shortfall_value::text, s.notice_pay_days, s.notice_pay_in_lieu_days,
	trim_scale(s.earned_leave_days)::text, trim_scale(s.earned_leave_entered)::text, s.cap_base::text, s.cap::text,
	s.settlement_due, s.gratuity_due, s.letters_due, s.gratuity_review, s.gratuity_review_reason, s.month_paid_run,
	e.employment_type, s.gratuity_days_entered, s.gratuity_days_counted, s.gratuity_forfeited::text, s.gratuity_forfeit_ground,
	s.gratuity_forfeit_reason, s.gratuity_interest::text, s.retrenchment, s.misconduct,
	EXISTS (SELECT 1 FROM settlement_lines g WHERE g.tenant_id = s.tenant_id AND g.run_id = s.run_id AND g.code = 'GRATUITY' AND g.value > 0),
	app.open_claims(s.employee_id) -- Z-26f: claims waiting for a decision; null for a reader who reads no claims
	FROM settlements s
	JOIN exit_cases c ON c.tenant_id = s.tenant_id AND c.id = s.exit_case_id
	JOIN employees e ON e.tenant_id = s.tenant_id AND e.id = s.employee_id `

// ByRun and ByExit say what Read looks a settlement up by.
const (
	ByRun  = "s.run_id"
	ByExit = "s.exit_case_id"
)

// Read is the settlement of a run (ByRun) or an exit (ByExit), as the caller may read it; false
// when there is none they may read. today is the company's business date, for the overdue flags
// and the letters.
func Read(ctx context.Context, tx db.Tx, by string, id openapi_types.UUID, today time.Time) (api.Settlement, bool, error) {
	if by != ByRun && by != ByExit {
		return api.Settlement{}, false, errors.New("settlementdoc: unknown key")
	}
	var x api.Settlement
	var sepType, status string
	var lwd, dueS, dueG, dueL time.Time
	var gratuity bool
	var employment string
	var forfeited, ground, reason *string
	err := tx.QueryRow(ctx, selectSettlement+`WHERE `+by+` = $1`, id).Scan(&x.RunId, &x.ExitId, &x.Employee.Id, &x.Employee.EmployeeCode,
		&x.Employee.DisplayName, &sepType, &status, &lwd, &x.FixedGross, &x.Gross, &x.Deductions, &x.Net, &x.Receivable,
		&x.ShortfallDays, &x.ShortfallValue, &x.NoticePayDays, &x.NoticePayInLieuDays, &x.EarnedLeaveDays, &x.EarnedLeaveEntered,
		&x.CapBase, &x.Cap, &dueS, &dueG, &dueL, &x.GratuityReview, &x.GratuityReviewReason, &x.MonthPaidByRun,
		&employment, &x.GratuityDaysEntered, &x.GratuityDaysCounted, &forfeited, &ground, &reason, &x.GratuityInterest,
		&x.Retrenchment, &x.Misconduct, &gratuity, &x.OpenClaims)
	if errors.Is(err, pgx.ErrNoRows) {
		return x, false, nil
	}
	if err != nil {
		return x, false, err
	}
	x.SeparationType, x.Status = api.ExitSeparationType(sepType), api.ExitStatus(status)
	x.EmploymentType = api.EmploymentType(employment)
	if forfeited != nil && ground != nil && reason != nil {
		x.GratuityForfeiture = &api.GratuityForfeiture{Forfeited: *forfeited, Ground: api.GratuityForfeitureGround(*ground), Reason: *reason}
	}
	x.LastWorkingDay = openapi_types.Date{Time: lwd}
	paid := x.Status == api.ExitStatusClosed
	x.Due = api.SettlementDue{Settlement: openapi_types.Date{Time: dueS}, Gratuity: openapi_types.Date{Time: dueG},
		Letters: openapi_types.Date{Time: dueL}, SettlementOverdue: !paid && today.After(dueS),
		GratuityOverdue: gratuity && !paid && today.After(dueG)}
	x.LettersAvailable = !today.Before(lwd)
	// On a death, the gratuity is paid to the nominees (SS Code s.53(2), s.55; Z-22c).
	x.GratuityNominees = []api.GratuityNominee{}
	if sepType == "death" {
		rows, err := tx.Query(ctx, `SELECT full_name, relation, share_percent::text, minor, guardian_name, guardian_relation FROM app.gratuity_nominees($1)`, x.Employee.Id)
		if err != nil {
			return x, false, err
		}
		for rows.Next() {
			var n api.GratuityNominee
			var relation string
			if err := rows.Scan(&n.FullName, &relation, &n.SharePercent, &n.Minor, &n.GuardianName, &n.GuardianRelation); err != nil {
				rows.Close()
				return x, false, err
			}
			n.Relation = api.FamilyRelation(relation)
			x.GratuityNominees = append(x.GratuityNominees, n)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return x, false, err
		}
	}
	rows, err := tx.Query(ctx, `SELECT position, code, label, kind, value::text, wage, basis FROM settlement_lines
		WHERE run_id = $1 ORDER BY position`, x.RunId)
	if err != nil {
		return x, false, err
	}
	defer rows.Close()
	x.Lines = []api.SettlementLine{}
	for rows.Next() {
		var l api.SettlementLine
		var kind string
		if err := rows.Scan(&l.Position, &l.Code, &l.Label, &kind, &l.Value, &l.Wage, &l.Basis); err != nil {
			return x, false, err
		}
		l.Kind = api.SettlementLineKind(kind)
		x.Lines = append(x.Lines, l)
	}
	return x, true, rows.Err()
}

// Company is the bound company's name, for documents.
func Company(ctx context.Context, tx db.Tx, b db.Binding) (string, error) {
	var name string
	err := tx.QueryRow(ctx, `SELECT name FROM tenants WHERE id = $1`, b.TenantID).Scan(&name)
	return name, err
}

// ---- The statement PDF ----

const (
	left   = 48.0
	right  = pdf.PageWidth - 48
	top    = 60.0
	bottom = 770.0
	footer = 805.0
)

type page struct {
	d         *pdf.Doc
	y         float64
	generated time.Time
}

func (p *page) foot() {
	p.d.Gray(0.42)
	p.d.Text(left, footer, 8, false, "Generated on "+p.generated.Format("2 Jan 2006")+". Computed by ACUBE HRMS on provisional rules (BR-EXT-001); not a statement of statutory compliance.")
	p.d.Gray(0)
}

func (p *page) need(h float64) {
	if p.y+h <= bottom {
		return
	}
	p.foot()
	p.d.Page()
	p.y = top
}

// wrap breaks s into lines no wider than w at size.
func (p *page) wrap(s string, size, w float64) []string {
	var out []string
	line := ""
	for _, word := range strings.Fields(s) {
		next := word
		if line != "" {
			next = line + " " + word
		}
		if p.d.Width(next, size, false) > w && line != "" {
			out = append(out, line)
			next = word
		}
		line = next
	}
	if line != "" {
		out = append(out, line)
	}
	return out
}

func (p *page) heading(text string) {
	p.need(40)
	p.y += 8
	p.d.Text(left, p.y, 11, true, text)
	p.y += 8
	p.d.Rule(left, p.y, right, p.y, 0.5)
	p.y += 14
}

func (p *page) row(label, value string, bold bool) {
	p.need(16)
	p.d.Text(left, p.y, 10, bold, label)
	p.d.TextRight(right, p.y, 10, bold, value)
	p.y += 16
}

// line is a statement line with its basis in small grey text under it.
func (p *page) line(l api.SettlementLine) {
	// The basis is written with a hyphen-minus, as the amounts are ("-₹1,500.00").
	basis := p.wrap(strings.ReplaceAll(l.Basis, "−", "-"), 8, right-left-110)
	p.need(16 + 11*float64(len(basis)))
	p.d.Text(left, p.y, 10, false, l.Label)
	p.d.TextRight(right, p.y, 10, false, Rupees(l.Value))
	p.y += 13
	p.d.Gray(0.42)
	for _, b := range basis {
		p.d.Text(left+8, p.y, 8, false, b)
		p.y += 11
	}
	p.d.Gray(0)
	p.y += 4
}

var kinds = []struct {
	kind  api.SettlementLineKind
	title string
}{
	{api.SettlementLineKindEarning, "Earnings"},
	{api.SettlementLineKindDeduction, "Statutory deductions"},
	{api.SettlementLineKindRecovery, "Recoveries"},
	{api.SettlementLineKindInfo, "For information (not counted)"},
}

// StatementPDF draws the settlement statement and names its file.
// legal are the company's legal details the settlement run's approval recorded (KL-150).
func StatementPDF(company string, s api.Settlement, legal legaldetails.Details, generated time.Time) ([]byte, string) {
	return StatementOn(nil, company, s, legal, generated)
}

// StatementOn draws the statement with the company logo at the top (Z-27e; owner decision D-14 (4));
// a nil logo draws it as StatementPDF.
func StatementOn(logo *pdf.Image, company string, s api.Settlement, legal legaldetails.Details, generated time.Time) ([]byte, string) {
	d := pdf.New()
	d.Page()
	p := &page{d: d, y: top, generated: generated}
	if logo != nil {
		w, h := logo.Fit(140, 40)
		d.Image(left, 30, w, h, logo)
		p.y = max(top, 30+h+20)
	}
	title := "Full and final settlement"
	d.Gray(0.42)
	d.Text(left, p.y, 9, true, strings.ToUpper(company))
	d.Gray(0)
	d.Text(left, p.y+24, 18, true, title)
	d.Text(left, p.y+42, 10, false, fmt.Sprintf("%s · %s · last working day %s", s.Employee.DisplayName, s.Employee.EmployeeCode,
		s.LastWorkingDay.Format("2 Jan 2006")))
	p.y += 56
	d.Rule(left, p.y, right, p.y, 0.5)
	p.y += 22

	for _, k := range kinds {
		var shown []api.SettlementLine
		for _, l := range s.Lines {
			if l.Kind == k.kind {
				shown = append(shown, l)
			}
		}
		if len(shown) == 0 {
			continue
		}
		p.heading(k.title)
		for _, l := range shown {
			p.line(l)
		}
	}

	p.heading("Totals")
	p.row("Gross earnings", Rupees(s.Gross), false)
	p.row("Deductions and recoveries", Rupees(s.Deductions), false)
	p.need(44)
	p.y += 8
	d.Fill(left, p.y, right-left, 30, 0.93)
	d.Text(left+10, p.y+20, 12, true, "Net payable")
	d.TextRight(right-10, p.y+20, 12, true, Rupees(s.Net))
	p.y += 44
	if s.Receivable != "0.00" {
		p.row("Receivable from the employee", Rupees(s.Receivable), true)
	}

	p.heading("Due dates")
	p.row("Settlement", s.Due.Settlement.Format("2 Jan 2006"), false)
	p.row("Gratuity", s.Due.Gratuity.Format("2 Jan 2006"), false)
	p.row("Service certificate and relieving letter", s.Due.Letters.Format("2 Jan 2006"), false)

	// KL-150: the employer's legal details, as the payslip prints them; "Not set" for each not
	// entered. A value wraps to the room its label leaves, so the two never collide.
	p.heading("Employer details")
	detail := func(label string, values ...string) {
		room := right - left - d.Width(label, 10, false) - 16
		first := true
		for _, v := range values {
			for _, line := range p.wrap(v, 10, room) {
				if !first {
					label = ""
				}
				p.row(label, line, false)
				first = false
			}
		}
	}
	show := legaldetails.Show
	detail("Registered name", show(legal.LegalName))
	detail("Registered office", legaldetails.AddressLines(legal.RegisteredAddress)...)
	detail("PAN", show(legal.Pan))
	detail("TAN", show(legal.Tan))
	detail("GSTIN", show(legal.Gstin))
	detail("EPF establishment code", show(legal.EpfEstablishmentCode))
	detail("ESI employer code", show(legal.EsiEmployerCode))
	detail("Professional tax registration", show(legal.PtRegistration))
	detail("Labour welfare fund registration", show(legal.LwfRegistration))
	detail("Shops and establishments registration", show(legal.ShopsActRegistration))
	p.foot()
	name := "Settlement_" + string(s.Employee.EmployeeCode) + ".pdf"
	return d.Bytes(pdf.Info{Title: title + " · " + s.Employee.DisplayName, Created: generated}), name
}

// Rupees writes "123456.5" as "₹1,23,456.50" (the PDFs embed Inter, which has the rupee sign:
// UX-D-011, D-83).
func Rupees(v string) string {
	sign := ""
	if strings.HasPrefix(v, "-") {
		sign, v = "-", v[1:]
	}
	whole, frac, _ := strings.Cut(v, ".")
	frac = (frac + "00")[:2]
	if whole == "" {
		whole = "0"
	}
	if len(whole) > 3 {
		head, last := whole[:len(whole)-3], whole[len(whole)-3:]
		var parts []string
		for len(head) > 2 {
			parts = append([]string{head[len(head)-2:]}, parts...)
			head = head[:len(head)-2]
		}
		if head != "" {
			parts = append([]string{head}, parts...)
		}
		whole = strings.Join(parts, ",") + "," + last
	}
	return sign + "₹" + whole + "." + frac
}
