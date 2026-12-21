// Package statutory computes Indian payroll statutory amounts from versioned rule sets.
//
// Every rate, ceiling and threshold is a PROVISIONAL default with its source and a
// confidence tag (owner decision, 2026-12-12; .project/implementation/PAYROLL_STATUTORY_SOURCES.md).
// No compliance is claimed. A rule set is chosen by the date the wages relate to; a change
// is a new version, never an edit of an old one. Money is held in integer paise, and every
// rounding to the rupee is explicit.
package statutory

import (
	"errors"
	"fmt"
	"sort"
	"time"
)

// Paise is an amount of money in paise.
type Paise int64

// Rupees converts whole rupees to paise.
func Rupees(r int64) Paise { return Paise(r * 100) }

// String writes the amount as a decimal string of rupees, "1234.50".
func (p Paise) String() string {
	sign := ""
	if p < 0 {
		sign, p = "-", -p
	}
	return fmt.Sprintf("%s%d.%02d", sign, int64(p)/100, int64(p)%100)
}

// BP is a rate in basis points: 1200 is 12%.
type BP int64

// Tag says how well a value is sourced.
type Tag string

const (
	TagPrimary   Tag = "P" // read in a primary text
	TagSecondary Tag = "S" // secondary sources only
	TagKnown     Tag = "K" // the statute as known, not re-read
	TagConflict  Tag = "C" // sources conflict; Alternative holds the other reading
)

// Source records where a value comes from.
type Source struct {
	Ref         string
	Tag         Tag
	Alternative string
}

// Version is a rule version's effective date and source.
type Version struct {
	EffectiveFrom time.Time
	Source        Source
}

// ErrNoRule means no rule version is in force for the date, state or code asked for.
var ErrNoRule = errors.New("statutory: no rule in force")

type versioned interface{ version() Version }

// pick returns the latest version in force on the date.
func pick[T versioned](list []T, on time.Time) (T, error) {
	var zero T
	sorted := append([]T(nil), list...)
	sort.Slice(sorted, func(i, j int) bool {
		return sorted[i].version().EffectiveFrom.Before(sorted[j].version().EffectiveFrom)
	})
	found := false
	var out T
	for _, v := range sorted {
		if !v.version().EffectiveFrom.After(on) {
			out, found = v, true
		}
	}
	if !found {
		return zero, fmt.Errorf("%w on %s", ErrNoRule, on.Format("2006-01-02"))
	}
	return out, nil
}

// divRound divides with half-up rounding, for non-negative values.
func divRound(n, d int64) int64 { return (n + d/2) / d }

// divCeil divides rounding up, for non-negative values.
func divCeil(n, d int64) int64 { return (n + d - 1) / d }

// pct is base × rate, in paise, rounded half up to the paisa.
func pct(base Paise, r BP) Paise { return Paise(divRound(int64(base)*int64(r), 10000)) }

// pctRupee is base × rate rounded half up to the rupee.
func pctRupee(base Paise, r BP) Paise {
	return Paise(divRound(int64(base)*int64(r), 10000*100) * 100)
}

// pctRupeeUp is base × rate rounded up to the next rupee.
func pctRupeeUp(base Paise, r BP) Paise {
	return Paise(divCeil(int64(base)*int64(r), 10000*100) * 100)
}

// roundRupee rounds paise half up to the rupee.
func roundRupee(p Paise) Paise {
	if p < 0 {
		return -roundRupee(-p)
	}
	return Paise(divRound(int64(p), 100) * 100)
}

// CodeWages applies the Code on Wages "wages" test: when the excluded components exceed
// the given share of all remuneration, the excess counts as wages (PIB factsheet, 21 Nov 2025).
func CodeWages(wages, excluded Paise, maxExcludedShare BP) Paise {
	limit := pct(wages+excluded, maxExcludedShare)
	if excluded > limit {
		return wages + excluded - limit
	}
	return wages
}

// ---- PF ----

// PFRule is one version of the EPF, EPS and EDLI rates and ceiling.
type PFRule struct {
	Version
	Ceiling      Paise
	EmployeeBP   BP // employee's share
	EmployerBP   BP // employer's total share, EPS included
	EPSBP        BP
	EDLIBP       BP
	AdminBP      BP
	AdminMinimum Paise
	// GovtEPSCeiling is the wage limit of the Central Government's 1.16% EPS contribution (EPS para
	// 4(2)): kept for reconciliation only, never charged to the employer or the employee (IMP-187).
	GovtEPSCeiling Paise
	// HigherPensionExtraBP (Z-21c) is the employer's further EPS share on wages above GovtEPSCeiling for an
	// EPS-1995 higher-pension member (EPS 2026 para 4(2), second proviso: 9.49% = 8.33% + 1.16%); nil: none.
	HigherPensionExtraBP BP
	// DeferredPensionAge (Z-21c) is the age to which a member who defers the pension still contributes to
	// EPS (EPS 2026 para 12(9)); 0: deferral not offered.
	DeferredPensionAge int
}

func (r PFRule) version() Version { return r.Version }

