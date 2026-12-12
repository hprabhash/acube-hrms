package structure

import (
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

var r = statutory.Rupees

func amounts(t *testing.T, got []Amount) map[string]statutory.Paise {
	t.Helper()
	m := map[string]statutory.Paise{}
	for _, a := range got {
		m[a.Code] = a.Monthly
	}
	return m
}

func TestSplitStandardStructure(t *testing.T) {
	lines := []Line{
		{Code: "BASIC", Calc: PercentCTC, Value: 4000},
		{Code: "HRA", Calc: PercentBasic, Value: 5000},
		{Code: "CONV", Calc: Fixed, Value: int64(r(1600))},
		{Code: "SPECIAL", Calc: Balance},
	}
	got, err := Split(r(1200000), lines)
	if err != nil {
		t.Fatal(err)
	}
	m := amounts(t, got)
	want := map[string]statutory.Paise{"BASIC": r(40000), "HRA": r(20000), "CONV": r(1600), "SPECIAL": r(38400)}
	for k, v := range want {
		if m[k] != v {
			t.Errorf("%s = %s, want %s", k, m[k], v)
		}
	}
	if len(got) != 4 || got[0].Code != "BASIC" || got[3].Code != "SPECIAL" {
		t.Errorf("order not kept: %+v", got)
	}
}

func TestSplitRoundsEachLineAndTheBalanceAbsorbsIt(t *testing.T) {
	// 10,00,001 a year is 83,333.42 a month.
	got, err := Split(r(1000001), []Line{{Code: "BASIC", Calc: PercentCTC, Value: 4000}, {Code: "SPECIAL", Calc: Balance}})
	if err != nil {
		t.Fatal(err)
	}
	m := amounts(t, got)
	if m["BASIC"] != r(33333) || m["SPECIAL"] != statutory.Paise(5000042) {
		t.Errorf("got %v", m)
	}
	if m["BASIC"]+m["SPECIAL"] != statutory.Paise(8333342) {
		t.Error("lines do not add up to the monthly CTC")
	}
}

func TestSplitRefusesWhatCannotAddUp(t *testing.T) {
	_, err := Split(r(120000), []Line{{Code: "BASIC", Calc: Fixed, Value: int64(r(20000))}, {Code: "SPECIAL", Calc: Balance}})
	if !errors.Is(err, ErrOverCTC) {
		t.Errorf("fixed lines above CTC: %v", err)
	}
	_, err = Split(r(1200000), []Line{{Code: "BASIC", Calc: PercentCTC, Value: 4000}})
	if !errors.Is(err, ErrNoBalance) {
		t.Errorf("lines below CTC with no balance line: %v", err)
	}
	_, err = Split(r(1200000), []Line{{Code: "HRA", Calc: PercentBasic, Value: 5000}, {Code: "SPECIAL", Calc: Balance}})
	if !errors.Is(err, ErrNoBasic) {
		t.Errorf("percent of basic with no basic: %v", err)
	}
	if _, err = Split(0, []Line{{Code: "SPECIAL", Calc: Balance}}); err == nil {
		t.Error("a CTC must be positive")
	}
}

func TestSplitWithoutBalanceMustMatchExactly(t *testing.T) {
	got, err := Split(r(120000), []Line{{Code: "BASIC", Calc: PercentCTC, Value: 10000}})
	if err != nil || amounts(t, got)["BASIC"] != r(10000) {
		t.Fatalf("%v %v", got, err)
	}
}
