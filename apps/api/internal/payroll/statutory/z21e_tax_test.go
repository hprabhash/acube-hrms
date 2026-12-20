package statutory

import (
	"encoding/json"
	"testing"
	"time"
)

// Z-21e (KL-112): Form No. 124 asks for the landlord's PAN where the rent exceeds ₹1,00,000 in the year
// (Income-tax Rules 2026 rule 205, Table Sl. 1, read). The threshold is part of the tax rule, optional
// (a version stored before it reads as nil: the PAN is asked for any rent), and kept in its stored form.
func TestLandlordPANThreshold(t *testing.T) {
	d := Defaults()
	on := time.Date(2026, 4, 1, 0, 0, 0, 0, time.UTC)
	rule, err := d.TaxRuleOn(on)
	if err != nil {
		t.Fatal(err)
	}
	if rule.LandlordPANAbove != Rupees(100000) {
		t.Fatalf("the default threshold %v", rule.LandlordPANAbove)
	}
	for _, c := range []struct {
		yearly Paise
		want   bool
	}{{Rupees(100000), false}, {Rupees(100001), true}, {0, false}} {
		if got := rule.LandlordPANAsked(c.yearly); got != c.want {
			t.Errorf("rent %v: %v, want %v", c.yearly, got, c.want)
		}
	}
	if (TaxRule{}).LandlordPANAsked(Rupees(1)) != true {
		t.Error("with no threshold the PAN is asked for any rent")
	}
	list, err := d.Versions()
	if err != nil {
		t.Fatal(err)
	}
	for _, fv := range list {
		if fv.Family != "tax" {
			continue
		}
		var m map[string]any
		if err := json.Unmarshal(fv.Rule, &m); err != nil || m["landlordPanAbove"] != "100000.00" {
			t.Fatalf("stored tax rule %s", fv.Rule)
		}
		delete(m, "landlordPanAbove")
		fv.Rule, _ = json.Marshal(m)
		if _, err := CheckVersion(fv); err != nil {
			t.Fatalf("a rule without the threshold is accepted: %v", err)
		}
	}
}
