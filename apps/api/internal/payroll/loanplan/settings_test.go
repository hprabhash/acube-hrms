package loanplan

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// The owner's answer (item 12) as first set: advances only, up to one month's net pay, 2 to 6 months (D-81 (3) later made it 1 to 3: the range is a setting); personal
// loans off with IMP-108's values kept.
func defaults() Settings {
	return Settings{
		Version: 1, EffectiveFrom: time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC), Source: "Owner decision 2026-12-16 (item 12)",
		AdvancesEnabled: true, AdvanceNetPercent: 100, AdvanceMinMonths: 2, AdvanceMaxMonths: 6,
		PersonalLoansEnabled: false, LoanLimit: statutory.Rupees(300000), LoanMinServiceYears: 1, LoanMinMonths: 2, LoanMaxMonths: 24,
		InterestFreeUpTo: statutory.Rupees(20000), AnnualRate: 600, ShareGuidelinePct: 40,
	}
}

func fromSettings(t *testing.T, s Settings) Rule {
	t.Helper()
	r, err := FromSettings(s, on)
	if err != nil {
		t.Fatal(err)
	}
	return r
}

// IMP-164: off refuses; on offers it with the kept values.
func TestSettingsOfferAndRefuse(t *testing.T) {
	r := fromSettings(t, defaults())
	if !r.Offered(Advance) || r.Offered(Loan) || r.Offered(Kind("car")) {
		t.Fatalf("offer: %+v", r.Offer)
	}
	if _, err := r.Plan(Loan, statutory.Rupees(100000), 12); !errors.Is(err, ErrOff) {
		t.Fatalf("a personal loan while off: %v", err)
	}
	adv, err := r.Plan(Advance, statutory.Rupees(30000), 3)
	if err != nil || adv.Instalment != statutory.Rupees(10000) || adv.RateBP != 0 {
		t.Fatalf("advance: %+v %v", adv, err)
	}
	if r.SettingsVersion != 1 || r.Source.Ref == "" || r.PerquisiteThreshold != statutory.Rupees(20000) || r.ShareGuidelinePct != 40 {
		t.Fatalf("rule: %+v", r)
	}

	on := defaults()
	on.PersonalLoansEnabled = true
	r = fromSettings(t, on)
	loan, err := r.Plan(Loan, statutory.Rupees(100000), 12)
	if err != nil || loan.Instalment != statutory.Rupees(8607) || loan.Interest != statutory.Rupees(3280) {
		t.Fatalf("the IMP-108 values when on: %+v %v", loan, err)
	}

	off := defaults()
	off.AdvancesEnabled = false
	if _, err := fromSettings(t, off).Plan(Advance, statutory.Rupees(1000), 2); !errors.Is(err, ErrOff) {
		t.Fatalf("an advance while off: %v", err)
	}
}

// Changed values are the ones used.
func TestSettingsChangedValues(t *testing.T) {
	s := defaults()
	s.PersonalLoansEnabled, s.AdvanceMaxMonths, s.LoanLimit, s.InterestFreeUpTo, s.AnnualRate = true, 4, statutory.Rupees(50000), 0, 1200
	r := fromSettings(t, s)
	if _, err := r.Plan(Advance, statutory.Rupees(10000), 5); !errors.Is(err, ErrTenure) {
		t.Fatalf("five months: %v", err)
	}
	if _, err := r.Plan(Loan, statutory.Rupees(50001), 12); !errors.Is(err, ErrLimit) {
		t.Fatalf("above the new limit: %v", err)
	}
	p, err := r.Plan(Loan, statutory.Rupees(10000), 12)
	if err != nil || p.RateBP != 1200 || p.Interest == 0 {
		t.Fatalf("no interest-free amount, 12%%: %+v %v", p, err)
	}
}

// The advance limit is the setting's share of net pay, rounded down to the paisa.
func TestAdvanceLimit(t *testing.T) {
	r := fromSettings(t, defaults())
	if got := r.AdvanceLimit(statutory.Paise(4512345)); got != statutory.Paise(4512345) {
		t.Fatalf("100%%: %v", got)
	}
	half := defaults()
	half.AdvanceNetPercent = 50
	if got := fromSettings(t, half).AdvanceLimit(statutory.Paise(4512345)); got != statutory.Paise(2256172) {
		t.Fatalf("50%%: %v", got)
	}
	if got := r.AdvanceLimit(0); got != 0 {
		t.Fatalf("no net pay: %v", got)
	}
}

func TestSettingsOutOfRange(t *testing.T) {
	for _, edit := range []func(*Settings){
		func(s *Settings) { s.AdvanceNetPercent = 0 },
		func(s *Settings) { s.AdvanceNetPercent = 101 }, // never above one month's net pay (the owner's answer)
		func(s *Settings) { s.AdvanceMinMonths = 7 },
		func(s *Settings) { s.LoanMinMonths = 0 },
		func(s *Settings) { s.LoanLimit = 0 },
	} {
		s := defaults()
		edit(&s)
		if _, err := FromSettings(s, on); !errors.Is(err, ErrSettings) {
			t.Errorf("%+v: %v", s, err)
		}
	}
}
