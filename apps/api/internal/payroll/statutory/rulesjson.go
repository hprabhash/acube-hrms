package statutory

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"slices"
	"sort"
	"strconv"
	"strings"
	"time"
)

// Z-20 (owner decision D-10): every statutory rule is stored per company as a versioned "family":
// pf, esi, pt:<code>, lwf:<state>, gratuity, bonus, tax and no_pan, each a list of dated versions with
// a source and a reliability tag, as Rules holds them. This file turns Rules into those stored
// versions and back. Amounts are rupees as decimal strings ("21000.00") and rates are percentages
// as decimal strings ("0.75"), as the API writes them; a version's JSON is canonical, so the same
// rule always gives the same text and fingerprint.

// FamilyVersion is one stored version of a rule family.
type FamilyVersion struct {
	Family        string
	EffectiveFrom time.Time
	Rule          json.RawMessage
	Source        Source
}

// ErrBadRule means a stored or proposed rule is not valid for its family.
var ErrBadRule = errors.New("statutory: invalid rule")

func bad(format string, a ...any) error {
	return fmt.Errorf("%w: %s", ErrBadRule, fmt.Sprintf(format, a...))
}

// Money and rates in their JSON form.

func rupeesText(p Paise) string {
	sign := ""
	if p < 0 {
		sign, p = "-", -p
	}
	return fmt.Sprintf("%s%d.%02d", sign, int64(p)/100, int64(p)%100)
}

var rupeesPattern = regexp.MustCompile(`^\d{1,10}(\.\d{1,2})?$`)

func parseRupees(s string) (Paise, error) {
	if !rupeesPattern.MatchString(s) {
		return 0, bad("amount %q is not rupees like 21000.00", s)
	}
	whole, frac, _ := strings.Cut(s, ".")
	for len(frac) < 2 {
		frac += "0"
	}
	w, _ := strconv.ParseInt(whole, 10, 64)
	f, _ := strconv.ParseInt(frac, 10, 64)
	return Paise(w*100 + f), nil
}

func percentText(b BP) string { return fmt.Sprintf("%d.%02d", int64(b)/100, int64(b)%100) }

var percentPattern = regexp.MustCompile(`^\d{1,3}(\.\d{1,2})?$`)

func parsePercent(s string) (BP, error) {
	if !percentPattern.MatchString(s) {
		return 0, bad("rate %q is not a percentage like 0.75", s)
	}
	whole, frac, _ := strings.Cut(s, ".")
	for len(frac) < 2 {
		frac += "0"
	}
	w, _ := strconv.ParseInt(whole, 10, 64)
	f, _ := strconv.ParseInt(frac, 10, 64)
	b := BP(w*100 + f)
	if b > 10000 {
		return 0, bad("rate %q is over 100%%", s)
	}
	return b, nil
}

// The JSON shapes, one per family.

type pfJSON struct {
	Ceiling         string `json:"ceiling"`
	EmployeePercent string `json:"employeePercent"`
	EmployerPercent string `json:"employerPercent"`
	EPSPercent      string `json:"epsPercent"`
	EDLIPercent     string `json:"edliPercent"`
	AdminPercent    string `json:"adminPercent"`
	AdminMinimum    string `json:"adminMinimum"`
	GovtEPSCeiling  string `json:"govtEpsCeiling"`
	// Z-21c, optional: absent means none.
	HigherPensionExtraPercent string `json:"higherPensionExtraPercent,omitempty"`
	DeferredPensionAge        int    `json:"deferredPensionAge,omitempty"`
}

type esiJSON struct {
	Ceiling         string `json:"ceiling"`
	DisabledCeiling string `json:"disabledCeiling"`
	EmployeePercent string `json:"employeePercent"`
	EmployerPercent string `json:"employerPercent"`
	LowDailyWage    string `json:"lowDailyWage,omitempty"` // Z-21b; absent: no exemption
}

type ptBandJSON struct {
	Above    string  `json:"above"`
	Tax      string  `json:"tax"`
	February *string `json:"february,omitempty"`
}

type ptJSON struct {
	HalfYearly bool         `json:"halfYearly"`
	Bands      []ptBandJSON `json:"bands"`
	Women      []ptBandJSON `json:"women,omitempty"`
	ExemptAge  int          `json:"exemptAge"`
	Exempt     []string     `json:"exempt"`
}

type lwfJSON struct {
	Months   []int  `json:"months"`
	Employee string `json:"employee"`
	Employer string `json:"employer"`
}

type gratuityJSON struct {
	DaysPerYear       int64  `json:"daysPerYear"`
	Divisor           int64  `json:"divisor"`
	MinYears          int    `json:"minYears"`
	FixedTermMinYears int    `json:"fixedTermMinYears"`
	Ceiling           string `json:"ceiling"`
	TaxFreeCap        string `json:"taxFreeCap"`
}

