package claimplan

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

func day(s string) time.Time {
	d, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return d
}

func TestSuggestedCarriesTheDesignTypesAndTheirSource(t *testing.T) {
	s, err := SuggestedOn(day("2026-12-15"))
	if err != nil {
		t.Fatal(err)
	}
	if len(s.Types) != 10 {
		t.Fatalf("want 10 suggested types, got %d", len(s.Types))
	}
	if s.Source.Ref == "" || s.Source.Tag == "" {
		t.Fatal("the suggested set must carry its source")
	}
	codes := map[string]Type{}
	for _, ty := range s.Types {
		if _, dup := codes[ty.Code]; dup {
			t.Fatalf("duplicate code %s", ty.Code)
		}
		codes[ty.Code] = ty
	}
	fuel := codes["FUEL"]
	if fuel.Group != Benefit || fuel.Limit != statutory.Rupees(1600) || fuel.Period != Monthly || !fuel.BillRequired || fuel.ManagerStep || fuel.Tax != Exempt {
		t.Fatalf("fuel: %+v", fuel)
	}
	if lta := codes["LTA"]; lta.Tax != OldRegimeOnly || lta.Period != Yearly || lta.Limit != statutory.Rupees(30000) {
		t.Fatalf("LTA: %+v", lta)
	}
	if books := codes["BOOKS"]; books.Tax != Taxable {
		t.Fatalf("books default to taxable (no exemption source found): %+v", books)
	}
	if hotel := codes["HOTEL"]; hotel.Group != Business || !hotel.ManagerStep || hotel.Period != NoLimit || hotel.LimitNote == "" || hotel.Tax != Exempt {
		t.Fatalf("hotel: %+v", hotel)
	}
	if cert := codes["CERT"]; !cert.ManagerStep {
		t.Fatalf("certification goes to the manager (no L&D step): %+v", cert)
	}
	if _, ok := codes["OTHER"]; !ok {
		t.Fatal("other business expense is suggested")
	}
	if _, err := SuggestedOn(day("2026-03-31")); !errors.Is(err, statutory.ErrNoRule) {
		t.Fatalf("before the first version: %v", err)
	}
}

func TestYearLimit(t *testing.T) {
	cases := []struct {
		ty   Type
		want *Paise
	}{
		{Type{Limit: statutory.Rupees(1600), Period: Monthly}, ptr(statutory.Rupees(19200))},
		{Type{Limit: statutory.Rupees(30000), Period: Yearly}, ptr(statutory.Rupees(30000))},
		{Type{Period: NoLimit}, nil},
	}
	for _, c := range cases {
		got := c.ty.YearLimit()
		if (got == nil) != (c.want == nil) || got != nil && *got != *c.want {
			t.Fatalf("%+v: got %v, want %v", c.ty, got, c.want)
		}
	}
}

func ptr(p Paise) *Paise { return &p }

func TestTaxYear(t *testing.T) {
	for in, want := range map[string]string{"2026-04-01": "2026-04-01", "2027-03-31": "2026-04-01", "2026-03-31": "2025-04-01", "2026-12-15": "2026-04-01"} {
		if got := TaxYearStart(day(in)).Format(time.DateOnly); got != want {
			t.Fatalf("%s: got %s, want %s", in, got, want)
		}
	}
}

func TestCheck(t *testing.T) {
	fuel := Type{Group: Benefit, Limit: statutory.Rupees(1600), Period: Monthly, BillRequired: true}
	hotel := Type{Group: Business, Period: NoLimit}
	if err := Check(fuel, statutory.Rupees(6400), statutory.Rupees(12800), true); err != nil {
		t.Fatalf("exactly the balance: %v", err)
	}
	err := Check(fuel, statutory.Rupees(6401), statutory.Rupees(12800), true)
	var over *OverLimit
	if !errors.As(err, &over) || over.Left != statutory.Rupees(6400) {
		t.Fatalf("over the balance: %v", err)
	}
	if err := Check(fuel, statutory.Rupees(100), statutory.Rupees(30000), true); !errors.As(err, &over) || over.Left != 0 {
		t.Fatalf("used beyond the limit leaves nothing: %v", err)
	}
	if err := Check(fuel, statutory.Rupees(100), 0, false); !errors.Is(err, ErrBill) {
		t.Fatalf("bill required: %v", err)
	}
	if err := Check(hotel, statutory.Rupees(900000), 0, false); err != nil {
		t.Fatalf("business types carry no checked limit: %v", err)
	}
	if err := Check(hotel, 0, 0, true); !errors.Is(err, ErrAmount) {
		t.Fatalf("zero: %v", err)
	}
	if err := Check(hotel, MaxAmount+1, 0, true); !errors.Is(err, ErrAmount) {
		t.Fatalf("above the maximum: %v", err)
	}
}

func TestTaxedUnder(t *testing.T) {
	cases := []struct {
		tax    Treatment
		regime statutory.Regime
		want   bool
	}{
		{Exempt, statutory.RegimeNew, false},
		{Exempt, statutory.RegimeOld, false},
		{OldRegimeOnly, statutory.RegimeNew, true},
		{OldRegimeOnly, statutory.RegimeOld, false},
		{Taxable, statutory.RegimeOld, true},
		{Taxable, statutory.RegimeNew, true},
	}
	for _, c := range cases {
		if got := c.tax.TaxedUnder(c.regime); got != c.want {
			t.Fatalf("%s under %v: got %v", c.tax, c.regime, got)
		}
	}
}
