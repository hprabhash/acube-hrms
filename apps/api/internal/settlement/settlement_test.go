package settlement

import (
	"errors"
	"reflect"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/payrun"
	"github.com/hprabhash/acube-hrms/apps/api/internal/payroll/statutory"
)

// The fixture, used by every case unless the case changes it:
//   - Salary: Basic 30,000 (PF wages), HRA 15,000 and Special 15,000 (excluded): fixed gross 60,000.
//   - Code wages of the full month: excluded 30,000 is not above 50% of 60,000, so 30,000.
//   - LWD Wednesday 20 Jan 2027; calendar basis, January has 31 days, 20 paid days, no LOP.
//     The payrun engine prorates each component to the rupee, half up:
//     Basic 30,000 × 20/31 = 19,354.84 → 19,355; HRA and Special 15,000 × 20/31 = 9,677.42 → 9,677.
//     Salary for the days worked = 38,709.
//   - Joined 1 Jun 2024: 2 years 7 months at the LWD, below the five-year minimum: no gratuity.
//   - Confirmed, so 60 days' notice by default, all served. Earned leave 10 days.
//   - Leave encashment 60,000 ÷ 26 × 10 = 23,076.92 → 23,077.
//   - Shortfall rate 60,000 ÷ 30 = 2,000 a day.
//   - PF, ESI, PT and LWF off, so the wage lines carry no statutory deductions.

func day(s string) time.Time {
	t, err := time.Parse(time.DateOnly, s)
	if err != nil {
		panic(err)
	}
	return t
}

func rs(r int64) Paise { return statutory.Rupees(r) }

func salary() []payrun.Pay {
	comp := func(id, code, class string, amount int64) payrun.Pay {
		return payrun.Pay{Component: payrun.Component{ID: id, Code: code, Name: code, Kind: payrun.Earning, Class: class, Taxable: true}, Amount: rs(amount)}
	}
	return []payrun.Pay{
		comp("c1", "BASIC", payrun.ClassWages, 30000),
		comp("c2", "HRA", payrun.ClassExcluded, 15000),
		comp("c3", "SPECIAL", payrun.ClassExcluded, 15000),
	}
}

// weekdays is a calendar with Saturdays, Sundays and the given holidays off.
func weekdays(holidays ...string) func(time.Time) bool {
	off := map[time.Time]bool{}
	for _, h := range holidays {
		off[day(h)] = true
	}
	return func(t time.Time) bool {
		if t.Weekday() == time.Saturday || t.Weekday() == time.Sunday {
			return false
		}
		return !off[t]
	}
}

func base() Input {
	return Input{
		Type:        Resignation,
		Joined:      day("2024-06-01"),
		LWD:         day("2027-01-20"),
		Payroll:     payrun.Settings{Basis: payrun.Calendar, Regime: statutory.RegimeNew},
		Salary:      salary(),
		Notice:      Notice{Served: 60},
		EarnedLeave: 1000,
		WorkingDay:  weekdays(),
	}
}

type want struct {
	lines      []string // "CODE=paise", in order
	gross      Paise
	deductions Paise
	net        Paise
	receivable Paise
}

func summary(r Result) []string {
	var out []string
	for _, l := range r.Lines {
		out = append(out, l.Code+"="+l.Amount.String())
	}
	return out
}

func ptr[T any](v T) *T { return &v }

// The salary lines of the fixture.
var pay = []string{"BASIC=19355.00", "HRA=9677.00", "SPECIAL=9677.00"}

func with(lines ...string) []string { return append(append([]string{}, pay...), lines...) }