// PFCeilingOn is the PF wage ceiling in force on the date (Z-21c).
func (r *Rules) PFCeilingOn(on time.Time) (Paise, error) {
	rule, err := pick(r.PFRules, on)
	if err != nil {
		return 0, err
	}
	return rule.Ceiling, nil
}

// HigherWages is the member's option for EPF on wages above the ceiling (Z-21c).
type HigherWages string

const (
	HigherNone     HigherWages = ""
	HigherEmployee HigherWages = "employee" // EPF Scheme 2026 para 19: the employee alone, admin charges on it
	HigherJoint    HigherWages = "joint"    // para 9(4): employee and employer jointly
)

// PFOption is a member's PF options (Z-21c).
type PFOption struct {
	Higher HigherWages
	// HigherPension: an EPS-1995 higher-pension member (joint only): EPS on the whole wage.
	HigherPension bool
}

// HigherWagesPF takes res, a run's PF on wages up to the ceiling, to the member's option on the full
// wages (Z-21c). prior is the EPF wages the month's other approved runs charged in full, wages this run's
// before the ceiling. Each contribution is the month's on prior + wages less the month's on prior, never
// below nil, as PFAfter charges the headroom. EDLI stays on the ceiling (EDLI 2026 para 5(1)); EPS stays
// on it unless HigherPension. The employer's share above EPS is EPF. Without an option res is returned.
func (r *Rules) HigherWagesPF(res PFResult, prior, wages Paise, on time.Time, opt PFOption, eps bool) (PFResult, error) {
	if opt.Higher == HigherNone {
		return res, nil
	}
	rule, err := pick(r.PFRules, on)
	if err != nil {
		return PFResult{}, err
	}
	prior, wages = max(prior, 0), max(wages, 0)
	delta := func(bp BP) Paise { return max(0, pctRupee(prior+wages, bp)-pctRupee(prior, bp)) }
	employer := res.EPS + res.EmployerEPF
	res.Wages = wages
	res.Employee = delta(rule.EmployeeBP)
	res.Admin = delta(rule.AdminBP)
	if opt.Higher == HigherJoint {
		employer = delta(rule.EmployerBP)
		if opt.HigherPension && eps {
			pension := func(w Paise) Paise {
				return pctRupee(w, rule.EPSBP) + pctRupee(max(0, w-rule.GovtEPSCeiling), rule.HigherPensionExtraBP)
			}
			res.EPS = min(employer, max(0, pension(prior+wages)-pension(prior)))
			res.EPSWages = wages
		}
	}
	res.EmployerEPF = max(0, employer-res.EPS)
	return res, nil
}

// EPSAgeLimitFor is the age from which no EPS is charged (Z-21c): the company's limit, or for a member who
// deferred the pension the rule's deferred pension age when higher.
func (r *Rules) EPSAgeLimitFor(limit int, deferred bool, on time.Time) int {
	if limit < 1 {
		limit = DefaultEPSAgeLimit
	}
	if !deferred {
		return limit
	}
	rule, err := pick(r.PFRules, on)
	if err != nil {
		return limit
	}
	return max(limit, rule.DeferredPensionAge)
}

// PFResult is one month's PF for one employee.
type PFResult struct {
	Wages     Paise // the wages contributions are computed on, after the ceiling
	EPSWages  Paise // the EPS wages: Wages capped at the ceiling, or zero for a member outside EPS (IMP-191)
	EDLIWages Paise // the EDLI wages: Wages capped at the ceiling (IMP-191)
	// EPSGovtWages is the base of the Central Government's 1.16% (IMP-187): the EPS wages up to its own
	// limit (₹15,000), zero outside EPS. For reconciliation only; nothing is charged on it.
	EPSGovtWages Paise
	Employee     Paise
	EmployerEPF  Paise
	EPS          Paise
	EDLI         Paise
	Admin        Paise // employer's admin charge on these wages; the minimum is per establishment
	Version      Version
}

// PFPart is the part of a wage month that one wage ceiling covers (IMP-187): the month's PF wages up to
// the ceiling × the part's calendar days ÷ the month's, rounded to the paisa.
type PFPart struct {
	From, To time.Time
	Ceiling  Paise
	Wages    Paise
}

// PF computes the month's contributions on PF wages, capped at the ceiling in force, for a member
// of the pension scheme (EPS).
func (r *Rules) PF(wages Paise, on time.Time) (PFResult, error) { return r.PFFor(wages, on, true) }

// PFFor computes the month's contributions on PF wages, capped at the ceiling in force on the date for
// the whole month (no split; PFMonth splits a month in which the ceiling changes). A member
// outside EPS (eps false: past the age limit, or not an EPS member; IMP-191, E1) has EPS wages and an
// EPS contribution of nil, and the employer's whole share goes to EPF. EPS and EDLI wages are capped
// at the ceiling explicitly (E3), whatever the PF wages.
func (r *Rules) PFFor(wages Paise, on time.Time, eps bool) (PFResult, error) {
	rule, err := pick(r.PFRules, on)
	if err != nil {
		return PFResult{}, err
	}
	return pfOn(rule, []span{{rule: rule, days: 1}}, 1, wages, eps), nil
}

