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

func (s *slipPage) table(title string, items []api.PayslipItem, kind api.PayslipItemKind, totalLabel, total string) {
	s.heading(title)
	for _, it := range items {
		if it.Kind == kind {
			s.row(it.Name, indianRupees(it.Value), false)
		}
	}
	s.need(20)
	s.d.Rule(slipLeft, s.y-11, slipRight, s.y-11, 0.5)
	s.y += 2
	s.row(totalLabel, indianRupees(total), true)
}

// payslipPDF draws the payslip and names its file.
func payslipPDF(company string, p api.Payslip, generated time.Time) ([]byte, string) {
	d := pdf.New()
	d.Page()
	s := &slipPage{d: d, y: slipTop, generated: generated}

	title := "Payslip for " + monthLong(p.Period)
	if p.Label != nil {
		title = "Payslip: " + *p.Label + " · " + monthLong(p.Period)
	}
	d.Gray(0.42)
	d.Text(slipLeft, s.y, 9, true, strings.ToUpper(company))
	d.Gray(0)
	d.Text(slipLeft, s.y+24, 18, true, title)
	d.Text(slipLeft, s.y+42, 10, false, "Pay date "+p.PayDate.Format("2 Jan 2006"))
	if p.Held {
		d.TextRight(slipRight, s.y+24, 10, true, "On hold: not paid to the bank")
	}
	s.y += 56
	d.Rule(slipLeft, s.y, slipRight, s.y, 0.5)
	s.y += 22

	pan := "Not furnished"
	if p.Pan != nil {
		pan = *p.Pan
	}
	branch := "—"
	if p.Branch != nil {
		branch = *p.Branch
	}
	daysPaid := days(p.PaidDays) + " of " + strconv.Itoa(p.PeriodDays)
	if p.LopDays > 0 {
		daysPaid += " (" + days(p.LopDays) + " loss of pay)"
	}
	facts := [][2]string{{"Employee", p.Employee.Name}, {"Employee code", p.Employee.Code}, {"PAN", pan}, {"Branch", branch}, {"Days paid", daysPaid}}
	col := (slipRight - slipLeft) / 4
	for i, f := range facts {
		x, y := slipLeft+col*float64(i%4), s.y+float64(i/4)*36
		d.Gray(0.42)
		d.Text(x, y, 8.5, false, f[0])
		d.Gray(0)
		d.Text(x, y+14, 10, true, f[1])
	}
	s.y += 36*float64((len(facts)+3)/4) + 4

	s.table("Earnings", p.Items, api.PayslipItemKindEarning, "Gross earnings", p.Gross)
	s.table("Deductions", p.Items, api.PayslipItemKindDeduction, "Total deductions", p.Deductions)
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

	s.need(44)
	s.y += 8
	d.Fill(slipLeft, s.y, slipRight-slipLeft, 30, 0.93)
	d.Text(slipLeft+10, s.y+20, 12, true, "Net pay")
	d.TextRight(slipRight-10, s.y+20, 12, true, indianRupees(p.Net))
	s.y += 44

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

// indianRupees writes "123456.5" as "Rs 1,23,456.50".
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
	return sign + "Rs " + whole + "." + frac
}
