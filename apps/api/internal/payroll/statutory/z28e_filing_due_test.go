package statutory

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// Z-28e (KL-157; owner decisions D-10, D-15; STATUTORY_RESEARCH_2026-12-21_FILING_DUE.md): when each
// filing falls due, as the provisional default of the rule family filing_due: TDS by the 7th (30 April
// for March; Income-tax Rules 2026 r.218, P), Form 138 by 31 July, 31 October, 31 January and 31 May
// (r.219, C), PF and ESI within 15 days of the month (S), LWF by state (K).
func TestFilingDueDates(t *testing.T) {
	day := func(s string) time.Time { d, _ := time.Parse(time.DateOnly, s); return d }
	r, err := Defaults().FilingDue(day("2026-11-01"))
	if err != nil {
		t.Fatal(err)
	}
	for _, c := range []struct {
		got  time.Time
		want string
	}{
		{r.MonthlyDue(FilingPF, day("2026-11-01")), "2026-12-15"},
		{r.MonthlyDue(FilingESI, day("2026-11-01")), "2026-12-15"},
		{r.MonthlyDue(FilingTDSDeposit, day("2026-11-01")), "2026-12-07"},
		{r.MonthlyDue(FilingTDSDeposit, day("2027-03-01")), "2027-04-30"},
		{r.MonthlyDue(FilingPF, day("2027-02-01")), "2027-03-15"},
		{r.StatementDue(2026, 1), "2026-07-31"},
		{r.StatementDue(2026, 2), "2026-10-31"},
		{r.StatementDue(2026, 3), "2027-01-31"},
		{r.StatementDue(2026, 4), "2027-05-31"},
	} {
		if c.got.Format(time.DateOnly) != c.want {
			t.Errorf("got %s, want %s", c.got.Format(time.DateOnly), c.want)
		}
	}
	for state, want := range map[string]string{"KA": "2027-01-15", "TN": "2027-01-31", "TS": "2027-01-31", "MH": "2027-01-15"} {
		if d, ok := r.LWFDue(state, day("2026-12-01")); !ok || d.Format(time.DateOnly) != want {
			t.Errorf("LWF %s: %v %v, want %s", state, d, ok, want)
		}
	}
	if d, _ := r.LWFDue("MH", day("2026-06-01")); d.Format(time.DateOnly) != "2026-07-15" {
		t.Errorf("Maharashtra's June LWF: %v", d)
	}
	if _, ok := r.LWFDue("GJ", day("2026-12-01")); ok {
		t.Error("a state without a due date has none")
	}
	if r.Source.Tag != TagConflict || !strings.Contains(r.Source.Ref, "r.218") {
		t.Errorf("provisional, sourced: %+v", r.Source)
	}

	// The adviser's versions: well-formed only.
	good := `{"pfDays": 15, "esiDays": 15, "tdsDepositDay": 7, "tdsMarchDepositDay": 30, "statementDue": ["07-31", "10-31", "01-31", "05-31"], "lwfDays": {"KA": 15}}`
	for _, bad := range []string{
		`{"pfDays": 15}`,
		strings.Replace(good, `"pfDays": 15`, `"pfDays": 61`, 1),
		strings.Replace(good, `"tdsDepositDay": 7`, `"tdsDepositDay": 29`, 1),
		strings.Replace(good, `"05-31"`, `"05-32"`, 1),
		strings.Replace(good, `["07-31", "10-31", "01-31", "05-31"]`, `["07-31"]`, 1),
		strings.Replace(good, `{"KA": 15}`, `{"ka": 15}`, 1),
	} {
		if _, err := FromVersions([]FamilyVersion{{Family: "filing_due", EffectiveFrom: day("2027-04-01"), Rule: json.RawMessage(bad), Source: Source{Ref: "Adviser", Tag: TagKnown}}}); err == nil {
			t.Errorf("accepted %s", bad)
		}
	}
	rules, err := FromVersions([]FamilyVersion{{Family: "filing_due", EffectiveFrom: day("2027-04-01"), Rule: json.RawMessage(strings.Replace(good, `"pfDays": 15`, `"pfDays": 20`, 1)), Source: Source{Ref: "Adviser", Tag: TagKnown}}})
	if err != nil {
		t.Fatal(err)
	}
	if v, _ := rules.FilingDue(day("2027-05-01")); v.MonthlyDue(FilingPF, day("2027-05-01")).Format(time.DateOnly) != "2027-06-20" {
		t.Errorf("the adviser's version: %+v", v)
	}
}