func TestCompute(t *testing.T) {
	cases := []struct {
		name string
		edit func(*Input, *Settings)
		want want
	}{
		{
			// Full notice: salary 38,709 + leave 23,077 = 61,786; nothing to recover.
			name: "resignation with full notice",
			edit: func(*Input, *Settings) {},
			want: want{lines: with("LEAVE_ENCASHMENT=23077.00"), gross: rs(61786), net: rs(61786)},
		},
		{
			// Short by 60 − 40 = 20 days: 2,000 × 20 = 40,000. With consent it is set off against
			// the leave encashment only (23,077), and by default inside the 50% cap: Code wages paid
			// 19,355 × 50% = 9,677.50 (worked in the loans case). Set off 9,677.50; receivable
			// 40,000 − 9,677.50 = 30,322.50. Net = 61,786 − 9,677.50 = 52,108.50.
			name: "short notice with consent",
			edit: func(in *Input, _ *Settings) { in.Notice.Served = 40; in.RecoveryConsent = true },
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "NOTICE_RECOVERY=9677.50", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=30322.50"),
				gross: rs(61786), deductions: 967750, net: 5210850, receivable: 3032250,
			},
		},
		{
			// ShortfallInsideCap off (the set-off read as outside s.18): limited only by the leave
			// encashment, 23,077; receivable 16,923; net 61,786 − 23,077 = 38,709.
			name: "short notice with consent, shortfall outside the cap",
			edit: func(in *Input, s *Settings) {
				in.Notice.Served, in.RecoveryConsent = 40, true
				s.ShortfallInsideCap.Value = false
			},
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "NOTICE_RECOVERY=23077.00", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=16923.00"),
				gross: rs(61786), deductions: rs(23077), net: rs(38709), receivable: rs(16923),
			},
		},
		{
			// The review's example: cap on the wage lines' gross, 38,709 × 50% = 19,354.50; shortfall
			// 10 days = 20,000 with consent; leave 23,077 would cover it, but the cap allows 19,354.50.
			// Receivable 20,000 − 19,354.50 = 645.50; net 61,786 − 19,354.50 = 42,431.50.
			name: "shortfall set-off limited to the cap",
			edit: func(in *Input, s *Settings) {
				in.Notice.Served, in.RecoveryConsent = 50, true
				s.CapBase.Value = CapBaseWageLines
			},
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "NOTICE_RECOVERY=19354.50", "NOTICE_SHORTFALL=20000.00", "RECEIVABLE_NOTICE=645.50"),
				gross: rs(61786), deductions: 1935450, net: 4243150, receivable: 64550,
			},
		},
		{
			// Loans before the shortfall (research 8.5 ordering: statutory, then advances and loans;
			// the shortfall is not in that list, so it comes after them). Cap 9,677.50: the advance of
			// 6,000 first, leaving 3,677.50 for the 20,000 shortfall; 16,322.50 receivable.
			// Deductions 9,677.50; net 61,786 − 9,677.50 = 52,108.50.
			name: "loans then shortfall share the cap",
			edit: func(in *Input, _ *Settings) {
				in.Notice.Served, in.RecoveryConsent = 50, true
				in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(6000)}}
			},
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "ADV=6000.00", "NOTICE_RECOVERY=3677.50", "NOTICE_SHORTFALL=20000.00", "RECEIVABLE_NOTICE=16322.50"),
				gross: rs(61786), deductions: 967750, net: 5210850, receivable: 1632250,
			},
		},
		{
			// Without consent nothing is set off: the whole 40,000 is receivable and net is 61,786.
			name: "short notice without consent",
			edit: func(in *Input, _ *Settings) { in.Notice.Served = 40 },
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=40000.00"),
				gross: rs(61786), net: rs(61786), receivable: rs(40000),
			},
		},
		{
			// 60 − 40 served − 15 waived = 5 days: 10,000. The cap (9,677.50) lets 9,677.50 be set
			// off against the leave; 322.50 receivable. Net = 61,786 − 9,677.50 = 52,108.50.
			name: "partial waiver",
			edit: func(in *Input, _ *Settings) { in.Notice.Served, in.Notice.Waived, in.RecoveryConsent = 40, 15, true },
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "NOTICE_RECOVERY=9677.50", "NOTICE_SHORTFALL=10000.00", "RECEIVABLE_NOTICE=322.50"),
				gross: rs(61786), deductions: 967750, net: 5210850, receivable: 32250,
			},
		},
		{
			// The employer releases after 40 of 60 days: 20 days' pay in lieu, 60,000 ÷ 30 × 20 =
			// 40,000, and no shortfall. Gross = 38,709 + 40,000 + 23,077 = 101,786.
			name: "employer early release pays notice in lieu",
			edit: func(in *Input, _ *Settings) { in.Notice.Served, in.Notice.ReleasedEarly = 40, true },
			want: want{
				lines: with("NOTICE_PAY=40000.00", "LEAVE_ENCASHMENT=23077.00"),
				gross: rs(101786), net: rs(101786),
			},
		},
		{
			// Explicit in-lieu days: 10 days = 20,000; the other 10 short days are waived.
			// Gross = 38,709 + 20,000 + 23,077 = 81,786.
			name: "employer early release with explicit days",
			edit: func(in *Input, _ *Settings) {
				in.Notice.Served, in.Notice.Waived, in.Notice.ReleasedEarly, in.Notice.InLieuDays = 40, 10, true, 10
			},
			want: want{
				lines: with("NOTICE_PAY=20000.00", "LEAVE_ENCASHMENT=23077.00"),
				gross: rs(81786), net: rs(81786),
			},
		},
		{
			// Cap base = Code wages paid: Basic 19,355 + excluded 19,354 (not above 50% of 38,709 =
			// 19,354.50), so 19,355. Cap = 50% = 9,677.50. TDS 2,000 counts inside the cap, leaving
			// 7,677.50. The advance (5,000) is recovered first, then 2,677.50 of the loan; the loan's
			// other 50,000 − 2,677.50 = 47,322.50 is receivable.
			// Deductions = 2,000 + 5,000 + 2,677.50 = 9,677.50; net = 61,786 − 9,677.50 = 52,108.50.
			name: "loans beyond the 50% cap",
			edit: func(in *Input, _ *Settings) {
				in.TDS = rs(2000)
				in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(5000)}, {ID: "L1", Kind: payrun.LoanKindLoan, Balance: rs(50000)}}
			},
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "TDS=2000.00", "ADV=5000.00", "LOAN=2677.50", "RECEIVABLE_LOAN=47322.50"),
				gross: rs(61786), deductions: 967750, net: 5210850, receivable: 4732250,
			},
		},
		{
			// Cap base switched to the gross of the wage lines: 38,709 × 50% = 19,354.50, all of it
			// to the advance; 50,000 − 19,354.50 = 30,645.50 receivable. Net = 61,786 − 19,354.50.
			name: "cap on the wage lines' gross",
			edit: func(in *Input, s *Settings) {
				s.CapBase.Value = CapBaseWageLines
				in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(50000)}}
			},
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "ADV=19354.50", "RECEIVABLE_LOAN=30645.50"),
				gross: rs(61786), deductions: 1935450, net: 4243150, receivable: 3064550,
			},
		},
		{
			// TDS outside the cap: the advance gets the whole 9,677.50; 40,322.50 receivable.
			// Deductions = 2,000 + 9,677.50 = 11,677.50; net = 61,786 − 11,677.50 = 50,108.50.
			name: "statutory deductions outside the cap",
			edit: func(in *Input, s *Settings) {
				s.StatutoryInsideCap.Value = false
				in.TDS = rs(2000)
				in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(50000)}}
			},
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "TDS=2000.00", "ADV=9677.50", "RECEIVABLE_LOAN=40322.50"),
				gross: rs(61786), deductions: 1167750, net: 5010850, receivable: 4032250,
			},
		},
		{
			// LWD 5 Jan, all 5 days lost: no salary, no leave. TDS of 3,000 from the caller makes
			// gross − deductions = −3,000, so net is 0 and 3,000 is receivable. The cap base is 0, so
			// the advance of 1,000 is not recovered and is receivable. Receivable = 4,000.
			name: "net that would go negative",
			edit: func(in *Input, _ *Settings) {
				in.LWD, in.LOPTenths, in.EarnedLeave, in.TDS = day("2027-01-05"), 50, 0, rs(3000)
				in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(1000)}}
			},
			want: want{
				lines:      []string{"TDS=3000.00", "RECEIVABLE_LOAN=1000.00", "RECEIVABLE_DEFICIT=3000.00"},
				deductions: rs(3000), receivable: rs(4000),
			},
		},
		{
			// No leave: nothing to set the 10-day shortfall (20,000) off against, even with consent.
			name: "zero leave balance",
			edit: func(in *Input, _ *Settings) { in.EarnedLeave, in.Notice.Served, in.RecoveryConsent = 0, 50, true },
			want: want{
				lines: with("NOTICE_SHORTFALL=20000.00", "RECEIVABLE_NOTICE=20000.00"),
				gross: rs(38709), net: rs(38709), receivable: rs(20000),
			},
		},
		{
			// 7.5 days: 60,000 × 7.5 ÷ 26 = 17,307.69 → 17,308. Gross 38,709 + 17,308 = 56,017.
			name: "fractional leave, half day",
			edit: func(in *Input, _ *Settings) { in.EarnedLeave = 750 },
			want: want{lines: with("LEAVE_ENCASHMENT=17308.00"), gross: rs(56017), net: rs(56017)},
		},
		{
			// 0.25 days: 60,000 × 0.25 ÷ 26 = 576.92 → 577. Gross 39,286.
			name: "fractional leave, quarter day",
			edit: func(in *Input, _ *Settings) { in.EarnedLeave = 25 },
			want: want{lines: with("LEAVE_ENCASHMENT=577.00"), gross: rs(39286), net: rs(39286)},
		},
		{
			// Probation: 30 days required by default; 20 served, 10 short: 20,000 receivable.
			name: "probation notice default",
			edit: func(in *Input, _ *Settings) { in.Probation, in.Notice.Served, in.EarnedLeave = true, 20, 0 },
			want: want{
				lines: with("NOTICE_SHORTFALL=20000.00", "RECEIVABLE_NOTICE=20000.00"),
				gross: rs(38709), net: rs(38709), receivable: rs(20000),
			},
		},
		{
			// Confirmed: 60 days required; 20 served, 40 short: 80,000 receivable.
			name: "confirmed notice default",
			edit: func(in *Input, _ *Settings) { in.Notice.Served, in.EarnedLeave = 20, 0 },
			want: want{
				lines: with("NOTICE_SHORTFALL=80000.00", "RECEIVABLE_NOTICE=80000.00"),
				gross: rs(38709), net: rs(38709), receivable: rs(80000),
			},
		},
		{
			// The case's own required days (45) win over the tier default: 45 − 40 = 5 days, 10,000.
			name: "required days from the case",
			edit: func(in *Input, _ *Settings) { in.Notice.Required, in.Notice.Served, in.EarnedLeave = ptr(45), 40, 0 },
			want: want{
				lines: with("NOTICE_SHORTFALL=10000.00", "RECEIVABLE_NOTICE=10000.00"),
				gross: rs(38709), net: rs(38709), receivable: rs(10000),
			},
		},
		{
			// Statutory-floor mode pays only the caller's floor days: 4 days, 60,000 × 4 ÷ 26 =
			// 9,230.77 → 9,231. Gross 47,940.
			name: "statutory floor encashment",
			edit: func(in *Input, s *Settings) {
				s.EncashmentMode.Value = EncashStatutoryFloor
				in.FloorLeave = ptr(Hundredths(400))
			},
			want: want{lines: with("LEAVE_ENCASHMENT=9231.00"), gross: rs(47940), net: rs(47940)},
		},
		{
			// A floor above the balance pays the balance only: 10 days, 23,077.
			name: "statutory floor above the balance",
			edit: func(in *Input, s *Settings) {
				s.EncashmentMode.Value = EncashStatutoryFloor
				in.FloorLeave = ptr(Hundredths(2000))
			},
			want: want{lines: with("LEAVE_ENCASHMENT=23077.00"), gross: rs(61786), net: rs(61786)},
		},
		{
			// Death: no notice is recovered (no 60-day shortfall), and the five-year minimum is waived:
			// 2 years 7 months count as 3; 30,000 × 15 × 3 ÷ 26 = 51,923.08 → 51,923.
			// Gross = 38,709 + 23,077 + 51,923 = 113,709.
			name: "death",
			edit: func(in *Input, _ *Settings) { in.Type, in.Notice.Served = Death, 0 },
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "GRATUITY=51923.00"),
				gross: rs(113709), net: rs(113709),
			},
		},
		{
			// Termination by the employer: the employee owes no notice, so 0 served is no shortfall.
			name: "termination has no shortfall",
			edit: func(in *Input, _ *Settings) { in.Type, in.Notice.Served, in.EarnedLeave = Termination, 0, 0 },
			want: want{lines: pay, gross: rs(38709), net: rs(38709)},
		},
		{
			// Joined 1 Jan 2020: 7 years. 30,000 × 15 × 7 ÷ 26 = 121,153.85 → 121,154. Gratuity is not
			// set off against the 20-day shortfall (40,000), which stays receivable.
			// Gross = 38,709 + 121,154 = 159,863.
			name: "gratuity is never set off",
			edit: func(in *Input, _ *Settings) {
				in.Joined, in.EarnedLeave, in.Notice.Served, in.RecoveryConsent = day("2020-01-01"), 0, 40, true
			},
			want: want{
				lines: with("GRATUITY=121154.00", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=40000.00"),
				gross: rs(159863), net: rs(159863), receivable: rs(40000),
			},
		},
		{
			// A manual s.53(6) forfeiture comes off the engine's figure (Z-22a): 121,154 − 21,154.
			name: "gratuity forfeiture",
			edit: func(in *Input, _ *Settings) {
				in.Joined, in.EarnedLeave, in.Type = day("2020-01-01"), 0, Termination
				in.Forfeiture = &Forfeiture{Amount: rs(21154), Ground: ForfeitDamage, Reason: "Damaged the server rack"}
			},
			want: want{lines: with("GRATUITY=100000.00"), gross: rs(138709), net: rs(138709)},
		},
		{
			// Claims 5,000 are paid but, by default, not set off: 20 short days, 40,000 receivable.
			name: "claims are not set off by default",
			edit: func(in *Input, _ *Settings) {
				in.Claims, in.EarnedLeave, in.Notice.Served, in.RecoveryConsent = rs(5000), 0, 40, true
			},
			want: want{
				lines: with("CLAIMS=5000.00", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=40000.00"),
				gross: rs(43709), net: rs(43709), receivable: rs(40000),
			},
		},
		{
			// With the setting on, the 5,000 of claims absorbs 5,000; 35,000 receivable.
			name: "claims set off when the setting allows",
			edit: func(in *Input, s *Settings) {
				s.SetOffAgainstClaims.Value = true
				in.Claims, in.EarnedLeave, in.Notice.Served, in.RecoveryConsent = rs(5000), 0, 40, true
			},
			want: want{
				lines: with("CLAIMS=5000.00", "NOTICE_RECOVERY=5000.00", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=35000.00"),
				gross: rs(43709), deductions: rs(5000), net: rs(38709), receivable: rs(35000),
			},
		},
		{
			// Arrears of 3,000 (2,000 PF wages, 1,000 excluded) are a wage line after the salary.
			name: "arrears",
			edit: func(in *Input, _ *Settings) {
				in.EarnedLeave = 0
				in.Arrears = []payrun.Arrear{{Period: day("2026-12-01"), Amount: rs(3000), Taxable: rs(3000), Wages: rs(2000), Excluded: rs(1000)}}
			},
			want: want{lines: with("ARREARS=3000.00"), gross: rs(41709), net: rs(41709)},
		},
		{
			// PF on Code wages paid, 19,355 (worked above), under the 25,000 ceiling: 12% =
			// 2,322.60 → 2,323. ESI: the full salary 60,000 is above 21,000, so not covered.
			// Karnataka PT: gross 38,709 is above 24,999.99, January: 200. Leave encashment is not
			// in the PT gross. Deductions 2,523; net 61,786 − 2,523 = 59,263.
			name: "statutory deductions on the wage lines",
			edit: func(in *Input, _ *Settings) { in.Payroll.PF, in.Payroll.ESI, in.Payroll.PTCode = true, true, "KA" },
			want: want{
				lines: with("LEAVE_ENCASHMENT=23077.00", "EPF=2323.00", "PT=200.00"),
				gross: rs(61786), deductions: rs(2523), net: rs(59263),
			},
		},
		{
			// LOP of 2 days: 18 of 31 days paid. Basic 30,000 × 18/31 = 17,419.35 → 17,419;
			// HRA and Special 15,000 × 18/31 = 8,709.68 → 8,710. Salary 34,839.
			name: "loss of pay in the final month",
			edit: func(in *Input, _ *Settings) { in.LOPTenths, in.EarnedLeave = 20, 0 },
			want: want{lines: []string{"BASIC=17419.00", "HRA=8710.00", "SPECIAL=8710.00"}, gross: rs(34839), net: rs(34839)},
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in, s := base(), DefaultSettings()
			c.edit(&in, &s)
			got, err := Compute(statutory.Defaults(), in, s)
			if err != nil {
				t.Fatalf("Compute: %v", err)
			}
			if lines := summary(got); !reflect.DeepEqual(lines, c.want.lines) {
				t.Errorf("lines\n got %v\nwant %v", lines, c.want.lines)
			}
			if got.Gross != c.want.gross || got.Deductions != c.want.deductions || got.Net != c.want.net || got.Receivable != c.want.receivable {
				t.Errorf("gross/deductions/net/receivable = %s/%s/%s/%s, want %s/%s/%s/%s",
					got.Gross, got.Deductions, got.Net, got.Receivable, c.want.gross, c.want.deductions, c.want.net, c.want.receivable)
			}
			if got.Net < 0 {
				t.Errorf("net %s is below zero", got.Net)
			}
		})
	}
}