type loanPerquisiteJSON struct {
	Threshold        string  `json:"threshold"`
	BenchmarkPercent *string `json:"benchmarkPercent,omitempty"`
	MedicalExempt    *bool   `json:"medicalExempt"` // required (Z-25d); a pointer so a missing one is refused
}

type exitCompensationJSON struct {
	RetrenchmentDaysPerYear *int   `json:"retrenchmentDaysPerYear"`
	RetrenchmentDivisor     *int   `json:"retrenchmentDivisor"`
	RetrenchmentMinYears    *int   `json:"retrenchmentMinYears"`
	PartYearMonths          *int   `json:"partYearMonths"`
	ReskillingDays          *int   `json:"reskillingDays"`
	RetrenchmentTaxFree     string `json:"retrenchmentTaxFree"`
	TelanganaDaysPerYear    *int   `json:"telanganaDaysPerYear"`
	TelanganaMinYears       *int   `json:"telanganaMinYears"`
	TelanganaWithGratuity   *bool  `json:"telanganaWithGratuity"`
	BonusMinEmployees       *int   `json:"bonusMinEmployees"`
	BonusMinDays            *int   `json:"bonusMinDays"`
}

type idFormatsJSON struct {
	EPF   *string `json:"epf"`
	ESI   *string `json:"esi"`
	PT    *string `json:"pt"`
	LWF   *string `json:"lwf"`
	Shops *string `json:"shops"`
}

// WholePattern reports whether a registration format is a whole-value pattern of 3 to 200
// characters, from ^ to $, that compiles (Z-28a2).
func WholePattern(p string) bool {
	if len(p) < 3 || len(p) > 200 || !strings.HasPrefix(p, "^") || !strings.HasSuffix(p, "$") {
		return false
	}
	_, err := regexp.Compile(p)
	return err == nil
}

type settlementJSON struct {
	WageDueWorkingDays *int   `json:"wageDueWorkingDays"`
	DueFrom            string `json:"dueFrom"`
	GratuityDueDays    *int   `json:"gratuityDueDays"`
	LettersDueDays     *int   `json:"lettersDueDays"`
}

type bonusJSON struct {
	EligibleWageLimit string `json:"eligibleWageLimit"`
	CalculationFloor  string `json:"calculationFloor"`
	MinPercent        string `json:"minPercent"`
	MaxPercent        string `json:"maxPercent"`
}

type slabJSON struct {
	Above   string `json:"above"`
	Percent string `json:"percent"`
}

type regimeJSON struct {
	StandardDeduction     string     `json:"standardDeduction"`
	Slabs                 []slabJSON `json:"slabs"`
	SeniorSlabs           []slabJSON `json:"seniorSlabs,omitempty"`
	SuperSeniorSlabs      []slabJSON `json:"superSeniorSlabs,omitempty"`
	RebateLimit           string     `json:"rebateLimit"`
	RebateMax             string     `json:"rebateMax"`
	RebateMarginal        bool       `json:"rebateMarginal"`
	SurchargeCapPercent   string     `json:"surchargeCapPercent"`
	AllowsDeductions      bool       `json:"allowsDeductions"`
	AllowsProfessionalTax bool       `json:"allowsProfessionalTax"`
}

type taxJSON struct {
	New          regimeJSON `json:"new"`
	Old          regimeJSON `json:"old"`
	Surcharge    []slabJSON `json:"surcharge"`
	CessPercent  string     `json:"cessPercent"`
	Cap80C       string     `json:"cap80c"`
	CapHomeLoan  string     `json:"capHomeLoan"`
	Cap80DSelf   string     `json:"cap80dSelf"`
	Cap80DSenior string     `json:"cap80dSenior"`
	// Z-21 (KL-104): optional, so a version stored before them reads as nil limits.
	Cap80DD            string `json:"cap80dd,omitempty"`
	Cap80DDSevere      string `json:"cap80ddSevere,omitempty"`
	Cap80DDB           string `json:"cap80ddb,omitempty"`
	Cap80DDBSenior     string `json:"cap80ddbSenior,omitempty"`
	Cap80GPercent      string `json:"cap80gPercent,omitempty"`
	CapNPS             string `json:"capNps,omitempty"`
	CapSavingsInterest string `json:"capSavingsInterest,omitempty"`
	CapSeniorInterest  string `json:"capSeniorInterest,omitempty"`
	// Z-21e: optional, so a version stored before it reads as nil (the PAN asked at any rent).
	LandlordPANAbove string `json:"landlordPanAbove,omitempty"`
}

type noPANJSON struct {
	Percent string `json:"percent"`
}

func ptBandsJSON(bands []PTBand) []ptBandJSON {
	if bands == nil {
		return nil
	}
	out := make([]ptBandJSON, 0, len(bands))
	for _, b := range bands {
		j := ptBandJSON{Above: rupeesText(b.Above), Tax: rupeesText(b.Amount)}
		if b.February != 0 {
			f := rupeesText(b.February)
			j.February = &f
		}
		out = append(out, j)
	}
	return out
}

