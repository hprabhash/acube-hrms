package filings

// The Form 130 Part B/C draft (owner decision F5, in place of Form 16 Part B): one employee's salary and
// tax for a tax year from the approved runs, for the CA to reconcile with the certificate generated on
// the department's portal (Income-tax Rules 2026 rule 215(1)). Part B here is the quarterly summary of
// salary paid and tax deducted; Part C the computation, on the same rules the payroll engine deducts
// TDS with (package statutory), so the CA sees why the deductions were what they were. Marked DRAFT and
// "Verify before filing" on every page; never presented as the certificate.

import (
	"fmt"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// MonthPay is one month's approved pay of the employee (all runs of the month together).
type MonthPay struct {
	Period                      string // "2026-04"
	Gross, Taxable, TDS, PF, PT statutory.Paise
	// Perquisite is the month's loan perquisite, in Taxable and not paid (Z-25c).
	Perquisite statutory.Paise
}

// Form130Input is what the draft is computed from.
type Form130Input struct {
	TaxYear                    int // the year the tax year starts in: 2026 is 2026-27
	Issuer                     Issuer
	EmployeeName, EmployeeCode string
	PAN                        string // last five characters, or empty: not furnished
	Regime                     statutory.Regime
	Age                        int
	Months                     []MonthPay
	// From the latest submitted declaration (IMP-105), with verified proofs where they apply (IMP-137).
	OtherIncome, PreviousIncome, PreviousTDS, PreviousPF statutory.Paise
	Section80C, HomeLoanInterest, HRAExempt              statutory.Paise
	NoPAN                                                bool
	// Other is the declaration's other old-regime deductions (Z-21): s.126 to s.129, s.133, s.124(3)
	// and s.153, with their flags; the 80C, home-loan and HRA fields above are not read from it.
	Other statutory.Deductions
	// Z-21d (F4): the period of employment within the tax year and the employee's address, as Part A
	// gives them; a zero date or no address prints as not recorded.
	EmployedFrom, EmployedTo time.Time
	EmployeeAddress          []string
	// Z-28e3 (KL-156 F3): the TDS deposits and Form 138 receipt numbers payroll recorded in the filing
	// tracker, for Part B; an empty receipt is not recorded.
	Deposits []TDSDeposit
	Receipts [4]string
}

// TDSDeposit is a month's TDS deposit as the filing tracker recorded it: the challan serial number, the
// bank's BSR code and the day paid. The challan's amount is the company's, not the employee's share, so
// Part B prints the employee's tax deducted from the months instead.
type TDSDeposit struct {
	Period           string // "2026-04"
	FiledOn          time.Time
	Challan, BSRCode string
}

// Quarter is Part B's line: salary paid and tax deducted in a quarter.
type Quarter struct {
	Label     string
	Paid, TDS statutory.Paise
}

// Form130Computation is Part C.
type Form130Computation struct {
	Quarters          []Quarter
	Gross             statutory.Paise // all earnings paid
	NotTaxable        statutory.Paise // earnings paid that are not taxable (reimbursements and the like)
	Perquisites       statutory.Paise // taxable and not paid: the loan perquisite (Z-25c), section 17(2)
	Salary            statutory.Paise // taxable salary paid here and declared from earlier employers
	StandardDeduction statutory.Paise
	Section80C        statutory.Paise // under the old regime: declared, plus PF deducted here and earlier, before the cap
	HomeLoanInterest  statutory.Paise
	HRAExempt         statutory.Paise
	Other             statutory.Deductions // under the old regime: the other deductions as declared, before their limits (Z-21)
	// Z-21d (F5): the form's subtotals. SalaryIncome is income under the head Salaries; HomeLoanAllowed
	// the home-loan interest within its limit (house property, old regime); GrossTotal the gross total
	// income before the Chapter VIII deductions.
	SalaryIncome, HomeLoanAllowed, GrossTotal statutory.Paise
	PT                                        statutory.Paise // professional tax deducted by this employer in the year
	PTDeducted                                statutory.Paise // the part deducted from salary income: all of it under the old regime, none under the new (IMP-191, F1)
	Tax                                       statutory.TaxResult
	TaxDue                                    statutory.Paise // the tax, or the no-PAN amount where higher
	TDS                                       statutory.Paise // deducted by this employer
	Balance                                   statutory.Paise // tax due less all TDS: positive still payable, negative deducted in excess
}

// ComputeForm130 works out Parts B and C.
func ComputeForm130(rules *statutory.Rules, in Form130Input) (Form130Computation, error) {
	var c Form130Computation
	start := time.Date(in.TaxYear, time.April, 1, 0, 0, 0, 0, time.UTC)
	labels := []string{"April to June", "July to September", "October to December", "January to March"}
	c.Quarters = make([]Quarter, 4)
	for i := range c.Quarters {
		c.Quarters[i].Label = labels[i]
	}
	var pf statutory.Paise
	for _, m := range in.Months {
		p, err := time.Parse("2006-01", m.Period)
		if err != nil || p.Before(start) || !p.Before(start.AddDate(1, 0, 0)) {
			return c, fmt.Errorf("filings: month %q is outside tax year %d", m.Period, in.TaxYear)
		}
		q := (int(p.Month()) + 8) % 12 / 3 // April-June 0 ... January-March 3
		c.Quarters[q].Paid += m.Gross
		c.Quarters[q].TDS += m.TDS
		c.Gross += m.Gross
		c.Salary += m.Taxable
		c.Perquisites += m.Perquisite
		c.TDS += m.TDS
		c.PT += m.PT
		pf += m.PF
	}
	c.NotTaxable = c.Gross - (c.Salary - c.Perquisites)
	c.Salary += in.PreviousIncome
	rule, err := rules.TaxRuleOn(start)
	if err != nil {
		return c, err
	}
	tin := statutory.TaxInput{Regime: in.Regime, GrossSalary: c.Salary, OtherIncome: in.OtherIncome, ProfessionalTax: c.PT, Age: in.Age, TaxYearStart: start}
	switch in.Regime {
	case statutory.RegimeOld:
		c.StandardDeduction = min(rule.Old.StandardDeduction, c.Salary)
		if rule.Old.AllowsProfessionalTax {
			c.PTDeducted = min(c.PT, c.Salary-c.StandardDeduction)
		}
		c.Section80C = in.Section80C + pf + in.PreviousPF
		c.HomeLoanInterest = in.HomeLoanInterest
		c.HRAExempt = in.HRAExempt
		c.Other = in.Other
		tin.Deductions = in.Other
		tin.Deductions.Section80C, tin.Deductions.HomeLoanInterest, tin.Deductions.HRAExempt = c.Section80C, c.HomeLoanInterest, c.HRAExempt
	case statutory.RegimeNew:
		c.StandardDeduction = min(rule.New.StandardDeduction, c.Salary)
	default:
		return c, fmt.Errorf("filings: unknown regime %q", in.Regime)
	}
	c.SalaryIncome = max(c.Salary-c.StandardDeduction-c.PTDeducted-c.HRAExempt, 0)
	if in.Regime == statutory.RegimeOld {
		c.HomeLoanAllowed = min(max(c.HomeLoanInterest, 0), rule.CapHomeLoan)
	}
	c.GrossTotal = c.SalaryIncome + in.OtherIncome - c.HomeLoanAllowed
	if c.Tax, err = rules.AnnualTax(tin); err != nil {
		return c, err
	}
	c.TaxDue = c.Tax.Total
	if in.NoPAN {
		if c.TaxDue, _, err = rules.NoPANTax(c.Tax, start); err != nil {
			return c, err
		}
	}
	c.Balance = c.TaxDue - c.TDS - in.PreviousTDS
	return c, nil
}

const (
	fLeft   = 48.0
	fRight  = pdf.PageWidth - 48
	fTop    = 60.0
	fBottom = 770.0
	fFooter = 805.0
)

type draftPage struct {
	d         *pdf.Doc
	y         float64
	generated time.Time
}

func (s *draftPage) footer() {
	s.d.Gray(0.42)
	s.d.Text(fLeft, fFooter-12, 8, true, "DRAFT. Verify before filing. Not the certificate: issue Form No. 130 generated from the income-tax portal (rule 215(1)).")
	s.d.Text(fLeft, fFooter, 8, false, "Generated on "+s.generated.Format("2 Jan 2006")+" from approved payroll runs by ACUBE HRMS. Provisional; no compliance is claimed.")
	s.d.Gray(0)
}

func (s *draftPage) need(h float64) {
	if s.y+h <= fBottom {
		return
	}
	s.footer()
	s.d.Page()
	s.y = fTop
}

func (s *draftPage) row(label, value string, bold bool) {
	room := fRight - fLeft - s.d.Width(value, 10, bold) - 16
	for i, l := range s.d.Wrap(label, 10, bold, room) {
		s.need(16)
		s.d.Text(fLeft, s.y, 10, bold, l)
		if i == 0 {
			s.d.TextRight(fRight, s.y, 10, bold, value)
		}
		s.y += 16
	}
}

func (s *draftPage) heading(text string) {
	s.need(40)
	s.y += 8
	s.d.Text(fLeft, s.y, 11, true, text)
	s.y += 8
	s.d.Rule(fLeft, s.y, fRight, s.y, 0.5)
	s.y += 14
}

func (s *draftPage) para(text string, size float64) {
	for _, l := range s.d.Wrap(text, size, false, fRight-fLeft) {
		s.need(size + 4)
		s.d.Text(fLeft, s.y, size, false, l)
		s.y += size + 4
	}
}

// money writes paise as "₹1,23,456.00" (Indian grouping), with a minus sign when negative; the
// PDFs embed Inter, which has the rupee sign (UX-D-011, D-83).
func money(p statutory.Paise) string {
	sign := ""
	if p < 0 {
		sign, p = "-", -p
	}
	whole := strconv.FormatInt(int64(p)/100, 10)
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
	return fmt.Sprintf("%s₹%s.%02d", sign, whole, int64(p)%100)
}

// Form130PDF draws the draft and names its file.
func Form130PDF(in Form130Input, c Form130Computation, generated time.Time) File {
	year := fmt.Sprintf("%d-%02d", in.TaxYear, (in.TaxYear+1)%100)
	d := pdf.New()
	d.Page()
	s := &draftPage{d: d, y: fTop, generated: generated}
	d.Fill(fLeft, s.y-14, fRight-fLeft, 22, 0.9)
	d.Text(fLeft+8, s.y+2, 11, true, "DRAFT - Verify before filing")
	s.y += 26
	d.Text(fLeft, s.y+10, 16, true, "Form No. 130, Parts B and C: draft salary computation")
	s.y += 30
	s.para("Tax year "+year+". Prepared from approved payroll runs for the employer's CA to reconcile with Form No. 130 generated "+
		"and downloaded from the income-tax portal (Income-tax Rules 2026, rule 215). This is not the certificate. "+Notice, 9)
	pan := "Not furnished"
	if in.PAN != "" {
		pan = "XXXXX" + in.PAN
	}
	is := in.Issuer
	s.heading("Employer and employee")
	s.row("Employer", show(is.LegalName), false)
	addr := is.Address
	if len(addr) == 0 {
		addr = []string{NotSet}
	}
	s.row("Registered office", strings.Join(addr, ", "), false)
	s.row("TAN of the deductor", show(is.TAN), false)
	s.row("PAN of the deductor", show(is.PAN), false)
	s.row("Employee", cleanName(in.EmployeeName)+" ("+in.EmployeeCode+")", false)
	s.row("PAN of the employee", pan, false)
	home := NotSet
	if len(in.EmployeeAddress) > 0 {
		home = strings.Join(in.EmployeeAddress, ", ")
	}
	s.row("Address of the employee", home, false)
	period := NotSet
	if !in.EmployedFrom.IsZero() && !in.EmployedTo.IsZero() {
		period = in.EmployedFrom.Format("2 Jan 2006") + " to " + in.EmployedTo.Format("2 Jan 2006")
	}
	s.row("Period of employment", period, false)
	regime := "New regime (default)"
	if in.Regime == statutory.RegimeOld {
		regime = "Old regime (declared by the employee)"
	}
	s.row("Tax regime used for TDS", regime, false)

	s.heading("Part B (draft): salary paid and tax deducted, by quarter")
	for _, q := range c.Quarters {
		s.row(q.Label+": paid "+money(q.Paid), "TDS "+money(q.TDS), false)
	}
	s.row("Total paid", money(c.Gross), true)
	s.row("Total tax deducted by this employer", money(c.TDS), true)
	// Z-28e3 (KL-156 F3): the receipts and challans from the filing tracker.
	for i, q := range c.Quarters {
		receipt := in.Receipts[i]
		if receipt == "" {
			receipt = "Not recorded"
		}
		s.row("Form 138 receipt number, "+q.Label, receipt, false)
	}
	s.row("TDS deposited (challans recorded in the filing tracker)", "", true)
	if len(in.Deposits) == 0 {
		s.para("No TDS deposit is recorded in the filing tracker; the CA completes the challans from the portal.", 9)
	} else {
		deposits := map[string]TDSDeposit{}
		for _, d := range in.Deposits {
			deposits[d.Period] = d
		}
		for _, m := range in.Months {
			if m.TDS <= 0 {
				continue
			}
			p, _ := time.Parse("2006-01", m.Period)
			text := "Not recorded"
			if d, ok := deposits[m.Period]; ok {
				text = "challan " + d.Challan + ", BSR code " + d.BSRCode + ", " + d.FiledOn.Format("2 Jan 2006")
			}
			s.row(p.Format("January 2006"), text, false)
		}
	}

	s.heading("Part C (draft): computation of income and tax")
	s.row("Gross salary paid by this employer", money(c.Gross), false)
	if c.Perquisites > 0 {
		s.row("Add: value of perquisites, section 17(2) (loans from the employer)", money(c.Perquisites), false)
	}
	if in.PreviousIncome > 0 {
		s.row("Add: salary from earlier employers this year (declared)", money(in.PreviousIncome), false)
	}
	s.row("Less: earnings not taxable (for example reimbursements)", money(c.NotTaxable), false)
	old := in.Regime == statutory.RegimeOld
	if old {
		s.row("Less: house rent allowance exempt", money(c.HRAExempt), false)
	}
	s.row("Less: standard deduction", money(c.StandardDeduction), false)
	if old {
		s.row("Less: professional tax paid (old regime)", money(c.PTDeducted), false)
	}
	s.row("Income chargeable under the head Salaries", money(c.SalaryIncome), true)
	if in.OtherIncome > 0 {
		s.row("Add: income from other sources declared", money(in.OtherIncome), false)
	}
	if c.HomeLoanAllowed > 0 {
		s.row("Less: interest on a home loan (house property; declared "+money(c.HomeLoanInterest)+", within the limit)", money(c.HomeLoanAllowed), false)
	}
	s.row("Gross total income", money(c.GrossTotal), true)
	if old {
		s.row("Less: section 123 items (section 80C of the 1961 Act), PF included (before the cap)", money(c.Section80C), false)
		o := c.Other
		for _, r := range []struct {
			label  string
			amount statutory.Paise
		}{
			{"Less: health insurance, self and family, section 126 (80D) (before the limit)", o.Section80DSelf},
			{"Less: health insurance, parents, section 126 (80D) (before the limit)", o.Section80DParents},
			{"Less: a dependant with a disability, section 127 (80DD) (before the limit)", o.Section80DD},
			{"Less: treatment of a specified disease, section 128 (80DDB) (before the limit)", o.Section80DDB},
			{"Less: education-loan interest, section 129 (80E)", o.Section80E},
			{"Less: donations, section 133 (80G) (before the limit)", o.Section80G},
			{"Less: own NPS contribution, section 124(3) (80CCD(1B)) (before the limit)", o.NPS},
			{"Less: interest on deposits, section 153 (80TTA/80TTB) (before the limit)", o.SavingsInterest + o.DepositInterest},
		} {
			if r.amount > 0 {
				s.row(r.label, money(r.amount), false)
			}
		}
	}
	s.row("Total income", money(c.Tax.Taxable), true)
	s.row("Tax on total income", money(c.Tax.SlabTax), false)
	s.row("Less: rebate", money(c.Tax.Rebate), false)
	s.row("Add: surcharge", money(c.Tax.Surcharge), false)
	s.row("Add: health and education cess", money(c.Tax.Cess), false)
	s.row("Tax payable", money(c.Tax.Total), true)
	if in.NoPAN {
		s.row("Tax to deduct without a valid PAN", money(c.TaxDue), true)
	}
	s.row("Less: tax deducted by this employer", money(c.TDS), false)
	if in.PreviousTDS > 0 {
		s.row("Less: tax deducted by earlier employers (declared)", money(in.PreviousTDS), false)
	}
	label := "Balance payable"
	if c.Balance < 0 {
		label = "Deducted in excess"
	}
	s.row(label, money(max(c.Balance, -c.Balance)), true)
	if in.Regime != statutory.RegimeOld {
		s.row("Professional tax deducted (not deductible from income under the new regime)", money(c.PT), false)
	}
	s.y += 6
	s.para("Rules: "+c.Tax.Version.Source.Ref+" (tag "+string(c.Tax.Version.Source.Tag)+"). Format: "+Form130Format.Name+
		", provisional: "+strings.Join(Form130Format.Unverified, "; ")+".", 8)
	s.footer()
	name := "Form130_PartBC_DRAFT_" + year + "_" + safeFile(in.EmployeeCode) + "_VERIFY-BEFORE-FILING.pdf"
	content := d.Bytes(pdf.Info{Title: "Form No. 130 Parts B and C draft, " + year, Created: generated})
	return File{Name: name, MediaType: "application/pdf", Content: content, Rows: 1, Notice: Notice, Format: Form130Format,
		Totals: map[string]statutory.Paise{"gross": c.Gross, "tds": c.TDS, "tax": c.TaxDue}}
}

// safeFile keeps letters, digits and dashes.
func safeFile(s string) string {
	out := strings.Map(func(r rune) rune {
		if r >= 'A' && r <= 'Z' || r >= 'a' && r <= 'z' || r >= '0' && r <= '9' || r == '-' {
			return r
		}
		return '-'
	}, s)
	if out == "" {
		return "employee"
	}
	return out
}