func TestLineKinds(t *testing.T) {
	in, s := base(), DefaultSettings()
	in.Notice.Served, in.Notice.ReleasedEarly, in.TDS, in.Claims = 40, true, rs(100), rs(10)
	in.Loans = []Loan{{ID: "A1", Kind: payrun.LoanKindAdvance, Balance: rs(100000)}}
	got, err := Compute(statutory.Defaults(), in, s)
	if err != nil {
		t.Fatal(err)
	}
	want := map[string]struct {
		kind Kind
		wage bool
	}{
		"BASIC": {Earning, true}, "HRA": {Earning, true}, "SPECIAL": {Earning, true},
		"NOTICE_PAY":       {Earning, true},
		"LEAVE_ENCASHMENT": {Earning, false},
		"CLAIMS":           {Earning, false},
		"TDS":              {Deduction, false},
		"ADV":              {Recovery, false},
		"RECEIVABLE_LOAN":  {Info, false},
	}
	for _, l := range got.Lines {
		w, ok := want[l.Code]
		if !ok {
			t.Errorf("unexpected line %s", l.Code)
			continue
		}
		if l.Kind != w.kind || l.Wage != w.wage {
			t.Errorf("%s: kind %s wage %v, want %s %v", l.Code, l.Kind, l.Wage, w.kind, w.wage)
		}
		if l.Label == "" || l.Basis == "" {
			t.Errorf("%s: label %q basis %q must both be set", l.Code, l.Label, l.Basis)
		}
		if l.Code == "ADV" && l.Ref != "A1" {
			t.Errorf("ADV ref %q, want A1", l.Ref)
		}
	}
}