// span is a run of days of a wage month under one version.
type span struct {
	from, to time.Time
	rule     PFRule
	days     int64
}

// pfOn is the month's PF on raw PF wages over its spans (days of days): each span's wages are the
// wages up to its ceiling × its days ÷ the month's, rounded to the paisa, and the month's PF wages are
// their sum. EPS and EDLI wages are the PF wages (the same ceiling); the contributions are on them at
// rule's rates, each rounded to the rupee, 50 paise up.
func pfOn(rule PFRule, spans []span, days int64, wages Paise, eps bool) PFResult {
	wages = max(wages, 0)
	res := PFResult{Version: rule.Version}
	for _, s := range spans {
		res.Wages += Paise(divRound(int64(min(wages, s.rule.Ceiling))*s.days, days))
		if eps {
			res.EPSGovtWages += Paise(divRound(int64(min(wages, s.rule.Ceiling, s.rule.GovtEPSCeiling))*s.days, days))
		}
	}
	res.EDLIWages = res.Wages
	res.Employee = pctRupee(res.Wages, rule.EmployeeBP)
	res.Admin = pctRupee(res.Wages, rule.AdminBP)
	res.EDLI = pctRupee(res.EDLIWages, rule.EDLIBP)
	if eps {
		res.EPSWages = res.Wages
		res.EPS = pctRupee(res.EPSWages, rule.EPSBP)
	}
	res.EmployerEPF = pctRupee(res.Wages, rule.EmployerBP) - res.EPS
	return res
}

// monthSpans are the days of the wage month of the date by the version in force on them, runs of the
// same ceiling joined (IMP-187), and the month-end version. Days before the first version are the
// first version's (there is no earlier rule, not a change of ceiling).
func (r *Rules) monthSpans(on time.Time) ([]span, PFRule, int64, error) {
	start := time.Date(on.Year(), on.Month(), 1, 0, 0, 0, 0, time.UTC)
	end := start.AddDate(0, 1, -1)
	last, err := pick(r.PFRules, end)
	if err != nil {
		return nil, PFRule{}, 0, err
	}
	first := last // the earliest version in force by the month's end
	for _, v := range r.PFRules {
		if !v.EffectiveFrom.After(end) && v.EffectiveFrom.Before(first.EffectiveFrom) {
			first = v
		}
	}
	days := int64(end.Day())
	var spans []span
	for d := start; !d.After(end); d = d.AddDate(0, 0, 1) {
		rule, err := pick(r.PFRules, d)
		if err != nil {
			rule = first
		}
		if n := len(spans); n > 0 && spans[n-1].rule.Ceiling == rule.Ceiling && spans[n-1].rule.GovtEPSCeiling == rule.GovtEPSCeiling {
			spans[n-1].to, spans[n-1].days = d, spans[n-1].days+1
			continue
		}
		spans = append(spans, span{from: d, to: d, rule: rule, days: 1})
	}
	return spans, last, days, nil
}

// PFMonth computes the PF of the wage month of the date on its PF wages (IMP-187). When a version that
// changes the ceiling starts inside the month, the month is split by calendar days: each part's wages are
// the wages up to its ceiling × its days ÷ the month's (EPFO FAQ Q7: Sep 2026 is 1-16 at ₹15,000 ×16/30
// and 17-30 at ₹25,000 ×14/30), generically for any version date. The month's EPF, EPS and EDLI wages are
// the parts' sum; the contributions are on it at the month-end version's rates. parts is nil when one
// ceiling covers the month, which is then PFFor on the month's last day.
func (r *Rules) PFMonth(wages Paise, on time.Time, eps bool) (PFResult, []PFPart, error) {
	spans, rule, days, err := r.monthSpans(on)
	if err != nil {
		return PFResult{}, nil, err
	}
	res := pfOn(rule, spans, days, wages, eps)
	if len(spans) == 1 {
		return res, nil, nil
	}
	return res, partsOf(spans, days, wages), nil
}

func partsOf(spans []span, days int64, wages Paise) []PFPart {
	out := make([]PFPart, len(spans))
	for i, s := range spans {
		out[i] = PFPart{From: s.from, To: s.to, Ceiling: s.rule.Ceiling,
			Wages: Paise(divRound(int64(min(max(wages, 0), s.rule.Ceiling))*s.days, days))}
	}
	return out
}

// UncappedPFWages is the least PF wages, before the ceiling, that give capped PF wages in the wage month
// of the date (IMP-187): capped itself up to the ceiling in a month of one ceiling; in a split month the
// inverse of the split, and the highest ceiling once capped reaches the month's most. The month's runs
// keep only the capped wages they charged, so the next run works out its headroom from them (IMP-193).
func (r *Rules) UncappedPFWages(capped Paise, on time.Time) (Paise, error) {
	spans, _, days, err := r.monthSpans(on)
	if err != nil {
		return 0, err
	}
	var top Paise
	for _, s := range spans {
		top = max(top, s.rule.Ceiling)
	}
	if capped <= 0 {
		return 0, nil
	}
	if len(spans) == 1 {
		return min(capped, top), nil
	}
	f := func(w Paise) Paise {
		var sum Paise
		for _, s := range spans {
			sum += Paise(divRound(int64(min(w, s.rule.Ceiling))*s.days, days))
		}
		return sum
	}
	if capped >= f(top) {
		return top, nil
	}
	lo, hi := Paise(0), top // f(hi) >= capped; find the least such
	for lo < hi {
		mid := lo + (hi-lo)/2
		if f(mid) >= capped {
			hi = mid
		} else {
			lo = mid + 1
		}
	}
	return lo, nil
}