func slabsJSON(slabs []Slab) []slabJSON {
	if slabs == nil {
		return nil
	}
	out := make([]slabJSON, 0, len(slabs))
	for _, s := range slabs {
		out = append(out, slabJSON{Above: rupeesText(s.Above), Percent: percentText(s.Rate)})
	}
	return out
}

func surchargeJSON(bands []SurchargeBand) []slabJSON {
	slabs := make([]Slab, 0, len(bands))
	for _, b := range bands {
		slabs = append(slabs, Slab(b))
	}
	return slabsJSON(slabs)
}

func regimeToJSON(r RegimeRule) regimeJSON {
	return regimeJSON{
		StandardDeduction: rupeesText(r.StandardDeduction), Slabs: slabsJSON(r.Slabs),
		SeniorSlabs: slabsJSON(r.SeniorSlabs), SuperSeniorSlabs: slabsJSON(r.SuperSeniorSlabs),
		RebateLimit: rupeesText(r.RebateLimit), RebateMax: rupeesText(r.RebateMax), RebateMarginal: r.RebateMarginal,
		SurchargeCapPercent: percentText(r.SurchargeCap), AllowsDeductions: r.AllowsDeductions,
		AllowsProfessionalTax: r.AllowsProfessionalTax,
	}
}

// canonical marshals a value and re-encodes it with sorted keys, as PostgreSQL's jsonb prints it
// ("key": value, keys by length then bytes), so the API and the database fingerprint the same text.
func canonical(v any) (json.RawMessage, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return nil, err
	}
	return CanonicalJSON(raw)
}

