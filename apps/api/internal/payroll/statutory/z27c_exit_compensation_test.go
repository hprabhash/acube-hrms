package statutory

import (
	"errors"
	"strings"
	"testing"
	"time"
)

// Z-27c (owner decisions D-14 and D-10): the settlement's statutory heads are a rule family,
// versioned and confirmed by the adviser like the others (PAYROLL_STATUTORY_SOURCES section 13):
// retrenchment compensation, 15 days' average pay per completed year or part above six months after
// a year's service, average pay ÷ 26 a day (IR Code s.70(b), s.2(d)); the re-skilling fund's 15 days
// (s.83); its tax-free limit; Telangana's service compensation, 15 days' average wages a year after a
// year (TS S&E Act s.47), not where gratuity is paid; the statutory bonus where 20 or more persons are
// employed and the leaver worked 30 days of the accounting year (Code on Wages ss.26, 41(2)).
func TestTheExitCompensationIsARuleFamily(t *testing.T) {
	r, err := Defaults().ExitCompensation(time.Date(2026, 12, 21, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	if r.RetrenchmentDaysPerYear != 15 || r.RetrenchmentDivisor != 26 || r.RetrenchmentMinYears != 1 || r.PartYearMonths != 6 ||
		r.ReskillingDays != 15 || r.RetrenchmentTaxFree != Rupees(500000) || r.TelanganaDaysPerYear != 15 || r.TelanganaMinYears != 1 ||
		r.TelanganaWithGratuity || r.BonusMinEmployees != 20 || r.BonusMinDays != 30 || !strings.Contains(r.Source.Ref, "s.70") {
		t.Fatalf("%+v", r)
	}
	if _, err := Defaults().ExitCompensation(time.Date(2025, 11, 20, 0, 0, 0, 0, time.UTC)); !errors.Is(err, ErrNoRule) {
		t.Fatalf("before the IR Code: %v", err)
	}
	ok := `{"retrenchmentDaysPerYear": 15, "retrenchmentDivisor": 26, "retrenchmentMinYears": 1, "partYearMonths": 6, "reskillingDays": 15,
		"retrenchmentTaxFree": "500000.00", "telanganaDaysPerYear": 15, "telanganaMinYears": 1, "telanganaWithGratuity": false,
		"bonusMinEmployees": 20, "bonusMinDays": 30}`
	if _, err := CheckVersion(version("exit_compensation", ok)); err != nil {
		t.Fatal(err)
	}
	for name, rule := range map[string]string{
		"no divisor":      strings.Replace(ok, `"retrenchmentDivisor": 26`, `"retrenchmentDivisor": 0`, 1),
		"too many days":   strings.Replace(ok, `"telanganaDaysPerYear": 15`, `"telanganaDaysPerYear": 61`, 1),
		"part year":       strings.Replace(ok, `"partYearMonths": 6`, `"partYearMonths": 12`, 1),
		"negative limit":  strings.Replace(ok, `"500000.00"`, `"-1.00"`, 1),
		"missing field":   strings.Replace(ok, `"bonusMinDays": 30`, `"bonusMinDayz": 30`, 1),
		"missing boolean": strings.Replace(ok, `, "telanganaWithGratuity": false`, ``, 1),
	} {
		if _, err := CheckVersion(version("exit_compensation", rule)); !errors.Is(err, ErrBadRule) {
			t.Errorf("%s: got %v, want ErrBadRule", name, err)
		}
	}
	if !ValidFamily("exit_compensation") {
		t.Fatal("exit_compensation is not a family")
	}
}