// PFAfter computes the PF on wages paid in a wage month in which other approved runs already charged PF
// on prior PF wages (IMP-193, M1). The ceiling is per member per wage month, so only the headroom left
// under it is charged: each figure is the month's on prior + wages less the month's on prior, never below
// zero. The month's runs together then charge what one computation on all its wages would (a figure
// clamped at zero by rounding can leave them a rupee apart). The month is split where its ceiling changes
// (PFMonth, IMP-187); prior is the capped PF wages the runs kept, taken back to wages (UncappedPFWages).
// With no prior it is PFMonth.
func (r *Rules) PFAfter(prior, wages Paise, on time.Time, eps bool) (PFResult, error) {
	res, _, err := r.PFAfterParts(prior, wages, on, eps)
	return res, err
}

// PFAfterParts is PFAfter with the parts of a split month that this run charges (nil when one ceiling
// covers the month).
func (r *Rules) PFAfterParts(prior, wages Paise, on time.Time, eps bool) (PFResult, []PFPart, error) {
	if prior <= 0 {
		return r.PFMonth(wages, on, eps)
	}
	base, err := r.UncappedPFWages(prior, on)
	if err != nil {
		return PFResult{}, nil, err
	}
	all, allParts, err := r.PFMonth(base+max(wages, 0), on, eps)
	if err != nil {
		return PFResult{}, nil, err
	}
	before, beforeParts, err := r.PFMonth(base, on, eps)
	if err != nil {
		return PFResult{}, nil, err
	}
	return LessPF(all, before), LessParts(allParts, beforeParts), nil
}

// LessPF is a less b, figure by figure, never below zero, with a's version.
func LessPF(a, b PFResult) PFResult {
	less := func(x, y Paise) Paise { return max(0, x-y) }
	return PFResult{
		Wages: less(a.Wages, b.Wages), EPSWages: less(a.EPSWages, b.EPSWages), EDLIWages: less(a.EDLIWages, b.EDLIWages),
		EPSGovtWages: less(a.EPSGovtWages, b.EPSGovtWages), Employee: less(a.Employee, b.Employee),
		EmployerEPF: less(a.EmployerEPF, b.EmployerEPF), EPS: less(a.EPS, b.EPS), EDLI: less(a.EDLI, b.EDLI),
		Admin: less(a.Admin, b.Admin), Version: a.Version,
	}
}

// LessParts is a's parts less b's, part by part, never below zero; nil when a has none or nothing is left.
func LessParts(a, b []PFPart) []PFPart {
	out := append([]PFPart(nil), a...)
	var left Paise
	for i := range out {
		if i < len(b) {
			out[i].Wages = max(0, out[i].Wages-b[i].Wages)
		}
		left += out[i].Wages
	}
	if left == 0 {
		return nil
	}
	return out
}

// GovtEPSWagesOf is the Central Government's 1.16% base for EPS wages of the wage month of the date, for a
// line that kept none (computed before IMP-187): the EPS wages up to the limit in force at the month's end.
func (r *Rules) GovtEPSWagesOf(epsWages Paise, on time.Time) (Paise, error) {
	start := time.Date(on.Year(), on.Month(), 1, 0, 0, 0, 0, time.UTC)
	rule, err := pick(r.PFRules, start.AddDate(0, 1, -1))
	if err != nil {
		return 0, err
	}
	return max(0, min(epsWages, rule.GovtEPSCeiling)), nil
}

// CeilingRise is the latest version of the wage month of the date that raises the ceiling, with its
// start and ceiling (IMP-187; G.S.R. 847(E): a member outside EPS whose wages on that date are at or below
// the new ceiling joins EPS from it). ok is false when no version starting in the month raises it.
func (r *Rules) CeilingRise(on time.Time) (from time.Time, ceiling Paise, ok bool) {
	start := time.Date(on.Year(), on.Month(), 1, 0, 0, 0, 0, time.UTC)
	end := start.AddDate(0, 1, -1)
	for _, v := range r.PFRules {
		if v.EffectiveFrom.Before(start) || v.EffectiveFrom.After(end) {
			continue
		}
		prev, err := pick(r.PFRules, v.EffectiveFrom.AddDate(0, 0, -1))
		if err != nil || v.Ceiling <= prev.Ceiling || (ok && v.EffectiveFrom.Before(from)) {
			continue
		}
		from, ceiling, ok = v.EffectiveFrom, v.Ceiling, true
	}
	return from, ceiling, ok
}

