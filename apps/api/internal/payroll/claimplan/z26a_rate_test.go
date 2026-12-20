package claimplan

import (
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// Z-26a (owner decision D-18 (1)): a claim type may carry a business limit per km, night or day.
// A claim of such a type gives the quantity; above the rate times the quantity it is flagged,
// never refused, and approving the excess needs a reason.
func TestRateExcess(t *testing.T) {
	hotel := Type{Code: "HOTEL", Group: Business, Period: NoLimit, Tax: Exempt, Rate: &Rate{Unit: PerNight, Amount: statutory.Rupees(3000)}}
	travel := Type{Code: "TRAVEL", Group: Business, Period: NoLimit, Tax: Exempt}
	km := Type{Code: "CONVEY", Group: Business, Period: NoLimit, Tax: Exempt, Rate: &Rate{Unit: PerKm, Amount: 1150}} // Rs 11.50 a km

	for _, c := range []struct {
		name    string
		t       Type
		amount  Paise
		qty     *Quantity
		allowed Paise
		excess  Paise
		err     error
	}{
		{"two nights within the rate", hotel, statutory.Rupees(6000), q(200), statutory.Rupees(6000), 0, nil},
		{"two nights above the rate are flagged", hotel, statutory.Rupees(7000), q(200), statutory.Rupees(6000), statutory.Rupees(1000), nil},
		{"123.5 km at Rs 11.50, half up", km, statutory.Rupees(1500), q(12350), 142025, 1500_00 - 142025, nil},
		{"a rated type needs the quantity", hotel, statutory.Rupees(100), nil, 0, 0, ErrQuantity},
		{"a zero quantity is refused", hotel, statutory.Rupees(100), q(0), 0, 0, ErrQuantity},
		{"an unrated type takes no quantity", travel, statutory.Rupees(100), q(100), 0, 0, ErrQuantity},
		{"an unrated type has no excess", travel, statutory.Rupees(100), nil, 0, 0, nil},
	} {
		t.Run(c.name, func(t *testing.T) {
			allowed, excess, err := RateExcess(c.t, c.amount, c.qty)
			if !errors.Is(err, c.err) {
				t.Fatalf("err %v, want %v", err, c.err)
			}
			if err == nil && (allowed != c.allowed || excess != c.excess) {
				t.Fatalf("allowed %s excess %s, want %s and %s", allowed, excess, c.allowed, c.excess)
			}
		})
	}
	if len(Units) != 3 || Units[0] != PerKm || Units[1] != PerNight || Units[2] != PerDay {
		t.Fatalf("units %v", Units)
	}
}

func q(hundredths int64) *Quantity { v := Quantity(hundredths); return &v }
