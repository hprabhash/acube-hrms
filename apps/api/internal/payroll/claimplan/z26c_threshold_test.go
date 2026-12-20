package claimplan

import (
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-26c (owner decision D-18 (3)): a claim type may set its own bill threshold; without one the
// company's applies (Rs 500 by default).
func TestTypeBillThreshold(t *testing.T) {
	s := Defaults
	hotel := Type{Code: "HOTEL", Group: Business, Period: NoLimit, Tax: Exempt, BillThreshold: new(Paise)}
	*hotel.BillThreshold = statutory.Rupees(2000)
	taxi := Type{Code: "TAXI", Group: Business, Period: NoLimit, Tax: Exempt}
	always := Type{Code: "AIR", Group: Business, Period: NoLimit, Tax: Exempt, BillThreshold: new(Paise)}
	for _, c := range []struct {
		name   string
		t      Type
		amount Paise
		bills  int
		want   error
	}{
		{"the type's Rs 2,000: Rs 1,500 needs no upload", hotel, statutory.Rupees(1500), 0, nil},
		{"the type's Rs 2,000: Rs 2,000.01 does", hotel, statutory.Rupees(2000) + 1, 0, ErrBillUpload},
		{"no threshold of its own: the company's Rs 500", taxi, statutory.Rupees(501), 0, ErrBillUpload},
		{"a threshold of zero: every claim uploads one", always, 1, 0, ErrBillUpload},
		{"with the upload", always, 1, 1, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			if err := CheckClaim(s, c.t, c.amount, 0, true, c.bills); !errors.Is(err, c.want) {
				t.Fatalf("got %v, want %v", err, c.want)
			}
		})
	}
	if got := s.ThresholdFor(hotel); got != statutory.Rupees(2000) {
		t.Fatalf("hotel threshold %s", got)
	}
	if got := s.ThresholdFor(taxi); got != statutory.Rupees(500) {
		t.Fatalf("taxi threshold %s", got)
	}
}
