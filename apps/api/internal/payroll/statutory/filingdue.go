package statutory

import (
	"fmt"
	"regexp"
	"time"
)

// Filing kinds the tracker derives from approved payroll runs (Z-28e; KL-157).
const (
	FilingPF           = "pf"
	FilingESI          = "esi"
	FilingTDSDeposit   = "tds_deposit"
	FilingTDSStatement = "tds_statement"
	FilingPT           = "pt"
	FilingLWF          = "lwf"
)

// FilingDueRule is when each statutory filing falls due (Z-28e; owner decisions D-10, D-15;
// STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md). PF and ESI are due a number of days after the wage
// month ends; the TDS deposit on a day of the next month, March's by a day of April; each quarter's TDS
// statement (Form 138) on a month-day, Q1 and Q2 in the tax year's first calendar year, Q3 and Q4 in
// the second; a state's LWF a number of days after the month it was deducted. The professional tax
// statement keeps the PT register's rule (IMP-191). Provisional until the payroll adviser confirms it.
type FilingDueRule struct {
	Version
	PFDays, ESIDays    int
	TDSDepositDay      int
	TDSMarchDepositDay int
	StatementDates     [4]MonthDay
	LWFDays            map[string]int
	// PTDays is the professional tax statement's due date per PT code, days after the statement's
	// period ends (UX-D-038; owner decision D-80 (10)): empty by default, set by payroll per state.
	// A code without one keeps Karnataka's s.6A rule when it is KA, and has no due date otherwise.
	PTDays map[string]int
}

// MonthDay is a day of a calendar month, without the year.
type MonthDay struct{ Month, Day int }

func (r FilingDueRule) version() Version { return r.Version }

// FilingDue is the rule in force on a day.
func (r *Rules) FilingDue(on time.Time) (FilingDueRule, error) {
	return pick(r.FilingDueRules, on)
}

func monthEnd(month time.Time) time.Time {
	return time.Date(month.Year(), month.Month()+1, 0, 0, 0, 0, 0, time.UTC)
}

// MonthlyDue is the due date of a PF, ESI or TDS deposit filing of a wage month (any day in it).
func (r FilingDueRule) MonthlyDue(kind string, month time.Time) time.Time {
	end := monthEnd(month)
	switch kind {
	case FilingPF:
		return end.AddDate(0, 0, r.PFDays)
	case FilingESI:
		return end.AddDate(0, 0, r.ESIDays)
	}
	if month.Month() == time.March {
		return time.Date(month.Year(), time.April, r.TDSMarchDepositDay, 0, 0, 0, 0, time.UTC)
	}
	return time.Date(end.Year(), end.Month()+1, r.TDSDepositDay, 0, 0, 0, 0, time.UTC)
}

// StatementDue is the due date of a tax year's quarter's TDS statement (quarter 1 to 4; the tax year by
// its first calendar year).
func (r FilingDueRule) StatementDue(taxYear, quarter int) time.Time {
	md := r.StatementDates[quarter-1]
	year := taxYear
	if quarter > 2 {
		year++
	}
	return time.Date(year, time.Month(md.Month), md.Day, 0, 0, 0, 0, time.UTC)
}

// LWFDue is the due date of a state's LWF deducted in a month; false when the rule names no date for it.
func (r FilingDueRule) LWFDue(state string, month time.Time) (time.Time, bool) {
	days, ok := r.LWFDays[state]
	if !ok {
		return time.Time{}, false
	}
	return monthEnd(month).AddDate(0, 0, days), true
}

// PTDue is the due date of a PT code's statement whose period ends in a month; false when the rule
// names no days for that code.
func (r FilingDueRule) PTDue(code string, periodEnd time.Time) (time.Time, bool) {
	days, ok := r.PTDays[code]
	if !ok {
		return time.Time{}, false
	}
	return monthEnd(periodEnd).AddDate(0, 0, days), true
}

type filingDueJSON struct {
	PFDays             *int           `json:"pfDays"`
	ESIDays            *int           `json:"esiDays"`
	TDSDepositDay      *int           `json:"tdsDepositDay"`
	TDSMarchDepositDay *int           `json:"tdsMarchDepositDay"`
	StatementDue       []string       `json:"statementDue"`
	LWFDays            map[string]int `json:"lwfDays"`
	PTDays             map[string]int `json:"ptDays,omitempty"`
}

var (
	monthDayPattern = regexp.MustCompile(`^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$`)
	statePattern    = regexp.MustCompile(`^[A-Z]{2}$`)
	ptCodePattern   = regexp.MustCompile(`^[A-Z][A-Z-]{1,19}$`)
)

func (j filingDueJSON) rule(v Version) (FilingDueRule, error) {
	if j.PFDays == nil || j.ESIDays == nil || j.TDSDepositDay == nil || j.TDSMarchDepositDay == nil || len(j.StatementDue) != 4 {
		return FilingDueRule{}, bad("give the PF and ESI days, the TDS deposit days and the four statement dates")
	}
	r := FilingDueRule{Version: v, PFDays: *j.PFDays, ESIDays: *j.ESIDays, TDSDepositDay: *j.TDSDepositDay, TDSMarchDepositDay: *j.TDSMarchDepositDay,
		LWFDays: map[string]int{}}
	if r.PFDays < 0 || r.PFDays > 60 || r.ESIDays < 0 || r.ESIDays > 60 {
		return r, bad("PF and ESI are due 0 to 60 days after the month")
	}
	if r.TDSDepositDay < 1 || r.TDSDepositDay > 28 || r.TDSMarchDepositDay < 1 || r.TDSMarchDepositDay > 30 {
		return r, bad("the TDS deposit day is 1 to 28 (March's 1 to 30 April)")
	}
	for i, s := range j.StatementDue {
		if !monthDayPattern.MatchString(s) {
			return r, bad("give each statement date as MM-DD")
		}
		var m, d int
		if _, err := fmt.Sscanf(s, "%d-%d", &m, &d); err != nil || d > monthEnd(time.Date(2027, time.Month(m), 1, 0, 0, 0, 0, time.UTC)).Day() {
			return r, bad("give each statement date as a real day")
		}
		r.StatementDates[i] = MonthDay{Month: m, Day: d}
	}
	for state, days := range j.LWFDays {
		if !statePattern.MatchString(state) || days < 0 || days > 60 {
			return r, bad("give each LWF state's code (KA) and 0 to 60 days")
		}
		r.LWFDays[state] = days
	}
	r.PTDays = map[string]int{}
	for code, days := range j.PTDays {
		if !ptCodePattern.MatchString(code) || days < 0 || days > 60 {
			return r, bad("give each professional tax state's code (MH) and 0 to 60 days")
		}
		r.PTDays[code] = days
	}
	return r, nil
}

func (r FilingDueRule) json() filingDueJSON {
	j := filingDueJSON{PFDays: &r.PFDays, ESIDays: &r.ESIDays, TDSDepositDay: &r.TDSDepositDay, TDSMarchDepositDay: &r.TDSMarchDepositDay, LWFDays: r.LWFDays}
	if len(r.PTDays) > 0 {
		j.PTDays = r.PTDays
	}
	for _, md := range r.StatementDates {
		j.StatementDue = append(j.StatementDue, fmt.Sprintf("%02d-%02d", md.Month, md.Day))
	}
	return j
}