func TestDueDates(t *testing.T) {
	cases := []struct {
		name                         string
		lwd                          string
		accepted                     string
		trigger                      string
		calendar                     func(time.Time) bool
		settlement, gratuity, letter string
	}{
		{
			// Wed 20 Jan: Thu 21 (1), Fri 22 (2). Gratuity 20 Jan + 30 = 19 Feb; letters + 10 = 30 Jan.
			name: "weekdays", lwd: "2027-01-20", calendar: weekdays(),
			settlement: "2027-01-22", gratuity: "2027-02-19", letter: "2027-01-30",
		},
		{
			// Thu 21 is a holiday: Fri 22 (1), Mon 25 (2).
			name: "holiday", lwd: "2027-01-20", calendar: weekdays("2027-01-21"),
			settlement: "2027-01-25", gratuity: "2027-02-19", letter: "2027-01-30",
		},
		{
			// Fri 22 Jan: the weekend is skipped, Mon 25 (1), Tue 26 (2).
			name: "across a weekend", lwd: "2027-01-22", calendar: weekdays(),
			settlement: "2027-01-26", gratuity: "2027-02-21", letter: "2027-02-01",
		},
		{
			// Triggered by acceptance on Tue 1 Dec 2026: Wed 2 (1), Thu 3 (2). Gratuity and letters
			// still run from the LWD.
			name: "acceptance trigger", lwd: "2027-01-20", accepted: "2026-12-01", trigger: DueFromAcceptance, calendar: weekdays(),
			settlement: "2026-12-03", gratuity: "2027-02-19", letter: "2027-01-30",
		},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in, s := base(), DefaultSettings()
			in.LWD, in.WorkingDay = day(c.lwd), c.calendar
			if c.accepted != "" {
				in.AcceptedOn = day(c.accepted)
			}
			if c.trigger != "" {
				s.DueTrigger.Value = c.trigger
			}
			got, err := Compute(statutory.Defaults(), in, s)
			if err != nil {
				t.Fatal(err)
			}
			if got.Due.Settlement != day(c.settlement) || got.Due.Gratuity != day(c.gratuity) || got.Due.Letters != day(c.letter) {
				t.Errorf("due %s/%s/%s, want %s/%s/%s", got.Due.Settlement.Format(time.DateOnly), got.Due.Gratuity.Format(time.DateOnly),
					got.Due.Letters.Format(time.DateOnly), c.settlement, c.gratuity, c.letter)
			}
		})
	}
}