// WithPFCeiling is a copy of the rules with the company's wage ceiling from a date (IMP-187; the
// statutory output setting, versioned with its source). Versions before the date are kept; from it the
// ceiling is the company's, at the rates of the version in force that day; later versions keep their
// own dates and rates at the company's ceiling. The coded value itself (same date and ceiling) changes
// nothing, so its own source stays. The receiver is not changed.
func (r *Rules) WithPFCeiling(from time.Time, ceiling Paise, src Source) (*Rules, error) {
	if ceiling <= 0 {
		return nil, fmt.Errorf("statutory: a wage ceiling of %s", ceiling)
	}
	// The coded value changes nothing only when no later version has another ceiling.
	same, later := false, false
	for _, v := range r.PFRules {
		same = same || (v.EffectiveFrom.Equal(from) && v.Ceiling == ceiling)
		later = later || (v.EffectiveFrom.After(from) && v.Ceiling != ceiling)
	}
	if same && !later {
		return r, nil
	}
	base, err := pick(r.PFRules, from)
	if err != nil {
		if len(r.PFRules) == 0 {
			return nil, err
		}
		base = r.PFRules[0]
		for _, v := range r.PFRules {
			if v.EffectiveFrom.Before(base.EffectiveFrom) {
				base = v
			}
		}
	}
	out := *r
	out.PFRules = nil
	for _, v := range r.PFRules {
		switch {
		case v.EffectiveFrom.Before(from):
			out.PFRules = append(out.PFRules, v)
		case v.EffectiveFrom.After(from):
			v.Ceiling = ceiling
			out.PFRules = append(out.PFRules, v)
		}
	}
	base.Version = Version{EffectiveFrom: from, Source: src}
	base.Ceiling = ceiling
	out.PFRules = append(out.PFRules, base)
	return &out, nil
}

// SamePFCeilingThrough says whether two sets of rules give every day up to and including a date the same
// wage ceiling (IMP-187): a change of the company's ceiling setting may not reach a closed payroll month.
// The ceiling only changes where a version starts, so the days compared are those starts.
func SamePFCeilingThrough(a, b *Rules, through time.Time) bool {
	for _, list := range [][]PFRule{a.PFRules, b.PFRules} {
		for _, v := range list {
			if v.EffectiveFrom.After(through) {
				continue
			}
			x, errA := pick(a.PFRules, v.EffectiveFrom)
			y, errB := pick(b.PFRules, v.EffectiveFrom)
			if (errA == nil) != (errB == nil) || (errA == nil && x.Ceiling != y.Ceiling) {
				return false
			}
		}
	}
	return true
}

// DefaultEPSAgeLimit is the age at which EPS membership ends (EPS 1995 as known; EPFO circular
// Compliance/ECR Revamp/2025/12997 of 26 Sep 2025, read in search extracts only: secondary). The
// company setting starts with it.
const DefaultEPSAgeLimit = 58

// EPSApplies says whether EPS is charged for the wage month starting on period (IMP-191, E1): not for
// a member HR recorded as outside EPS, and not once the member has reached the age limit on the
// month's first day (a provisional reading: the month in which the age is reached is charged in
// full; CA to confirm). An unknown birth date does not stop EPS. A limit below 1 is the default.
func EPSApplies(born *time.Time, period time.Time, ageLimit int, notMember bool) bool {
	if notMember {
		return false
	}
	if ageLimit < 1 {
		ageLimit = DefaultEPSAgeLimit
	}
	return born == nil || born.IsZero() || AgeOn(*born, period) < ageLimit
}

// ---- ESI ----

// ESIRule is one version of the ESI rates and ceilings.
type ESIRule struct {
	Version
	Ceiling         Paise
	DisabledCeiling Paise
	EmployeeBP      BP
	EmployerBP      BP
	// LowDailyWage (Z-21b): at an average daily wage up to this the employee pays no share and the
	// employer still pays theirs (1950 Rules r.52 as re-notified by S.O. 6338(E)); nil: no exemption.
	LowDailyWage Paise
}

func (r ESIRule) version() Version { return r.Version }

// ESIResult is one month's ESI for one employee.
type ESIResult struct {
	Employee Paise
	Employer Paise
	Version  Version
}

// ESIPeriod is the contribution period the date falls in: April to September, or October to March.
func ESIPeriod(on time.Time) (from, to time.Time) {
	y := on.Year()
	if on.Month() >= time.April && on.Month() <= time.September {
		return time.Date(y, time.April, 1, 0, 0, 0, 0, time.UTC), time.Date(y, time.September, 30, 0, 0, 0, 0, time.UTC)
	}
	if on.Month() < time.April {
		y--
	}
	return time.Date(y, time.October, 1, 0, 0, 0, 0, time.UTC), time.Date(y+1, time.March, 31, 0, 0, 0, 0, time.UTC)
}

// ESICovered says whether gross wages at the start of a contribution period bring the
// employee under ESI for that whole period.
func (r *Rules) ESICovered(gross Paise, disabled bool, periodStart time.Time) (bool, error) {
	rule, err := pick(r.ESIRules, periodStart)
	if err != nil {
		return false, err
	}
	if disabled {
		return gross <= rule.DisabledCeiling, nil
	}
	return gross <= rule.Ceiling, nil
}

