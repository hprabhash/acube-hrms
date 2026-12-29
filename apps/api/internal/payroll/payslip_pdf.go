package payroll

// The payslip as a PDF (PAY-008, IMP-100). It mirrors the payslip page and is drawn with the
// standard-library writer in platform/pdf. No password: the employee downloads it from their
// own session, with the PAN masked as on the page (the design's PAN password, NFP-06, protects
// a file sent outside the session, and payslips are not emailed).

import (
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

const (
	slipLeft   = 48.0
	slipRight  = pdf.PageWidth - 48
	slipTop    = 60.0
	slipBottom = 770.0
	slipFooter = 805.0
)

type slipPage struct {
	d         *pdf.Doc
	y         float64
	generated time.Time
}

func (s *slipPage) footer() {
	s.d.Gray(0.42)
	s.d.Text(slipLeft, slipFooter, 8, false, "Generated on "+s.generated.Format("2 Jan 2006")+". Computed by ACUBE HRMS.")
	s.d.Gray(0)
}

// need starts a new page when h more points do not fit on this one.
func (s *slipPage) need(h float64) {
	if s.y+h <= slipBottom {
		return
	}
	s.footer()
	s.d.Page()
	s.y = slipTop
}

func (s *slipPage) row(label, value string, bold bool) {
	s.need(16)
	if label != "" {
		s.d.Text(slipLeft, s.y, 10, bold, label)
	}
	s.d.TextRight(slipRight, s.y, 10, bold, value)
	s.y += 16
}

func (s *slipPage) heading(text string) {
	s.need(40)
	s.y += 8
	s.d.Text(slipLeft, s.y, 11, true, text)
	s.y += 8
	s.d.Rule(slipLeft, s.y, slipRight, s.y, 0.5)
	s.y += 14
}

// grid draws label and value cells, cols to a row, each value wrapped to its cell (the last cell of a
// short row takes the rest of it); a row is as tall as its tallest cell (UX-D-003: the employee facts).
func (s *slipPage) grid(cells [][2]string, cols int) {
	w := (slipRight - slipLeft) / float64(cols)
	for i := 0; i < len(cells); i += cols {
		row := cells[i:min(i+cols, len(cells))]
		lines := make([][]string, len(row))
		tall := 1
		for j, c := range row {
			cw := w
			if j == len(row)-1 {
				cw = w * float64(cols-j) // the last cell of a short row takes the rest of it
			}
			lines[j] = s.d.Wrap(c[1], 10, true, cw-10)
			tall = max(tall, len(lines[j]))
		}
		s.need(16 + 13*float64(tall))
		for j, c := range row {
			x := slipLeft + w*float64(j)
			s.d.Gray(0.42)
			s.d.Text(x, s.y, 8.5, false, c[0])
			s.d.Gray(0)
			for k, l := range lines[j] {
				s.d.Text(x, s.y+14+13*float64(k), 10, true, l)
			}
		}
		s.y += 22 + 13*float64(tall)
	}
}

// columns draws the earnings and the deductions side by side (UX-D-009; Payslips.dc.html L1310-1317):
// a heading over each half, a light rule between rows, deductions with a leading dash, and both
// totals on one line. A long list continues on the next page.
func (s *slipPage) columns(p api.Payslip) {
	const gap = 24.0
	w := (slipRight - slipLeft - gap) / 2
	lx, rx := slipLeft, slipLeft+w+gap
	var earn, ded []api.PayslipItem
	for _, it := range p.Items {
		switch it.Kind {
		case api.PayslipItemKindEarning:
			earn = append(earn, it)
		case api.PayslipItemKindDeduction:
			ded = append(ded, it)
		}
	}
	s.need(48)
	s.y += 6
	s.d.Gray(0.42)
	s.d.Text(lx, s.y, 9, true, "Earnings")
	s.d.Text(rx, s.y, 9, true, "Deductions")
	s.d.Gray(0)
	s.y += 4
	cell := func(x float64, it *api.PayslipItem, deduction bool) int {
		if it == nil {
			return 1
		}
		value := indianRupees(it.Value)
		if deduction && !strings.HasPrefix(it.Value, "-") {
			value = "– " + value
		}
		names := s.d.Wrap(it.Name, 10, false, w-s.d.Width(value, 10, false)-12)
		for k, n := range names {
			s.d.Text(x, s.y+14+13*float64(k), 10, false, n)
		}
		s.d.TextRight(x+w, s.y+14, 10, false, value)
		return len(names)
	}
	for i := 0; i < max(len(earn), len(ded)); i++ {
		var e, d *api.PayslipItem
		if i < len(earn) {
			e = &earn[i]
		}
		if i < len(ded) {
			d = &ded[i]
		}
		s.need(34)
		tall := max(cell(lx, e, false), cell(rx, d, true))
		s.y += 6 + 13*float64(tall)
		s.d.Gray(0.82)
		if e != nil {
			s.d.Rule(lx, s.y, lx+w, s.y, 0.4)
		}
		if d != nil {
			s.d.Rule(rx, s.y, rx+w, s.y, 0.4)
		}
		s.d.Gray(0)
	}
	s.need(24)
	s.d.Text(lx, s.y+15, 10, true, "Gross earnings")
	s.d.TextRight(lx+w, s.y+15, 10, true, indianRupees(p.Gross))
	s.d.Text(rx, s.y+15, 10, true, "Total deductions")
	s.d.TextRight(rx+w, s.y+15, 10, true, indianRupees(p.Deductions))
	s.y += 28
}

// payslipPDF draws the payslip without a logo and names its file.
func payslipPDF(company string, p api.Payslip, generated time.Time) ([]byte, string) {
	return payslipPDFOn(nil, company, p, generated)
}

// slipShow is what the payslip template shows beyond the earnings and deductions (UX-D-027;
// PayrollSettings.dc.html SO). defaultSlipShow is the template's default: what the PDF printed before.
type slipShow struct {
	pan, bank, uan, days, leave, ytd, projectedTax, signatory bool
}

var defaultSlipShow = slipShow{pan: true, bank: true, uan: true, days: true, ytd: true}

// slipExtras are what the template adds from outside the payslip: the leave left on the day it is
// drawn, and the authorised signatory with their signature, from the legal details the run recorded.
type slipExtras struct {
	show                     slipShow
	leave                    []leave.Left
	signatory, signatoryRole string
	signature                *pdf.Image
}

// payslipPDFOn draws the payslip with the default template.
func payslipPDFOn(logo *pdf.Image, company string, p api.Payslip, generated time.Time) ([]byte, string) {
	return payslipPDFWith(logo, company, p, generated, slipExtras{show: defaultSlipShow})
}

// payslipPDFOn draws the payslip as the design's slip (UX-D-008 to UX-D-010; Payslips.dc.html
// L1303-1321, PayrollSettings.dc.html .psdoc): the company and its registered office over a heavy
// rule with "Payslip" and the month on the right (the logo above when the company has one), the
// employee's facts, earnings and deductions side by side, the net pay in a tinted band with the
// credited account and the amount in words, the tax year to date, then the employer's contributions,
// tax and legal details.
func payslipPDFWith(logo *pdf.Image, company string, p api.Payslip, generated time.Time, x slipExtras) ([]byte, string) {
	d := pdf.New()
	d.Page()
	s := &slipPage{d: d, y: slipTop, generated: generated}

	title := "Payslip for " + monthLong(p.Period)
	month := monthLong(p.Period)
	if p.Label != nil {
		title = "Payslip: " + *p.Label + " · " + monthLong(p.Period)
		month = *p.Label + " · " + monthLong(p.Period)
	}
	if logo != nil {
		w, h := logo.Fit(132, 40)
		d.Image(slipLeft, 30, w, h, logo)
		s.y = max(slipTop, 30+h+24)
	}
	// UX-D-008: the issuing company (its registered name once entered) with the registered office.
	name := company
	if p.Issuer.LegalName != nil && strings.TrimSpace(*p.Issuer.LegalName) != "" {
		name = *p.Issuer.LegalName
	}
	leftW := (slipRight - slipLeft) * 0.62
	y := s.y
	for _, l := range d.Wrap(name, 15, true, leftW) {
		d.Text(slipLeft, y, 15, true, l)
		y += 18
	}
	y -= 4
	if p.Issuer.RegisteredAddress != nil && strings.TrimSpace(*p.Issuer.RegisteredAddress) != "" {
		d.Gray(0.42)
		for _, l := range wrapLines(d, legaldetails.AddressLines(p.Issuer.RegisteredAddress), 8.5, leftW) {
			d.Text(slipLeft, y, 8.5, false, l)
			y += 11
		}
		d.Gray(0)
	}
	d.TextRight(slipRight, s.y, 13, true, "Payslip")
	d.Gray(0.42)
	d.TextRight(slipRight, s.y+14, 9, false, month)
	d.Gray(0)
	s.y = max(y, s.y+28) + 4
	d.Rule(slipLeft, s.y, slipRight, s.y, 2)
	s.y += 16
	d.Text(slipLeft, s.y, 9, false, "Pay date "+p.PayDate.Format("2 Jan 2006"))
	if p.Held {
		d.TextRight(slipRight, s.y, 9, true, "On hold: not paid to the bank")
	}
	s.y += 20

	pan := "Not furnished"
	if p.Pan != nil {
		pan = *p.Pan
	}
	dash := func(v *string) string {
		if v == nil || *v == "" {
			return "—"
		}
		return *v
	}
	uan := "Not recorded"
	if p.Uan != nil {
		uan = *p.Uan
	}
	daysPaid := days(p.PaidDays) + " of " + strconv.Itoa(p.PeriodDays)
	if p.LopDays > 0 {
		daysPaid += " (" + days(p.LopDays) + " loss of pay)"
	}
	facts := [][2]string{{"Employee", p.Employee.Name}, {"Employee code", p.Employee.Code}, {"Designation", dash(p.Designation)},
		{"Department", dash(p.Department)}, {"Branch", dash(p.Branch)}, {"Date of joining", p.JoiningDate.Format("2 Jan 2006")}}
	// UX-D-027: the template's switches.
	if x.show.pan {
		facts = append(facts, [2]string{"PAN", pan})
	}
	if x.show.uan {
		facts = append(facts, [2]string{"UAN", uan})
	}
	if x.show.days {
		facts = append(facts, [2]string{"Paid days", daysPaid})
	}
	s.grid(facts, 4)
	d.Gray(0.82)
	d.Rule(slipLeft, s.y-6, slipRight, s.y-6, 0.5)
	d.Gray(0)

	s.columns(p)
	// Z-23e (D-16 (5)): a month a revision split shows each part, with its dates, days and salary.
	if p.SalaryParts != nil && len(*p.SalaryParts) > 1 {
		s.heading("Salary in parts")
		for _, x := range *p.SalaryParts {
			value := "—"
			if x.Value != nil {
				value = indianRupees(*x.Value)
			}
			unit := " days paid"
			if x.PaidDays == 1 {
				unit = " day paid"
			}
			s.row(x.From.Format("2 Jan 2006")+" to "+x.To.Format("2 Jan 2006")+", "+days(x.PaidDays)+unit, value, false)
		}
	}

	// UX-D-005, UX-D-010: the net pay emphasised, with the credited account and the amount in words.
	words := d.Wrap(p.NetInWords, 9, false, (slipRight-slipLeft)*0.6)
	band := 34 + 11*float64(len(words))
	s.need(band + 12)
	s.y += 6
	d.Fill(slipLeft, s.y, slipRight-slipLeft, band, 0.92)
	d.Text(slipLeft+12, s.y+18, 10, true, "Net pay")
	credit := ""
	switch {
	case p.Held:
		credit = " · on hold, not paid to the bank"
	case p.BankAccount != nil && x.show.bank:
		credit = " · credited to account " + *p.BankAccount
	}
	if credit != "" {
		d.Text(slipLeft+12+d.Width("Net pay", 10, true), s.y+18, 10, true, credit)
	}
	d.Gray(0.3)
	for i, l := range words {
		d.Text(slipLeft+12, s.y+31+11*float64(i), 9, false, l)
	}
	d.Gray(0)
	d.TextRight(slipRight-12, s.y+band/2+6, 17, true, indianRupees(p.Net))
	s.y += band + 14

	if x.show.ytd {
		s.heading("Year to date")
		s.row("Gross earnings", indianRupees(p.YearToDate.Gross), false)
		s.row("Deductions", indianRupees(p.YearToDate.Deductions), false)
		s.row("Income tax deducted (TDS)", indianRupees(p.YearToDate.Tds), false)
	}

	employer := [][2]string{{"EPF (employer)", p.Employer.Epf}, {"EPS", p.Employer.Eps}, {"EDLI", p.Employer.Edli},
		{"ESI (employer)", p.Employer.Esi}, {"LWF (employer)", p.Employer.Lwf}}
	shown := employer[:0]
	for _, e := range employer {
		if !zeroAmount(e[1]) {
			shown = append(shown, e)
		}
	}
	if len(shown) > 0 {
		s.heading("Employer contributions")
		for _, e := range shown {
			s.row(e[0], indianRupees(e[1]), false)
		}
	}
	s.heading("Tax")
	s.row("Taxable pay this month", indianRupees(p.Taxable), false)
	// Z-25c: a cheap loan's perquisite is in the taxable pay and is not paid.
	if !zeroAmount(p.LoanPerquisite) {
		s.row("of which, perquisite on loans (not paid)", indianRupees(p.LoanPerquisite), false)
	}
	s.row("Income tax deducted (TDS)", indianRupees(p.Tds), false)
	s.row("Projected taxable salary for the year", indianRupees(p.ProjectedTaxable), false)
	if x.show.projectedTax && p.ProjectedTax != nil {
		s.row("Projected annual tax", indianRupees(*p.ProjectedTax), false)
	}
	// UX-D-027: the leave left on the day the PDF is drawn, each paid type with an allowance.
	if x.show.leave && len(x.leave) > 0 {
		s.heading("Leave left on " + generated.Format("2 Jan 2006"))
		for _, l := range x.leave {
			unit := " days"
			if l.Days == "1" {
				unit = " day"
			}
			s.row(l.Name, l.Days+unit, false)
		}
	}

	// IMP-174: the company's legal details its run's approval recorded, "Not set" for each not entered.
	// Each value wraps to the room its label leaves, so a long label and value never collide (Codex, Low).
	is := p.Issuer
	s.heading("Employer details")
	detail := func(label string, lines ...string) {
		room := slipRight - slipLeft - d.Width(label, 10, false) - 16
		for i, line := range wrapLines(d, lines, 10, room) {
			if i > 0 {
				label = ""
			}
			s.row(label, line, false)
		}
	}
	show := legaldetails.Show
	detail("Registered name", show(is.LegalName))
	detail("Registered office", legaldetails.AddressLines(is.RegisteredAddress)...)
	detail("PAN", show(is.Pan))
	detail("TAN", show(is.Tan))
	detail("GSTIN", show(is.Gstin))
	detail("EPF establishment code", show(is.EpfEstablishmentCode))
	detail("ESI employer code", show(is.EsiEmployerCode))
	detail("Professional tax registration", show(is.PtRegistration))
	detail("Labour welfare fund registration", show(is.LwfRegistration))
	detail("Shops and establishments registration", show(is.ShopsActRegistration))
	// UX-D-027: the authorised signatory, with their signature image when the company has one.
	if x.show.signatory && strings.TrimSpace(x.signatory) != "" {
		h := 44.0
		if x.signature != nil {
			_, sh := x.signature.Fit(140, 40)
			h += sh
		}
		s.need(h + 12)
		s.y += 16
		if x.signature != nil {
			w, sh := x.signature.Fit(140, 40)
			d.Image(slipRight-w, s.y, w, sh, x.signature)
			s.y += sh + 4
		}
		d.TextRight(slipRight, s.y+10, 10, true, x.signatory)
		s.y += 14
		if strings.TrimSpace(x.signatoryRole) != "" {
			d.Gray(0.42)
			d.TextRight(slipRight, s.y+10, 9, false, x.signatoryRole)
			d.Gray(0)
			s.y += 14
		}
		d.Gray(0.42)
		d.TextRight(slipRight, s.y+10, 9, false, "Authorised signatory")
		d.Gray(0)
		s.y += 14
	}
	s.footer()

	return d.Bytes(pdf.Info{Title: title, Created: generated}), "Payslip_" + fileStem(p.Period, p.Label) + ".pdf"
}

var months = [...]string{"January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"}

// monthLong is "2026-11" as "November 2026".
func monthLong(period string) string {
	y, m, ok := strings.Cut(period, "-")
	n, err := strconv.Atoi(m)
	if !ok || err != nil || n < 1 || n > 12 {
		return period
	}
	return months[n-1] + " " + y
}

// days writes a day count without a trailing ".0".
func days(v float32) string { return strconv.FormatFloat(float64(v), 'f', -1, 32) }

var nonSlug = regexp.MustCompile(`[^a-z0-9]+`)

// fileStem matches the web's export names: the period, and for an off-cycle run its label.
func fileStem(period string, label *string) string {
	if label == nil {
		return period
	}
	slug := strings.Trim(nonSlug.ReplaceAllString(strings.ToLower(*label), "-"), "-")
	if slug == "" {
		return period + "-off-cycle"
	}
	return period + "-off-cycle-" + slug
}

// wrapLines fits each line to w points at size (pdf.Doc.Wrap: a long word is broken, never lost).
func wrapLines(d *pdf.Doc, lines []string, size, w float64) []string {
	var out []string
	for _, l := range lines {
		out = append(out, d.Wrap(l, size, false, w)...)
	}
	return out
}

func zeroAmount(v string) bool { return strings.Trim(strings.ReplaceAll(v, ".", ""), "0") == "" }

// indianRupees writes "123456.5" as "₹1,23,456.50" (the PDFs embed Inter, which has the rupee
// sign: UX-D-011, D-83).
func indianRupees(v string) string {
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