func TestInvalidInput(t *testing.T) {
	cases := []struct {
		name string
		edit func(*Input, *Settings)
	}{
		{"no calendar", func(in *Input, _ *Settings) { in.WorkingDay = nil }},
		{"a calendar without working days", func(in *Input, _ *Settings) { in.WorkingDay = func(time.Time) bool { return false } }},
		{"negative leave", func(in *Input, _ *Settings) { in.EarnedLeave = -1 }},
		{"statutory floor without the floor", func(in *Input, s *Settings) { s.EncashmentMode.Value = EncashStatutoryFloor }},
		{"negative served days", func(in *Input, _ *Settings) { in.Notice.Served = -1 }},
		{"in-lieu days without early release", func(in *Input, _ *Settings) { in.Notice.InLieuDays = 5 }},
		{"in-lieu days beyond the notice left", func(in *Input, _ *Settings) {
			in.Notice.Served, in.Notice.ReleasedEarly, in.Notice.InLieuDays = 40, true, 21
		}},
		{"LWD before joining", func(in *Input, _ *Settings) { in.Joined = day("2027-02-01") }},
		{"unknown separation type", func(in *Input, _ *Settings) { in.Type = "fired" }},
		{"no salary", func(in *Input, _ *Settings) { in.Salary = nil }},
		{"negative loan", func(in *Input, _ *Settings) { in.Loans = []Loan{{ID: "x", Kind: payrun.LoanKindLoan, Balance: -1}} }},
		{"negative TDS", func(in *Input, _ *Settings) { in.TDS = -1 }},
		{"acceptance trigger without the date", func(in *Input, s *Settings) { s.DueTrigger.Value = DueFromAcceptance }},
		{"zero divisor", func(_ *Input, s *Settings) { s.ShortfallDivisor.Value = 0 }},
		{"cap above 100%", func(_ *Input, s *Settings) { s.DeductionCapBP.Value = 10001 }},
		{"unknown encashment mode", func(_ *Input, s *Settings) { s.EncashmentMode.Value = "some" }},
		{"unknown notice recovery type", func(_ *Input, s *Settings) { s.NoticeRecoveryTypes.Value = []string{Resignation, "fired"} }},
		{"duplicate notice recovery type", func(_ *Input, s *Settings) {
			s.NoticeRecoveryTypes.Value = []string{Resignation, Absconding, Resignation}
		}},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in, s := base(), DefaultSettings()
			c.edit(&in, &s)
			if _, err := Compute(statutory.Defaults(), in, s); !errors.Is(err, ErrInput) {
				t.Errorf("err = %v, want ErrInput", err)
			}
		})
	}
}