// ESIEmployeeExempt says whether the month's average daily wage (gross over the days paid, in tenths)
// is at most the rule's low daily wage, so that the employee pays no share (Z-21b).
func (r *Rules) ESIEmployeeExempt(gross Paise, paidTenths int64, on time.Time) (bool, error) {
	rule, err := pick(r.ESIRules, on)
	if err != nil {
		return false, err
	}
	if rule.LowDailyWage <= 0 || paidTenths <= 0 {
		return false, nil
	}
	// gross / (paidTenths / 10) <= limit, without rounding the average.
	return int64(gross)*10 <= int64(rule.LowDailyWage)*paidTenths, nil
}

// ESI computes the month's contributions; each is rounded up to the next rupee.
func (r *Rules) ESI(gross Paise, covered bool, on time.Time) (ESIResult, error) {
	rule, err := pick(r.ESIRules, on)
	if err != nil {
		return ESIResult{}, err
	}
	if !covered {
		return ESIResult{Version: rule.Version}, nil
	}
	return ESIResult{
		Employee: pctRupeeUp(gross, rule.EmployeeBP),
		Employer: pctRupeeUp(gross, rule.EmployerBP),
		Version:  rule.Version,
	}, nil
}

// ---- Professional tax ----

// PTBand applies when the income is above Above.
type PTBand struct {
	Above    Paise
	Amount   Paise
	February Paise // the February amount, when it differs; zero means Amount
}

// PTClass is a class of person a state's professional-tax law may exempt (IMP-099). Only the
// classes the defaults use are offered; a state exempts a class only when its rule lists it.
type PTClass string

const (
	PTArmedForces        PTClass = "armed_forces"        // members of the armed forces (Maharashtra s.27A)
	PTDisability         PTClass = "disability"          // a benchmark disability, 40% or more (Maharashtra s.27A, Telangana entry 39)
	PTDisabilityGuardian PTClass = "disability_guardian" // parent or guardian of a child with one (Maharashtra s.27A)
)

// ValidPTClass says whether s names a known exemption class.
func ValidPTClass(s string) bool {
	switch PTClass(s) {
	case PTArmedForces, PTDisability, PTDisabilityGuardian:
		return true
	}
	return false
}

// PTPerson is what professional tax reads about the person: whether recorded as female, the
// age on the last day of the period, and the exemption class recorded, if any.
type PTPerson struct {
	Female bool
	Age    int
	Class  PTClass
}

// AgeOn is the age in whole years on the date; zero when the birth date is not known.
func AgeOn(born, on time.Time) int {
	if born.IsZero() {
		return 0
	}
	a := on.Year() - born.Year()
	if on.Month() < born.Month() || (on.Month() == born.Month() && on.Day() < born.Day()) {
		a--
	}
	return a
}

// CompletedService is the whole years and months from one day to another: a month is completed
// when its day of the month is reached, so service from the 31st completes a month on the 1st
// after a shorter month and from 29 February on 1 March in other years (as AgeOn counts years).
// Zero when to is before from.
func CompletedService(from, to time.Time) (years, months int) {
	n := (to.Year()-from.Year())*12 + int(to.Month()) - int(from.Month())
	if to.Day() < from.Day() {
		n--
	}
	if n < 0 {
		return 0, 0
	}
	return n / 12, n % 12
}

// PTRule is one version of a state's or local body's professional tax.
type PTRule struct {
	Version
	Code       string // "MH", "KA", "TS", "TN-CHENNAI", "GJ", "WB"
	HalfYearly bool   // levied on half-yearly income
	Bands      []PTBand
	Women      []PTBand  // when women have their own table
	ExemptAge  int       // persons of this age or over are exempt; zero when the law has no such rule
	Exempt     []PTClass // the classes the law exempts
}

// exempt says whether the person owes nothing under this version.
func (r PTRule) exempt(p PTPerson) bool {
	if r.ExemptAge > 0 && p.Age >= r.ExemptAge {
		return true
	}
	for _, c := range r.Exempt {
		if p.Class != "" && c == p.Class {
			return true
		}
	}
	return false
}

func (r PTRule) version() Version { return r.Version }

func (r *Rules) ptRule(code string, on time.Time) (PTRule, error) {
	var list []PTRule
	for _, p := range r.PTRules {
		if p.Code == code {
			list = append(list, p)
		}
	}
	if len(list) == 0 {
		return PTRule{}, fmt.Errorf("%w: professional tax for %q is not configured", ErrNoRule, code)
	}
	return pick(list, on)
}

// PTIsHalfYearly says whether the scheme in force on the date is levied half-yearly.
func (r *Rules) PTIsHalfYearly(code string, on time.Time) (bool, error) {
	rule, err := r.ptRule(code, on)
	return rule.HalfYearly, err
}

func band(bands []PTBand, income Paise) (PTBand, bool) {
	var hit PTBand
	ok := false
	for _, b := range bands {
		if income > b.Above && (!ok || b.Above >= hit.Above) {
			hit, ok = b, true
		}
	}
	return hit, ok
}

