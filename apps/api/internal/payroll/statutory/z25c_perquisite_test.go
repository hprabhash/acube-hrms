package statutory

// Z-25c (owner decisions D-17 (7) and D-10, 2026-12-20; KL-105, BR-TAX-002): the cheap-loan
// perquisite is a statutory rule family, loan_perquisite, configurable and confirmed by the payroll
// adviser like every other. The default is the researched rule (Income-tax Rules 2026 r.15, read from
// secondary sources): no perquisite while the loans in all are at most ₹2,00,000; above that, the
// interest at the benchmark rate (SBI's rate for the loan's kind on 1 April) less the interest
// charged. SBI's rate as on 1 April 2026 could not be read from SBI, so the default has none: no
// perquisite is valued until payroll or the adviser enters it.

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestLoanPerquisiteDefault(t *testing.T) {
	r := Defaults()
	rule, err := r.LoanPerquisite(time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if rule.Threshold != Rupees(200000) || rule.Benchmark != nil || rule.Source.Tag != TagSecondary || rule.EffectiveFrom.Format("2006-01-02") != "2026-04-01" {
		t.Fatalf("default: %+v", rule)
	}
	if _, err := r.LoanPerquisite(time.Date(2026, 3, 31, 0, 0, 0, 0, time.UTC)); !errors.Is(err, ErrNoRule) {
		t.Fatalf("no rule before 2026-27: %v", err)
	}
}

func TestLoanPerquisiteFamily(t *testing.T) {
	if !ValidFamily("loan_perquisite") {
		t.Fatal("a family")
	}
	from := time.Date(2027, 4, 1, 0, 0, 0, 0, time.UTC)
	raw, err := CheckVersion(FamilyVersion{Family: "loan_perquisite", EffectiveFrom: from,
		Rule: json.RawMessage(`{"threshold": "200000", "benchmarkPercent": "12.6", "medicalExempt": true}`), Source: Source{Ref: "SBI rates as on 1 Apr 2027", Tag: TagKnown}})
	if err != nil {
		t.Fatal(err)
	}
	// Z-25d added the required medicalExempt switch to the family.
	if string(raw) != `{"threshold": "200000", "medicalExempt": true, "benchmarkPercent": "12.6"}` { // canonical: as jsonb writes it
		t.Fatalf("canonical: %s", raw)
	}
	for _, bad := range []string{`{"threshold": "-1", "medicalExempt": true}`, `{"threshold": "200000", "benchmarkPercent": "101", "medicalExempt": true}`} {
		if _, err := CheckVersion(FamilyVersion{Family: "loan_perquisite", EffectiveFrom: from, Rule: json.RawMessage(bad),
			Source: Source{Ref: "x", Tag: TagKnown}}); !errors.Is(err, ErrBadRule) {
			t.Fatalf("%s: %v", bad, err)
		}
	}
	// A company's version with the rate is the rule from its date.
	list, err := Defaults().Versions()
	if err != nil {
		t.Fatal(err)
	}
	list = append(list, FamilyVersion{Family: "loan_perquisite", EffectiveFrom: from, Rule: raw, Source: Source{Ref: "SBI rates as on 1 Apr 2027", Tag: TagKnown}})
	r, err := FromVersions(list)
	if err != nil {
		t.Fatal(err)
	}
	rule, err := r.LoanPerquisite(from)
	if err != nil || rule.Benchmark == nil || *rule.Benchmark != 1260 {
		t.Fatalf("company rule: %+v %v", rule, err)
	}
}