// Every default carries its source, and the sources never claim compliance.
func TestDefaultSettingsHaveSources(t *testing.T) {
	v := reflect.ValueOf(DefaultSettings())
	for i := 0; i < v.NumField(); i++ {
		f := v.Field(i)
		src := f.FieldByName("Source")
		if !src.IsValid() {
			t.Errorf("%s has no Source", v.Type().Field(i).Name)
			continue
		}
		s := src.String()
		if s == "" {
			t.Errorf("%s has an empty Source", v.Type().Field(i).Name)
		}
		if !strings.Contains(strings.ToLower(s), "provisional") {
			t.Errorf("%s source %q does not say it is provisional", v.Type().Field(i).Name, s)
		}
	}
	s := DefaultSettings()
	if s.NoticeDaysProbation.Value != 30 || s.NoticeDaysConfirmed.Value != 60 || s.ShortfallDivisor.Value != 30 ||
		s.EncashmentDivisor.Value != 26 || s.EncashmentMode.Value != EncashWholeBalance || s.DeductionCapBP.Value != 5000 ||
		s.SettlementDueWorkingDays.Value != 2 || s.GratuityDueDays.Value != 30 || s.LettersDueDays.Value != 10 {
		t.Errorf("defaults differ from BR-EXT-001: %+v", s)
	}
}

