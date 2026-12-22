package payrun

// Overtime pay (Z-32g3; owner decision D-22b (5); research ATTENDANCE_SHIFTS_RESEARCH_2026-12-15
// section 2.2, provisional defaults for the adviser). The manager's approved overtime for the month
// is paid at the rate setting's percent (200, twice: OSH Code s.27) of the ordinary hourly rate: the
// month's "wages" (wage components, with excluded pay above half counted back; OSH Code s.2(1)(zzj),
// MoLE FAQ Q230) divided by the day divisor (26, OSH Central Rules r.69(3)) and the normal daily
// hours (8). Overtime allowance is outside "wages" (Code on Wages s.2(y), Code on Social Security
// s.2(88)) but counts in the 50% test, so it is excluded-class, taxable one-time pay. Its code is
// OvertimePrefix and the approved minutes, so a changed approval is seen before payroll approval.

import (
	"fmt"
	"math/big"
	"strconv"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// OvertimePrefix starts an overtime payslip code: OT_ and the approved minutes.
const OvertimePrefix = "OT_"

// OvertimeRate is the attendance area's overtime pay settings.
type OvertimeRate struct {
	Percent, DayDivisor, DailyMinutes int
}

// OvertimePay prices approved minutes of overtime against a monthly salary.
func OvertimePay(salary []Pay, minutes int, r OvertimeRate) (Pay, error) {
	if minutes <= 0 || r.Percent <= 0 || r.DayDivisor <= 0 || r.DailyMinutes <= 0 {
		return Pay{}, fmt.Errorf("%w: overtime of %d minutes at %+v", ErrInput, minutes, r)
	}
	wages := monthlyPFWages(salary)
	if wages <= 0 {
		return Pay{}, fmt.Errorf("%w: overtime without wages", ErrInput)
	}
	// wages × minutes × percent / (100 × divisor × daily minutes), rounded half up.
	num := new(big.Int).Mul(big.NewInt(int64(wages)), big.NewInt(int64(minutes)*int64(r.Percent)))
	den := big.NewInt(100 * int64(r.DayDivisor) * int64(r.DailyMinutes))
	num.Mul(num, big.NewInt(2)).Add(num, den)
	amount := num.Quo(num, den.Mul(den, big.NewInt(2))).Int64()
	h, m := minutes/60, minutes%60
	length := fmt.Sprintf("%d h", h)
	switch {
	case h == 0:
		length = fmt.Sprintf("%d m", m)
	case m > 0:
		length = fmt.Sprintf("%d h %d m", h, m)
	}
	return Pay{Component: Component{Code: OvertimePrefix + strconv.Itoa(minutes), Name: "Overtime (" + length + ")", Kind: Earning,
		Class: ClassExcluded, Taxable: true}, Amount: statutory.Paise(amount)}, nil
}