// PTMonthly is a month's professional tax on the month's gross in a monthly scheme.
func (r *Rules) PTMonthly(code string, gross Paise, month time.Month, p PTPerson, on time.Time) (Paise, error) {
	rule, err := r.ptRule(code, on)
	if err != nil {
		return 0, err
	}
	if rule.HalfYearly {
		return 0, fmt.Errorf("statutory: professional tax for %q is half-yearly", code)
	}
	if rule.exempt(p) {
		return 0, nil
	}
	bands := rule.Bands
	if p.Female && rule.Women != nil {
		bands = rule.Women
	}
	b, ok := band(bands, gross)
	if !ok {
		return 0, nil
	}
	if month == time.February && b.February != 0 {
		return b.February, nil
	}
	return b.Amount, nil
}

// PTHalfYearly is the professional tax on a half-year's income in a half-yearly scheme.
func (r *Rules) PTHalfYearly(code string, income Paise, p PTPerson, on time.Time) (Paise, error) {
	rule, err := r.ptRule(code, on)
	if err != nil {
		return 0, err
	}
	if !rule.HalfYearly {
		return 0, fmt.Errorf("statutory: professional tax for %q is monthly", code)
	}
	if rule.exempt(p) {
		return 0, nil
	}
	b, ok := band(rule.Bands, income)
	if !ok {
		return 0, nil
	}
	return b.Amount, nil
}

// ---- Labour Welfare Fund ----

// LWFRule is one version of a state's Labour Welfare Fund contributions.
type LWFRule struct {
	Version
	State    string
	Months   []time.Month // the wage months the contribution is deducted from
	Employee Paise
	Employer Paise
}

func (r LWFRule) version() Version { return r.Version }

// LWFResult is the contribution for a wage month; zero outside the state's months.
type LWFResult struct {
	Employee Paise
	Employer Paise
	Version  Version
}

// LWF is the contribution deducted from the given wage month.
func (r *Rules) LWF(state string, month time.Month, on time.Time) (LWFResult, error) {
	var list []LWFRule
	for _, l := range r.LWFRules {
		if l.State == state {
			list = append(list, l)
		}
	}
	if len(list) == 0 {
		return LWFResult{}, fmt.Errorf("%w: Labour Welfare Fund for %q is not configured", ErrNoRule, state)
	}
	rule, err := pick(list, on)
	if err != nil {
		return LWFResult{}, err
	}
	for _, m := range rule.Months {
		if m == month {
			return LWFResult{Employee: rule.Employee, Employer: rule.Employer, Version: rule.Version}, nil
		}
	}
	return LWFResult{Version: rule.Version}, nil
}

// ---- Gratuity ----

// GratuityRule is one version of the gratuity formula.
type GratuityRule struct {
	Version
	DaysPerYear       int64
	Divisor           int64
	MinYears          int
	FixedTermMinYears int
	Ceiling           Paise // s.53(3): the most payable
	TaxFreeCap        Paise
}

func (r GratuityRule) version() Version { return r.Version }

// GratuityResult is a gratuity estimate.
type GratuityResult struct {
	Eligible bool
	Years    int   // completed years, with a part above six months counted as a year
	Formula  Paise // the formula on Years, before the ceiling and the minimum service
	Accrued  Paise // Formula capped at the ceiling, as if paid pro rata whatever the service
	Amount   Paise // payable on resignation or retirement: Accrued once the minimum service is met
	TaxFree  Paise
	Version  Version
}

// BonusRuleOn is the bonus rule in force on a day (Z-27c).
func (r *Rules) BonusRuleOn(on time.Time) (BonusRule, error) { return pick(r.BonusRules, on) }

// GratuityRuleOn is the gratuity rule in force on a day.
func (r *Rules) GratuityRuleOn(on time.Time) (GratuityRule, error) { return pick(r.GratuityRules, on) }

// Gratuity estimates gratuity on the last monthly wages for the service given.
// Death and disablement, which waive the minimum service, are decided by the caller.
func (r *Rules) Gratuity(monthlyWages Paise, years, months int, fixedTerm bool, on time.Time) (GratuityResult, error) {
	rule, err := pick(r.GratuityRules, on)
	if err != nil {
		return GratuityResult{}, err
	}
	need := rule.MinYears
	if fixedTerm {
		need = rule.FixedTermMinYears
	}
	res := GratuityResult{Version: rule.Version, Years: years}
	if months > 6 {
		res.Years++
	}
	res.Formula = roundRupee(Paise(divRound(int64(monthlyWages)*rule.DaysPerYear*int64(res.Years), rule.Divisor)))
	res.Accrued = min(res.Formula, rule.Ceiling)
	if years < need {
		return res, nil
	}
	res.Eligible = true
	res.Amount = res.Accrued
	res.TaxFree = min(res.Amount, rule.TaxFreeCap)
	return res, nil
}

// ---- Bonus ----

// BonusRule is one version of the statutory bonus limits.
type BonusRule struct {
	Version
	EligibleWageLimit Paise
	CalculationFloor  Paise
	MinBP             BP
	MaxBP             BP
}

func (r BonusRule) version() Version { return r.Version }

// BonusResult is a statutory bonus for the months worked.
type BonusResult struct {
	Eligible bool
	Amount   Paise
	Version  Version
}

