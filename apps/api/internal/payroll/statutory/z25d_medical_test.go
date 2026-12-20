package statutory

// Z-25d (owner decisions D-17 (7) and D-10, 2026-12-20; KL-105): a loan for the medical treatment of
// a disease Rule 18 of the Income-tax Rules 2026 specifies has no perquisite, but for the part
// reimbursed under medical insurance (secondary sources). The rule says whether the exemption
// applies, so the adviser can change it; the default is that it does. Before Z-25d the family had no
// such field: TestLoanPerquisiteFamily's canonical text now carries it.

import (
	"encoding/json"
	"errors"
	"testing"
	"time"
)

func TestLoanPerquisiteMedicalSwitch(t *testing.T) {
	rule, err := Defaults().LoanPerquisite(time.Date(2026, 12, 1, 0, 0, 0, 0, time.UTC))
	if err != nil || !rule.MedicalExempt {
		t.Fatalf("the default exempts medical loans: %+v %v", rule, err)
	}
	from := time.Date(2027, 4, 1, 0, 0, 0, 0, time.UTC)
	raw, err := CheckVersion(FamilyVersion{Family: "loan_perquisite", EffectiveFrom: from,
		Rule: json.RawMessage(`{"threshold": "200000", "medicalExempt": false}`), Source: Source{Ref: "x", Tag: TagKnown}})
	if err != nil {
		t.Fatal(err)
	}
	list, _ := Defaults().Versions()
	r, err := FromVersions(append(list, FamilyVersion{Family: "loan_perquisite", EffectiveFrom: from, Rule: raw, Source: Source{Ref: "x", Tag: TagKnown}}))
	if err != nil {
		t.Fatal(err)
	}
	if rule, _ = r.LoanPerquisite(from); rule.MedicalExempt {
		t.Fatalf("switched off: %+v", rule)
	}
	// The switch is required: a rule without it is refused.
	if _, err := CheckVersion(FamilyVersion{Family: "loan_perquisite", EffectiveFrom: from,
		Rule: json.RawMessage(`{"threshold": "200000"}`), Source: Source{Ref: "x", Tag: TagKnown}}); !errors.Is(err, ErrBadRule) {
		t.Fatalf("without the switch: %v", err)
	}
}
