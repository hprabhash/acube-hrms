package claimplan

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// IMP-166 (owner decision 2026-12-16 item 13): the bill threshold (Rs 500 needs no upload, Rs
// 500.01 does), benefit types off, every claim to the manager first, and the owner's suggested set.
func TestSettingsCheckClaim(t *testing.T) {
	travel := Type{Code: "TRAVEL", Group: Business, Period: NoLimit, Tax: Exempt}
	fuel := Type{Code: "FUEL", Group: Benefit, Limit: statutory.Rupees(1600), Period: Monthly, BillRequired: true, Tax: Exempt}
	s := Defaults
	if s.BillThreshold != statutory.Rupees(500) || !s.ManagerFirst || s.BenefitTypesEnabled {
		t.Fatalf("defaults: %+v", s)
	}
	for _, c := range []struct {
		name     string
		s        Settings
		t        Type
		amount   Paise
		billKept bool
		bills    int
		want     error
	}{
		{"Rs 500 exactly needs no upload", s, travel, 50000, false, 0, nil},
		{"Rs 500.01 needs an upload", s, travel, 50001, true, 0, ErrBillUpload},
		{"an uploaded bill", s, travel, 50001, false, 1, nil},
		{"five bills", s, travel, 900000, false, 5, nil},
		{"six bills", s, travel, 900000, false, 6, ErrTooManyBills},
		{"a benefit type while off", s, fuel, 10000, true, 0, ErrBenefitOff},
		{"a benefit type once on", Settings{BillThreshold: s.BillThreshold, BenefitTypesEnabled: true}, fuel, 10000, true, 0, nil},
		{"a bill the type requires, uploaded", Settings{BillThreshold: s.BillThreshold, BenefitTypesEnabled: true}, fuel, 10000, false, 1, nil},
		{"a bill the type requires, missing", Settings{BillThreshold: s.BillThreshold, BenefitTypesEnabled: true}, fuel, 10000, false, 0, ErrBill},
		{"a raised threshold", Settings{BillThreshold: statutory.Rupees(1000)}, travel, 80000, false, 0, nil},
		{"a threshold of zero", Settings{}, travel, 100, false, 0, ErrBillUpload},
		{"the amount first", s, travel, 0, false, 0, ErrAmount},
	} {
		if err := CheckClaim(c.s, c.t, c.amount, 0, c.billKept, c.bills); !errors.Is(err, c.want) {
			t.Errorf("%s: %v, want %v", c.name, err, c.want)
		}
	}
	var over *OverLimit
	on := Settings{BillThreshold: s.BillThreshold, BenefitTypesEnabled: true}
	if err := CheckClaim(on, fuel, statutory.Rupees(1000), statutory.Rupees(19000), true, 1); !errors.As(err, &over) || over.Left != statutory.Rupees(200) {
		t.Errorf("the year's limit still holds: %v", err)
	}
}

func TestSettingsManagerStep(t *testing.T) {
	payrollOnly := Type{Code: "FUEL", Group: Benefit, ManagerStep: false}
	if !Defaults.ManagerStep(payrollOnly) {
		t.Error("every claim goes to the manager first by default")
	}
	if (Settings{}).ManagerStep(payrollOnly) || !(Settings{}).ManagerStep(Type{ManagerStep: true}) {
		t.Error("off: the type decides")
	}
}

func TestOwnerSuggestedSet(t *testing.T) {
	s, err := SuggestedOn(time.Date(2026, 12, 16, 0, 0, 0, 0, time.UTC))
	if err != nil {
		t.Fatal(err)
	}
	want := []string{"TRAVEL", "CONVEY", "FOOD", "INTERNET", "ENTERTAIN", "OTHER"}
	if len(s.Types) != len(want) {
		t.Fatalf("the owner's six types: %d", len(s.Types))
	}
	for i, ty := range s.Types {
		if ty.Code != want[i] || ty.Group != Business || !ty.ManagerStep || ty.BillRequired || ty.Period != NoLimit || ty.Tax != Exempt {
			t.Errorf("type %d: %+v", i, ty)
		}
		if !codeFits(ty.Code) {
			t.Errorf("%s does not fit a payslip item", ty.Code)
		}
	}
	if earlier, _ := SuggestedOn(time.Date(2026, 12, 15, 0, 0, 0, 0, time.UTC)); len(earlier.Types) != 10 {
		t.Errorf("the IMP-111 set stays in force before the decision: %d", len(earlier.Types))
	}
}

// codeFits is the claim-type code rule (at most 17 characters, IMP-112).
func codeFits(code string) bool {
	if len(code) < 2 || len(code) > 17 || code[0] < 'A' || code[0] > 'Z' {
		return false
	}
	for _, r := range code {
		if !(r >= 'A' && r <= 'Z' || r >= '0' && r <= '9' || r == '_') {
			return false
		}
	}
	return true
}