// Bonus computes the bonus on the higher of the calculation floor and the minimum wage.
func (r *Rules) Bonus(monthlyWages, minimumWage Paise, rate BP, months int64, on time.Time) (BonusResult, error) {
	rule, err := pick(r.BonusRules, on)
	if err != nil {
		return BonusResult{}, err
	}
	if rate < rule.MinBP || rate > rule.MaxBP {
		return BonusResult{}, fmt.Errorf("statutory: bonus rate %d bp is outside %d–%d bp", rate, rule.MinBP, rule.MaxBP)
	}
	if monthlyWages > rule.EligibleWageLimit {
		return BonusResult{Version: rule.Version}, nil
	}
	base := max(rule.CalculationFloor, minimumWage)
	return BonusResult{Eligible: true, Amount: pctRupee(base*Paise(months), rate), Version: rule.Version}, nil
}

// LoanPerquisiteRule values the perquisite of an interest-free or concessional loan from the employer
// (Z-25c; owner decisions D-17 (7) and D-10): nothing while the loans in all are at most Threshold;
// above it, the interest at the Benchmark rate on the maximum outstanding monthly balance, less the
// interest charged. Benchmark is SBI's rate for the loan's kind on 1 April of the tax year; nil until
// payroll or the adviser enters it, and then no perquisite is valued.
//
// MedicalExempt (Z-25d): a loan for the medical treatment of a specified disease has no perquisite
// but for the part reimbursed under medical insurance.
type LoanPerquisiteRule struct {
	Version
	Threshold     Paise
	Benchmark     *BP
	MedicalExempt bool
}

func (r LoanPerquisiteRule) version() Version { return r.Version }

// LoanPerquisite is the rule in force on a day.
func (r *Rules) LoanPerquisite(on time.Time) (LoanPerquisiteRule, error) {
	return pick(r.LoanPerquisiteRules, on)
}

// Settlement due dates (Z-27a; owner decisions D-14 (2) and D-10). The settlement's wages are due
// WageDueWorkingDays working days after the trigger (the last working day, or the resignation's
// acceptance on the literal reading of Code on Wages s.17(2)); gratuity GratuityDueDays calendar days
// after the last working day (SS Code s.56(3)); the service certificate and relieving letter
// LettersDueDays calendar days after it.
const (
	DueFromLWD        = "lwd"
	DueFromAcceptance = "acceptance"
)

type SettlementRule struct {
	Version
	WageDueWorkingDays int
	DueFrom            string
	GratuityDueDays    int
	LettersDueDays     int
}

func (r SettlementRule) version() Version { return r.Version }

// IDFormatRule is the formats of the company's registration numbers in force (Z-28a2; owner decision
// D-28 (3)): whole-value patterns for the EPF establishment code, the ESI employer code and the
// professional tax, labour welfare fund and shops and establishments registrations, checked by the
// legal details after normalising. Provisional shapes from public examples until the adviser confirms.
type IDFormatRule struct {
	Version
	EPF, ESI, PT, LWF, Shops string
}

func (r IDFormatRule) version() Version { return r.Version }

// IDFormats is the rule in force on a day.
func (r *Rules) IDFormats(on time.Time) (IDFormatRule, error) {
	return pick(r.IDFormatRules, on)
}

// Settlement is the rule in force on a day.
func (r *Rules) Settlement(on time.Time) (SettlementRule, error) {
	return pick(r.SettlementRules, on)
}

// ExitCompensationRule is the settlement's statutory heads (Z-27c; owner decisions D-14 and D-10):
//   - retrenchment compensation (Industrial Relations Code 2020 s.70(b)): RetrenchmentDaysPerYear
//     days' average pay for every completed year of continuous service, or part of one above
//     PartYearMonths months, after RetrenchmentMinYears years; a day's pay is the average monthly pay ÷
//     RetrenchmentDivisor. The employer also pays ReskillingDays days' last drawn wages into the
//     Worker Re-skilling Fund (s.83). RetrenchmentTaxFree is the compensation's exemption for TDS;
//   - Telangana's service compensation (Telangana Shops and Establishments Act 1988 s.47):
//     TelanganaDaysPerYear days' average wages a year after TelanganaMinYears years (none on death),
//     a half year or more counting as a year; not paid where gratuity is, unless TelanganaWithGratuity;
//   - the statutory bonus at exit (Code on Wages ss.26, 27): where BonusMinEmployees or more persons
//     are employed (s.41(2)), to a leaver who worked BonusMinDays days of the accounting year.
type ExitCompensationRule struct {
	Version
	RetrenchmentDaysPerYear int
	RetrenchmentDivisor     int
	RetrenchmentMinYears    int
	PartYearMonths          int
	ReskillingDays          int
	RetrenchmentTaxFree     Paise
	TelanganaDaysPerYear    int
	TelanganaMinYears       int
	TelanganaWithGratuity   bool
	BonusMinEmployees       int
	BonusMinDays            int
}

func (r ExitCompensationRule) version() Version { return r.Version }

// ExitCompensation is the rule in force on a day.
func (r *Rules) ExitCompensation(on time.Time) (ExitCompensationRule, error) {
	return pick(r.ExitCompensationRules, on)
}
