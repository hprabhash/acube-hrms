package statutory

import (
	"encoding/json"
	"strings"
	"testing"
	"time"
)

// UX-D-038 (owner decision D-80 (10)): the compliance calendar's professional tax due dates are set
// per PT state in filing_due's ptDays, days after the statement's period ends, and start empty: no
// state but Karnataka (the PT register's researched s.6A rule) has one until payroll sets it.
func TestPTDueDays(t *testing.T) {
	day := func(s string) time.Time { d, _ := time.Parse(time.DateOnly, s); return d }
	r, err := Defaults().FilingDue(day("2026-11-01"))
	if err != nil {
		t.Fatal(err)
	}
	if len(r.PTDays) != 0 {
		t.Errorf("the default sets no state's PT due date: %v", r.PTDays)
	}
	if _, ok := r.PTDue("MH", day("2026-11-01")); ok {
		t.Error("an unset state has no PT due date")
	}
	good := `{"pfDays": 15, "esiDays": 15, "tdsDepositDay": 7, "tdsMarchDepositDay": 30, "statementDue": ["07-31", "10-31", "01-31", "05-31"], "lwfDays": {}, "ptDays": {"MH": 30, "WB-K": 21}}`
	rules, err := FromVersions([]FamilyVersion{{Family: "filing_due", EffectiveFrom: day("2027-04-01"), Rule: json.RawMessage(good), Source: Source{Ref: "Adviser", Tag: TagKnown}}})
	if err != nil {
		t.Fatal(err)
	}
	v, _ := rules.FilingDue(day("2027-05-01"))
	if d, ok := v.PTDue("MH", day("2027-05-01")); !ok || d.Format(time.DateOnly) != "2027-06-30" {
		t.Errorf("Maharashtra 30 days after May: %v %v", d, ok)
	}
	if d, ok := v.PTDue("WB-K", day("2027-06-01")); !ok || d.Format(time.DateOnly) != "2027-07-21" {
		t.Errorf("a PT code with its area: %v %v", d, ok)
	}
	for _, bad := range []string{`{"mh": 30}`, `{"MH": 61}`, `{"MH": -1}`} {
		if _, err := FromVersions([]FamilyVersion{{Family: "filing_due", EffectiveFrom: day("2027-04-01"),
			Rule: json.RawMessage(strings.Replace(good, `{"MH": 30, "WB-K": 21}`, bad, 1)), Source: Source{Ref: "Adviser", Tag: TagKnown}}}); err == nil {
			t.Errorf("accepted ptDays %s", bad)
		}
	}
	// A version without ptDays is read as before, and written without it.
	j, _ := json.Marshal(r.json())
	if strings.Contains(string(j), "ptDays") {
		t.Errorf("the default's JSON is unchanged: %s", j)
	}
}