// CanonicalJSON re-encodes JSON the way PostgreSQL's jsonb text output does: object keys ordered by
// length and then bytewise, ", " between items and ": " after keys.
func CanonicalJSON(raw []byte) (json.RawMessage, error) {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.UseNumber()
	var v any
	if err := dec.Decode(&v); err != nil {
		return nil, bad("not JSON: %v", err)
	}
	var b bytes.Buffer
	if err := writeCanonical(&b, v); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

func writeCanonical(b *bytes.Buffer, v any) error {
	switch t := v.(type) {
	case map[string]any:
		keys := make([]string, 0, len(t))
		for k := range t {
			keys = append(keys, k)
		}
		sort.Slice(keys, func(i, j int) bool {
			if len(keys[i]) != len(keys[j]) {
				return len(keys[i]) < len(keys[j])
			}
			return keys[i] < keys[j]
		})
		b.WriteByte('{')
		for i, k := range keys {
			if i > 0 {
				b.WriteString(", ")
			}
			kb, _ := json.Marshal(k)
			b.Write(kb)
			b.WriteString(": ")
			if err := writeCanonical(b, t[k]); err != nil {
				return err
			}
		}
		b.WriteByte('}')
	case []any:
		b.WriteByte('[')
		for i, e := range t {
			if i > 0 {
				b.WriteString(", ")
			}
			if err := writeCanonical(b, e); err != nil {
				return err
			}
		}
		b.WriteByte(']')
	default:
		enc := json.NewEncoder(b)
		enc.SetEscapeHTML(false)
		if err := enc.Encode(t); err != nil {
			return err
		}
		b.Truncate(b.Len() - 1) // the encoder's newline
	}
	return nil
}

func addVersion(out *[]FamilyVersion, family string, v Version, rule any) error {
	raw, err := canonical(rule)
	if err != nil {
		return err
	}
	*out = append(*out, FamilyVersion{Family: family, EffectiveFrom: v.EffectiveFrom, Rule: raw, Source: v.Source})
	return nil
}

// Versions lists every rule version as stored family versions, by family and date.
func (r *Rules) Versions() ([]FamilyVersion, error) {
	var out []FamilyVersion
	for _, p := range r.PFRules {
		if err := addVersion(&out, "pf", p.Version, pfJSON{
			Ceiling: rupeesText(p.Ceiling), EmployeePercent: percentText(p.EmployeeBP), EmployerPercent: percentText(p.EmployerBP),
			EPSPercent: percentText(p.EPSBP), EDLIPercent: percentText(p.EDLIBP), AdminPercent: percentText(p.AdminBP),
			AdminMinimum: rupeesText(p.AdminMinimum), GovtEPSCeiling: rupeesText(p.GovtEPSCeiling),
			HigherPensionExtraPercent: optionalPercentText(p.HigherPensionExtraBP), DeferredPensionAge: p.DeferredPensionAge,
		}); err != nil {
			return nil, err
		}
	}
	for _, e := range r.ESIRules {
		if err := addVersion(&out, "esi", e.Version, esiJSON{
			Ceiling: rupeesText(e.Ceiling), DisabledCeiling: rupeesText(e.DisabledCeiling),
			EmployeePercent: percentText(e.EmployeeBP), EmployerPercent: percentText(e.EmployerBP),
			LowDailyWage: optionalRupeesText(e.LowDailyWage),
		}); err != nil {
			return nil, err
		}
	}
	for _, p := range r.PTRules {
		exempt := make([]string, 0, len(p.Exempt))
		for _, c := range p.Exempt {
			exempt = append(exempt, string(c))
		}
		if err := addVersion(&out, "pt:"+p.Code, p.Version, ptJSON{
			HalfYearly: p.HalfYearly, Bands: ptBandsJSON(p.Bands), Women: ptBandsJSON(p.Women), ExemptAge: p.ExemptAge, Exempt: exempt,
		}); err != nil {
			return nil, err
		}
	}
	for _, l := range r.LWFRules {
		months := make([]int, 0, len(l.Months))
		for _, m := range l.Months {
			months = append(months, int(m))
		}
		if err := addVersion(&out, "lwf:"+l.State, l.Version, lwfJSON{
			Months: months, Employee: rupeesText(l.Employee), Employer: rupeesText(l.Employer),
		}); err != nil {
			return nil, err
		}
	}
	for _, g := range r.GratuityRules {
		if err := addVersion(&out, "gratuity", g.Version, gratuityJSON{
			DaysPerYear: g.DaysPerYear, Divisor: g.Divisor, MinYears: g.MinYears, FixedTermMinYears: g.FixedTermMinYears,
			Ceiling: rupeesText(g.Ceiling), TaxFreeCap: rupeesText(g.TaxFreeCap),
		}); err != nil {
			return nil, err
		}
	}
	for _, b := range r.BonusRules {
		if err := addVersion(&out, "bonus", b.Version, bonusJSON{
			EligibleWageLimit: rupeesText(b.EligibleWageLimit), CalculationFloor: rupeesText(b.CalculationFloor),
			MinPercent: percentText(b.MinBP), MaxPercent: percentText(b.MaxBP),
		}); err != nil {
			return nil, err
		}
	}
	for _, t := range r.TaxRules {
		if err := addVersion(&out, "tax", t.Version, taxJSON{
			New: regimeToJSON(t.New), Old: regimeToJSON(t.Old), Surcharge: surchargeJSON(t.Surcharge),
			CessPercent: percentText(t.CessBP), Cap80C: rupeesText(t.Cap80C), CapHomeLoan: rupeesText(t.CapHomeLoan),
			Cap80DSelf: rupeesText(t.Cap80DSelf), Cap80DSenior: rupeesText(t.Cap80DSenior),
			Cap80DD: rupeesText(t.Cap80DD), Cap80DDSevere: rupeesText(t.Cap80DDSevere), Cap80DDB: rupeesText(t.Cap80DDB),
			Cap80DDBSenior: rupeesText(t.Cap80DDBSenior), Cap80GPercent: percentText(t.Cap80GPercent), CapNPS: rupeesText(t.CapNPS),
			CapSavingsInterest: rupeesText(t.CapSavingsInterest), CapSeniorInterest: rupeesText(t.CapSeniorInterest),
			LandlordPANAbove: optionalRupeesText(t.LandlordPANAbove),
		}); err != nil {
			return nil, err
		}
	}
	for _, n := range r.NoPANRules {
		if err := addVersion(&out, "no_pan", n.Version, noPANJSON{Percent: percentText(n.Rate)}); err != nil {
			return nil, err
		}
	}
	for _, l := range r.LoanPerquisiteRules {
		medical := l.MedicalExempt
		j := loanPerquisiteJSON{Threshold: rupeesText(l.Threshold), MedicalExempt: &medical}
		if l.Benchmark != nil {
			b := percentText(*l.Benchmark)
			j.BenchmarkPercent = &b
		}
		if err := addVersion(&out, "loan_perquisite", l.Version, j); err != nil {
			return nil, err
		}
	}
	for _, x := range r.IDFormatRules {
		x := x
		if err := addVersion(&out, "id_formats", x.Version, idFormatsJSON{EPF: &x.EPF, ESI: &x.ESI, PT: &x.PT, LWF: &x.LWF, Shops: &x.Shops}); err != nil {
			return nil, err
		}
	}
	for _, f := range r.FilingDueRules {
		if err := addVersion(&out, "filing_due", f.Version, f.json()); err != nil {
			return nil, err
		}
	}
	for _, st := range r.SettlementRules {
		w, g, l := st.WageDueWorkingDays, st.GratuityDueDays, st.LettersDueDays
		if err := addVersion(&out, "settlement", st.Version, settlementJSON{WageDueWorkingDays: &w, DueFrom: st.DueFrom, GratuityDueDays: &g, LettersDueDays: &l}); err != nil {
			return nil, err
		}
	}
	for _, x := range r.ExitCompensationRules {
		x := x
		j := exitCompensationJSON{RetrenchmentDaysPerYear: &x.RetrenchmentDaysPerYear, RetrenchmentDivisor: &x.RetrenchmentDivisor,
			RetrenchmentMinYears: &x.RetrenchmentMinYears, PartYearMonths: &x.PartYearMonths, ReskillingDays: &x.ReskillingDays,
			RetrenchmentTaxFree: rupeesText(x.RetrenchmentTaxFree), TelanganaDaysPerYear: &x.TelanganaDaysPerYear,
			TelanganaMinYears: &x.TelanganaMinYears, TelanganaWithGratuity: &x.TelanganaWithGratuity,
			BonusMinEmployees: &x.BonusMinEmployees, BonusMinDays: &x.BonusMinDays}
		if err := addVersion(&out, "exit_compensation", x.Version, j); err != nil {
			return nil, err
		}
	}
	sort.SliceStable(out, func(i, j int) bool {
		if out[i].Family != out[j].Family {
			return out[i].Family < out[j].Family
		}
		return out[i].EffectiveFrom.Before(out[j].EffectiveFrom)
	})
	return out, nil
}

// strict decodes a rule's JSON, refusing unknown and missing fields.
func strict(raw []byte, v any) error {
	dec := json.NewDecoder(bytes.NewReader(raw))
	dec.DisallowUnknownFields()
	if err := dec.Decode(v); err != nil {
		return bad("%v", err)
	}
	if dec.More() {
		return bad("more than one value")
	}
	// Re-encoding must give back every field: a missing one would decode as empty.
	want, err := CanonicalJSON(raw)
	if err != nil {
		return err
	}
	got, err := canonical(v)
	if err != nil {
		return err
	}
	if !bytes.Equal(want, got) {
		return bad("a field is missing or not in its usual form")
	}
	return nil
}

type rupeeList []string

func rupeesAll(dst []*Paise, src rupeeList) error {
	for i, s := range src {
		p, err := parseRupees(s)
		if err != nil {
			return err
		}
		*dst[i] = p
	}
	return nil
}

func percentsAll(dst []*BP, src []string) error {
	for i, s := range src {
		b, err := parsePercent(s)
		if err != nil {
			return err
		}
		*dst[i] = b
	}
	return nil
}

func ptBandsOf(in []ptBandJSON, what string) ([]PTBand, error) {
	if in == nil {
		return nil, nil
	}
	out := make([]PTBand, 0, len(in))
	for i, j := range in {
		var b PTBand
		if err := rupeesAll([]*Paise{&b.Above, &b.Amount}, rupeeList{j.Above, j.Tax}); err != nil {
			return nil, err
		}
		if j.February != nil {
			f, err := parseRupees(*j.February)
			if err != nil {
				return nil, err
			}
			if f == 0 {
				return nil, bad("%s band %d: a February amount of nil is given as no February amount", what, i+1)
			}
			b.February = f
		}
		if i > 0 && b.Above <= out[i-1].Above {
			return nil, bad("%s: each band starts above the one before", what)
		}
		out = append(out, b)
	}
	return out, nil
}

func slabsOf(in []slabJSON, what string, mustStartAtZero bool) ([]Slab, error) {
	if in == nil {
		return nil, nil
	}
	out := make([]Slab, 0, len(in))
	for i, j := range in {
		var s Slab
		var err error
		if s.Above, err = parseRupees(j.Above); err != nil {
			return nil, err
		}
		if s.Rate, err = parsePercent(j.Percent); err != nil {
			return nil, err
		}
		if i == 0 && mustStartAtZero && s.Above != 0 {
			return nil, bad("%s: the first slab starts at 0", what)
		}
		if i > 0 && s.Above <= out[i-1].Above {
			return nil, bad("%s: each slab starts above the one before", what)
		}
		out = append(out, s)
	}
	return out, nil
}

func regimeOf(j regimeJSON, what string) (RegimeRule, error) {
	r := RegimeRule{RebateMarginal: j.RebateMarginal, AllowsDeductions: j.AllowsDeductions, AllowsProfessionalTax: j.AllowsProfessionalTax}
	if err := rupeesAll([]*Paise{&r.StandardDeduction, &r.RebateLimit, &r.RebateMax}, rupeeList{j.StandardDeduction, j.RebateLimit, j.RebateMax}); err != nil {
		return r, err
	}
	var err error
	if r.SurchargeCap, err = parsePercent(j.SurchargeCapPercent); err != nil {
		return r, err
	}
	if len(j.Slabs) == 0 {
		return r, bad("%s: slabs are required", what)
	}
	if r.Slabs, err = slabsOf(j.Slabs, what+" slabs", true); err != nil {
		return r, err
	}
	if r.SeniorSlabs, err = slabsOf(j.SeniorSlabs, what+" senior slabs", true); err != nil {
		return r, err
	}
	if r.SuperSeniorSlabs, err = slabsOf(j.SuperSeniorSlabs, what+" super senior slabs", true); err != nil {
		return r, err
	}
	return r, nil
}

var familyPattern = regexp.MustCompile(`^(pf|esi|gratuity|bonus|tax|no_pan|loan_perquisite|settlement|exit_compensation|id_formats|filing_due|pt:[A-Z][A-Z-]*|lwf:[A-Z]+)$`)

// ValidFamily says whether a family name is one this API knows.
func ValidFamily(family string) bool { return familyPattern.MatchString(family) }

// ValidTag says whether a reliability tag is one of P, S, K and C.
func ValidTag(t Tag) bool {
	return t == TagPrimary || t == TagSecondary || t == TagKnown || t == TagConflict
}

// FromVersions builds the rules from stored family versions: a company's complete list, defaults
// included. A family with no version has no rule, as the coded defaults have none.
func FromVersions(list []FamilyVersion) (*Rules, error) {
	out := &Rules{}
	for _, fv := range list {
		if err := out.add(fv); err != nil {
			return nil, fmt.Errorf("%s from %s: %w", fv.Family, fv.EffectiveFrom.Format("2006-01-02"), err)
		}
	}
	return out, nil
}

// CheckVersion validates a proposed version's rule for its family, and returns its canonical JSON.
func CheckVersion(fv FamilyVersion) (json.RawMessage, error) {
	if !ValidFamily(fv.Family) {
		return nil, bad("no family %q", fv.Family)
	}
	if !ValidTag(fv.Source.Tag) {
		return nil, bad("no reliability tag %q", fv.Source.Tag)
	}
	var r Rules
	if err := r.add(fv); err != nil {
		return nil, err
	}
	return CanonicalJSON(fv.Rule)
}

func (r *Rules) add(fv FamilyVersion) error {
	v := Version{EffectiveFrom: fv.EffectiveFrom, Source: fv.Source}
	family, code, _ := strings.Cut(fv.Family, ":")
	switch family {
	case "pf":
		var j pfJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		p := PFRule{Version: v}
		if err := rupeesAll([]*Paise{&p.Ceiling, &p.AdminMinimum, &p.GovtEPSCeiling}, rupeeList{j.Ceiling, j.AdminMinimum, j.GovtEPSCeiling}); err != nil {
			return err
		}
		if err := percentsAll([]*BP{&p.EmployeeBP, &p.EmployerBP, &p.EPSBP, &p.EDLIBP, &p.AdminBP},
			[]string{j.EmployeePercent, j.EmployerPercent, j.EPSPercent, j.EDLIPercent, j.AdminPercent}); err != nil {
			return err
		}
		if p.Ceiling <= 0 {
			return bad("the wage ceiling is above nil")
		}
		if p.EPSBP > p.EmployerBP {
			return bad("the EPS share is part of the employer's share")
		}
		if j.HigherPensionExtraPercent != "" {
			var err error
			if p.HigherPensionExtraBP, err = parsePercent(j.HigherPensionExtraPercent); err != nil {
				return err
			}
			if p.EPSBP+p.HigherPensionExtraBP > p.EmployerBP {
				return bad("the higher pension's EPS is part of the employer's share")
			}
		}
		if j.DeferredPensionAge != 0 && (j.DeferredPensionAge < 50 || j.DeferredPensionAge > 70) {
			return bad("the deferred pension age is between 50 and 70")
		}
		p.DeferredPensionAge = j.DeferredPensionAge
		r.PFRules = append(r.PFRules, p)
	case "esi":
		var j esiJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		e := ESIRule{Version: v}
		if err := rupeesAll([]*Paise{&e.Ceiling, &e.DisabledCeiling}, rupeeList{j.Ceiling, j.DisabledCeiling}); err != nil {
			return err
		}
		if err := percentsAll([]*BP{&e.EmployeeBP, &e.EmployerBP}, []string{j.EmployeePercent, j.EmployerPercent}); err != nil {
			return err
		}
		if e.Ceiling <= 0 || e.DisabledCeiling < e.Ceiling {
			return bad("the ceiling is above nil, and the ceiling for a person with a disability is not below it")
		}
		if j.LowDailyWage != "" {
			var err error
			if e.LowDailyWage, err = parseRupees(j.LowDailyWage); err != nil {
				return err
			}
		}
		r.ESIRules = append(r.ESIRules, e)
	case "pt":
		var j ptJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		p := PTRule{Version: v, Code: code, HalfYearly: j.HalfYearly, ExemptAge: j.ExemptAge}
		var err error
		if len(j.Bands) == 0 {
			return bad("bands are required")
		}
		if p.Bands, err = ptBandsOf(j.Bands, "bands"); err != nil {
			return err
		}
		if p.Women, err = ptBandsOf(j.Women, "women's bands"); err != nil {
			return err
		}
		if j.ExemptAge < 0 || j.ExemptAge > 120 {
			return bad("the exemption age is 0 (none) to 120")
		}
		for _, c := range j.Exempt {
			if !ValidPTClass(c) {
				return bad("no exempt class %q", c)
			}
			p.Exempt = append(p.Exempt, PTClass(c))
		}
		r.PTRules = append(r.PTRules, p)
	case "lwf":
		var j lwfJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		l := LWFRule{Version: v, State: code}
		if err := rupeesAll([]*Paise{&l.Employee, &l.Employer}, rupeeList{j.Employee, j.Employer}); err != nil {
			return err
		}
		if len(j.Months) == 0 {
			return bad("at least one month")
		}
		for i, m := range j.Months {
			if m < 1 || m > 12 || (i > 0 && m <= j.Months[i-1]) {
				return bad("months are 1 to 12, in order, once each")
			}
			l.Months = append(l.Months, time.Month(m))
		}
		r.LWFRules = append(r.LWFRules, l)
	case "gratuity":
		var j gratuityJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		g := GratuityRule{Version: v, DaysPerYear: j.DaysPerYear, Divisor: j.Divisor, MinYears: j.MinYears, FixedTermMinYears: j.FixedTermMinYears}
		if err := rupeesAll([]*Paise{&g.Ceiling, &g.TaxFreeCap}, rupeeList{j.Ceiling, j.TaxFreeCap}); err != nil {
			return err
		}
		if g.DaysPerYear < 1 || g.DaysPerYear > 366 || g.Divisor < 1 || g.Divisor > 31 || g.MinYears < 0 || g.MinYears > 50 ||
			g.FixedTermMinYears < 0 || g.FixedTermMinYears > 50 {
			return bad("days a year 1 to 366, divisor 1 to 31, minimum years 0 to 50")
		}
		r.GratuityRules = append(r.GratuityRules, g)
	case "bonus":
		var j bonusJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		b := BonusRule{Version: v}
		if err := rupeesAll([]*Paise{&b.EligibleWageLimit, &b.CalculationFloor}, rupeeList{j.EligibleWageLimit, j.CalculationFloor}); err != nil {
			return err
		}
		if err := percentsAll([]*BP{&b.MinBP, &b.MaxBP}, []string{j.MinPercent, j.MaxPercent}); err != nil {
			return err
		}
		if b.MinBP > b.MaxBP {
			return bad("the minimum rate is not above the maximum")
		}
		r.BonusRules = append(r.BonusRules, b)
	case "tax":
		var j taxJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		t := TaxRule{Version: v}
		var err error
		if t.New, err = regimeOf(j.New, "new regime"); err != nil {
			return err
		}
		if t.Old, err = regimeOf(j.Old, "old regime"); err != nil {
			return err
		}
		surcharge, err := slabsOf(j.Surcharge, "surcharge", false)
		if err != nil {
			return err
		}
		for _, s := range surcharge {
			t.Surcharge = append(t.Surcharge, SurchargeBand(s))
		}
		if t.CessBP, err = parsePercent(j.CessPercent); err != nil {
			return err
		}
		if err := rupeesAll([]*Paise{&t.Cap80C, &t.CapHomeLoan, &t.Cap80DSelf, &t.Cap80DSenior},
			rupeeList{j.Cap80C, j.CapHomeLoan, j.Cap80DSelf, j.Cap80DSenior}); err != nil {
			return err
		}
		// Z-21: the optional limits; an absent one is nil (no deduction, the safer side for TDS).
		for _, o := range []struct {
			dst *Paise
			src string
		}{{&t.Cap80DD, j.Cap80DD}, {&t.Cap80DDSevere, j.Cap80DDSevere}, {&t.Cap80DDB, j.Cap80DDB}, {&t.Cap80DDBSenior, j.Cap80DDBSenior},
			{&t.CapNPS, j.CapNPS}, {&t.CapSavingsInterest, j.CapSavingsInterest}, {&t.CapSeniorInterest, j.CapSeniorInterest},
			{&t.LandlordPANAbove, j.LandlordPANAbove}} {
			if o.src == "" {
				continue
			}
			if *o.dst, err = parseRupees(o.src); err != nil {
				return err
			}
		}
		if j.Cap80GPercent != "" {
			if t.Cap80GPercent, err = parsePercent(j.Cap80GPercent); err != nil {
				return err
			}
		}
		r.TaxRules = append(r.TaxRules, t)
	case "no_pan":
		var j noPANJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		n := NoPANRule{Version: v}
		var err error
		if n.Rate, err = parsePercent(j.Percent); err != nil {
			return err
		}
		r.NoPANRules = append(r.NoPANRules, n)
	case "loan_perquisite":
		var j loanPerquisiteJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		if j.MedicalExempt == nil {
			return bad("say whether medical loans are exempt")
		}
		l := LoanPerquisiteRule{Version: v, MedicalExempt: *j.MedicalExempt}
		if err := rupeesAll([]*Paise{&l.Threshold}, rupeeList{j.Threshold}); err != nil {
			return err
		}
		if j.BenchmarkPercent != nil {
			b, err := parsePercent(*j.BenchmarkPercent)
			if err != nil {
				return err
			}
			if b > 10000 {
				return bad("the benchmark rate is at most 100%%")
			}
			l.Benchmark = &b
		}
		r.LoanPerquisiteRules = append(r.LoanPerquisiteRules, l)
	case "id_formats":
		var j idFormatsJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		for _, p := range []*string{j.EPF, j.ESI, j.PT, j.LWF, j.Shops} {
			if p == nil || !WholePattern(*p) {
				return bad("give each format as a pattern from ^ to $, of 3 to 200 characters")
			}
		}
		r.IDFormatRules = append(r.IDFormatRules, IDFormatRule{Version: v, EPF: *j.EPF, ESI: *j.ESI, PT: *j.PT, LWF: *j.LWF, Shops: *j.Shops})
	case "filing_due":
		var j filingDueJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		f, err := j.rule(v)
		if err != nil {
			return err
		}
		r.FilingDueRules = append(r.FilingDueRules, f)
	case "settlement":
		var j settlementJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		if j.WageDueWorkingDays == nil || j.GratuityDueDays == nil || j.LettersDueDays == nil {
			return bad("give the wage, gratuity and letters due days")
		}
		if *j.WageDueWorkingDays < 0 || *j.WageDueWorkingDays > 30 || *j.GratuityDueDays < 0 || *j.GratuityDueDays > 365 ||
			*j.LettersDueDays < 0 || *j.LettersDueDays > 365 {
			return bad("the due days are 0 to 30 working days for wages and 0 to 365 days for gratuity and letters")
		}
		if j.DueFrom != DueFromLWD && j.DueFrom != DueFromAcceptance {
			return bad("the wages are due from the last working day (lwd) or the acceptance")
		}
		r.SettlementRules = append(r.SettlementRules, SettlementRule{Version: v, WageDueWorkingDays: *j.WageDueWorkingDays,
			DueFrom: j.DueFrom, GratuityDueDays: *j.GratuityDueDays, LettersDueDays: *j.LettersDueDays})
	case "exit_compensation":
		var j exitCompensationJSON
		if err := strict(fv.Rule, &j); err != nil {
			return err
		}
		ints := []*int{j.RetrenchmentDaysPerYear, j.RetrenchmentDivisor, j.RetrenchmentMinYears, j.PartYearMonths, j.ReskillingDays,
			j.TelanganaDaysPerYear, j.TelanganaMinYears, j.BonusMinEmployees, j.BonusMinDays}
		if slices.Contains(ints, nil) || j.TelanganaWithGratuity == nil {
			return bad("give every day count, divisor, minimum and whether Telangana's compensation is paid with gratuity")
		}
		switch {
		case *j.RetrenchmentDaysPerYear < 0 || *j.RetrenchmentDaysPerYear > 60 || *j.ReskillingDays < 0 || *j.ReskillingDays > 60 ||
			*j.TelanganaDaysPerYear < 0 || *j.TelanganaDaysPerYear > 60:
			return bad("the days a year are 0 to 60")
		case *j.RetrenchmentDivisor < 1 || *j.RetrenchmentDivisor > 31:
			return bad("a day's pay is the monthly pay ÷ 1 to 31")
		case *j.RetrenchmentMinYears < 0 || *j.RetrenchmentMinYears > 10 || *j.TelanganaMinYears < 0 || *j.TelanganaMinYears > 10:
			return bad("the minimum service is 0 to 10 years")
		case *j.PartYearMonths < 0 || *j.PartYearMonths > 11:
			return bad("a part of a year counts above 0 to 11 months")
		case *j.BonusMinEmployees < 0 || *j.BonusMinEmployees > 10000 || *j.BonusMinDays < 0 || *j.BonusMinDays > 366:
			return bad("the bonus applies from 0 to 10,000 persons and 0 to 366 days worked")
		}
		x := ExitCompensationRule{Version: v, RetrenchmentDaysPerYear: *j.RetrenchmentDaysPerYear, RetrenchmentDivisor: *j.RetrenchmentDivisor,
			RetrenchmentMinYears: *j.RetrenchmentMinYears, PartYearMonths: *j.PartYearMonths, ReskillingDays: *j.ReskillingDays,
			TelanganaDaysPerYear: *j.TelanganaDaysPerYear, TelanganaMinYears: *j.TelanganaMinYears, TelanganaWithGratuity: *j.TelanganaWithGratuity,
			BonusMinEmployees: *j.BonusMinEmployees, BonusMinDays: *j.BonusMinDays}
		if err := rupeesAll([]*Paise{&x.RetrenchmentTaxFree}, rupeeList{j.RetrenchmentTaxFree}); err != nil {
			return err
		}
		r.ExitCompensationRules = append(r.ExitCompensationRules, x)
	default:
		return bad("no family %q", fv.Family)
	}
	return nil
}

// optionalRupeesText is an optional amount's stored form: empty (left out) when nil.
func optionalRupeesText(p Paise) string {
	if p == 0 {
		return ""
	}
	return rupeesText(p)
}

// optionalPercentText is an optional percentage's stored form: empty (left out) when nil.
func optionalPercentText(b BP) string {
	if b == 0 {
		return ""
	}
	return percentText(b)
}