// BR-GRT-001 Q4: a fifth year with 240 days actually worked (190 under a six-day week) in the 12
// months before exit completes five years. Joined 15 Oct 2022, LWD 20 Jan 2027: 51 months, 4 years
// 3 months, so strict five years refuses gratuity (the engine counts 4 years, 3 months dropped).
// When the rule applies the fifth year counts as completed for the amount too (research
// STATUTORY_RESEARCH_2026-12-14_GRATUITY_2.md, Q4 rationale: "a year once completed counts as one
// year"): 30,000 × 15 × 5 ÷ 26 = 86,538.46 → 86,538. Gross with it = 38,709 + 86,538 = 125,247.
func TestGratuityFifthYear(t *testing.T) {
	cases := []struct {
		name     string
		joined   string
		days     *int
		sixDay   bool
		off      bool
		lines    []string
		review   bool
		basisHas string
	}{
		{name: "240 days met, six-day week", joined: "2022-10-15", days: ptr(240), sixDay: true,
			lines: with("GRATUITY=86538.00"), basisHas: "240 days worked"},
		{name: "190 days met, five-day week", joined: "2022-10-15", days: ptr(190),
			lines: with("GRATUITY=86538.00"), basisHas: "190 days worked"},
		{name: "239 days not met, six-day week", joined: "2022-10-15", days: ptr(239), sixDay: true, lines: pay},
		{name: "189 days not met, five-day week", joined: "2022-10-15", days: ptr(189), lines: pay},
		// Attendance cannot show the days: strict five years (no gratuity), flagged for manual review,
		// the info line showing what would be payable if the days are confirmed.
		{name: "days unknown: manual review", joined: "2022-10-15", sixDay: true,
			lines: with("GRATUITY_REVIEW=86538.00"), review: true, basisHas: "attendance"},
		{name: "rule switched off", joined: "2022-10-15", days: ptr(300), sixDay: true, off: true, lines: pay},
		// 3 years 3 months: Q4 only completes a fifth year, so 300 days do not help, and no review.
		{name: "three years and 300 days", joined: "2023-10-15", days: ptr(300), sixDay: true, lines: pay},
		{name: "three years, days unknown", joined: "2023-10-15", lines: pay},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			in, s := base(), DefaultSettings()
			in.Joined, in.EarnedLeave, in.FifthYearDaysWorked, in.SixDayWeek = day(c.joined), 0, c.days, c.sixDay
			if c.off {
				s.FifthYearRule.Value = false
			}
			got, err := Compute(statutory.Defaults(), in, s)
			if err != nil {
				t.Fatal(err)
			}
			if lines := summary(got); !reflect.DeepEqual(lines, c.lines) {
				t.Errorf("lines\n got %v\nwant %v", lines, c.lines)
			}
			if got.GratuityManualReview != c.review || (c.review && got.GratuityReviewReason == "") {
				t.Errorf("manual review %v (%q), want %v", got.GratuityManualReview, got.GratuityReviewReason, c.review)
			}
			var gross Paise
			for _, l := range got.Lines {
				if l.Kind == Earning {
					gross += l.Amount
				}
				if (l.Code == "GRATUITY" || l.Code == "GRATUITY_REVIEW") && !strings.Contains(l.Basis, c.basisHas) {
					t.Errorf("%s basis %q lacks %q", l.Code, l.Basis, c.basisHas)
				}
			}
			if got.Gross != gross || got.Net != gross {
				t.Errorf("gross %s net %s, want %s", got.Gross, got.Net, gross)
			}
		})
	}
	s := DefaultSettings()
	if !s.FifthYearRule.Value || s.FifthYearDaysSixDay.Value != 240 || s.FifthYearDaysShorterWeek.Value != 190 {
		t.Errorf("Q4 defaults differ: %v %d %d", s.FifthYearRule.Value, s.FifthYearDaysSixDay.Value, s.FifthYearDaysShorterWeek.Value)
	}
}

