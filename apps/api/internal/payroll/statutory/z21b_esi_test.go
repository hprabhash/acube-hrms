package statutory

import (
	"encoding/json"
	"testing"
	"time"
)

// Z-21b: an employee whose average daily wage is at most the low-wage limit (₹176, rule 52 as
// re-notified by S.O. 6338(E)) pays no employee share; the employer's is still charged. The limit is
// part of the ESI rule, optional (absent: no exemption), and kept in its stored form.
func TestESILowDailyWage(t *testing.T) {
	d := Defaults()
	on := time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC)
	rule, err := pick(d.ESIRules, on)
	if err != nil {
		t.Fatal(err)
	}
	if rule.LowDailyWage != Rupees(176) {
		t.Fatalf("the default low daily wage %v", rule.LowDailyWage)
	}
	for _, c := range []struct {
		gross      Paise
		paidTenths int64
		want       bool
	}{
		{Rupees(5280), 300, true},  // ₹176 a day over 30 days
		{Rupees(5281), 300, false}, // just above
		{Rupees(1760), 100, true},  // ten days paid
		{Rupees(20000), 0, false},  // no day paid: nothing to average
	} {
		if got, err := d.ESIEmployeeExempt(c.gross, c.paidTenths, on); err != nil || got != c.want {
			t.Errorf("%v over %d tenths: %v %v, want %v", c.gross, c.paidTenths, got, err, c.want)
		}
	}
	list, err := d.Versions()
	if err != nil {
		t.Fatal(err)
	}
	for _, fv := range list {
		if fv.Family != "esi" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal(fv.Rule, &m); err != nil || m["lowDailyWage"] != "176.00" {
			t.Fatalf("stored ESI rule %s", fv.Rule)
		}
		without := json.RawMessage(`{"ceiling":"21000.00","disabledCeiling":"25000.00","employeePercent":"0.75","employerPercent":"3.25"}`)
		fv.Rule = without
		if _, err := CheckVersion(fv); err != nil {
			t.Fatalf("a rule without the limit is accepted: %v", err)
		}
	}
}
