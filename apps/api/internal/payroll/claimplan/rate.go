package claimplan

import "errors"

// Unit is what a claim type's business limit is counted in (Z-26a; owner decision D-18 (1)).
type Unit string

const (
	PerKm    Unit = "km"
	PerNight Unit = "night"
	PerDay   Unit = "day"
)

// Units are the units a business limit may take, in the order the screens show them.
var Units = []Unit{PerKm, PerNight, PerDay}

// Rate is a claim type's business limit: at most Amount for each unit claimed.
type Rate struct {
	Unit   Unit
	Amount Paise
}

// Quantity is how many units a claim is for, in hundredths (123.5 km is 12350).
type Quantity int64

// MaxQuantity is the most units one claim gives (100,000).
const MaxQuantity Quantity = 100000_00

// ErrQuantity refuses a claim whose quantity does not fit its type: a rated type needs one more
// than zero, an unrated type takes none.
var ErrQuantity = errors.New("claimplan: a rated type needs the quantity, an unrated type none")

// RateExcess is what the rate allows for qty (rounded half up to the paisa) and how far amount
// exceeds it. A claim above the rate is flagged, never refused (D-18 (1)); a type without a
// rate allows anything and has no excess.
func RateExcess(t Type, amount Paise, qty *Quantity) (allowed, excess Paise, err error) {
	if t.Rate == nil {
		if qty != nil {
			return 0, 0, ErrQuantity
		}
		return 0, 0, nil
	}
	if qty == nil || *qty <= 0 || *qty > MaxQuantity {
		return 0, 0, ErrQuantity
	}
	allowed = Paise((int64(t.Rate.Amount)*int64(*qty) + 50) / 100)
	return allowed, max(0, amount-allowed), nil
}