// Gratuity is never set off against the notice shortfall, whatever the settings: a hard rule
// (BR-EXT-001; research EXIT_SETTLEMENT_RESEARCH_2026-12-15 section 4 and point 9.12; SS Code
// s.53(6) forfeiture only). Joined 1 Jan 2020: gratuity 121,154 (worked in TestCompute). No leave,
// no claims: the 40,000 shortfall has nothing it may be set off against, and stays receivable.
func TestGratuityNeverSetOff(t *testing.T) {
	if _, ok := reflect.TypeOf(Settings{}).FieldByName("SetOffAgainstGratuity"); ok {
		t.Fatal("Settings must not offer a set-off against gratuity")
	}
	for _, claims := range []bool{false, true} {
		for _, inside := range []bool{false, true} {
			for _, capBase := range []string{CapBaseCodeWages, CapBaseWageLines} {
				in, s := base(), DefaultSettings()
				in.Joined, in.EarnedLeave, in.Notice.Served, in.RecoveryConsent = day("2020-01-01"), 0, 40, true
				s.SetOffAgainstClaims.Value, s.ShortfallInsideCap.Value, s.CapBase.Value, s.StatutoryInsideCap.Value = claims, inside, capBase, inside
				got, err := Compute(statutory.Defaults(), in, s)
				if err != nil {
					t.Fatal(err)
				}
				want := with("GRATUITY=121154.00", "NOTICE_SHORTFALL=40000.00", "RECEIVABLE_NOTICE=40000.00")
				if lines := summary(got); !reflect.DeepEqual(lines, want) {
					t.Errorf("claims %v inside %v base %s: lines %v, want %v", claims, inside, capBase, lines, want)
				}
				if got.Net != rs(159863) || got.Deductions != 0 {
					t.Errorf("claims %v inside %v base %s: net %s deductions %s, want 159863.00 and 0", claims, inside, capBase, got.Net, got.Deductions)
				}
			}
		}
	}
}
