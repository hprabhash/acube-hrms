package statutory

import (
	"errors"
	"strings"
	"testing"
	"time"
)

// Z-27a (owner decisions D-14 (2) and D-10): the settlement's legal due dates are a statutory rule
// family, versioned and confirmed by the adviser like the others: wages within 2 working days of the
// last working day (Code on Wages s.17(2)), gratuity within 30 days (SS Code s.56(3)), the service
// certificate and relieving letter within 10 days.
func TestTheSettlementDueDatesAreARuleFamily(t *testing.T) {
	r, err := Defaults().Settlement(time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if r.WageDueWorkingDays != 2 || r.DueFrom != DueFromLWD || r.GratuityDueDays != 30 || r.LettersDueDays != 10 ||
		!strings.Contains(r.Source.Ref, "s.17(2)") {
		t.Fatalf("%+v", r)
	}
	ok := `{"wageDueWorkingDays": 2, "dueFrom": "lwd", "gratuityDueDays": 30, "lettersDueDays": 10}`
	if _, err := CheckVersion(version("settlement", ok)); err != nil {
		t.Fatal(err)
	}
	for name, rule := range map[string]string{
		"negative days":   strings.Replace(ok, `"wageDueWorkingDays": 2`, `"wageDueWorkingDays": -1`, 1),
		"too many days":   strings.Replace(ok, `"gratuityDueDays": 30`, `"gratuityDueDays": 400`, 1),
		"unknown trigger": strings.Replace(ok, `"lwd"`, `"whenever"`, 1),
		"missing field":   `{"wageDueWorkingDays": 2, "dueFrom": "lwd", "gratuityDueDays": 30}`,
	} {
		if _, err := CheckVersion(version("settlement", rule)); !errors.Is(err, ErrBadRule) {
			t.Errorf("%s: got %v, want ErrBadRule", name, err)
		}
	}
}
