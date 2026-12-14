//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// pr is amount × tenths / total, rounded to the rupee half up, as the run prorates.
func pr(amount, tenths, total int64) int64 {
	if tenths == total {
		return amount
	}
	return (amount*tenths + total*50) / (total * 100) * 100
}

// parts adds each component's amount over the parts, prorated per part.
func parts(total int64, ps ...struct {
	pay    map[string]int64
	tenths int64
}) map[string]int64 {
	out := map[string]int64{}
	for _, p := range ps {
		for code, v := range p.pay {
			out[code] += pr(v, p.tenths, total)
		}
	}
	return out
}

func part(pay map[string]int64, tenths int64) struct {
	pay    map[string]int64
	tenths int64
} {
	return struct {
		pay    map[string]int64
		tenths int64
	}{pay, tenths}
}

func sameItems(t *testing.T, what string, got, want map[string]int64) {
	t.Helper()
	if len(got) != len(want) {
		t.Fatalf("%s: items %v, want %v", what, got, want)
	}
	for code, v := range want {
		if got[code] != v {
			t.Fatalf("%s: items %v, want %v", what, got, want)
		}
	}
}

// PAY-004, PAY-005 (IMP-094): a revision taking effect in the middle of a month splits the
// month between the revisions, sharing the paid days (loss of pay included) by calendar days;
// a back-dated revision taking effect in the middle of an approved month is paid as arrears
// for its part, against the parts the month was paid from.
func TestMidMonthRevisions(t *testing.T) {
	k := newRunKit(t)

	// August in full on the first salary.
	aug := k.open("2026-08", "2026-08-31")
	k.compute(aug)
	k.approve(aug)
	old := salaryItems(t, k.ashaLine(aug))

	// An increment from 16 September, recorded before September is computed. Three days of
	// loss of pay: 27 paid days, shared 15 : 15, so 13.5 on each salary.
	rev2 := k.revise("2026-09-16", "1320000.00")
	sep := k.open("2026-09", "2026-09-30")
	apitest.Status(t, k.e.Do(http.MethodPut, k.path(sep)+"/loss-of-pay/"+asha, k.pay, map[string]any{"days": 3}), 200, "loss of pay")
	k.compute(sep)
	sepLine := k.ashaLine(sep)
	sameItems(t, "September", salaryItems(t, sepLine), parts(300, part(old, 135), part(rev2, 135)))
	if sepLine.PaidDays != 27 {
		t.Fatalf("September paid days %v, want 27", sepLine.PaidDays)
	}
	if a := k.arrears(sep); len(a) != 0 {
		t.Fatalf("a revision recorded before the month is computed is no arrears: %+v", a)
	}
	k.approve(sep)

	// A revision effective 21 August, recorded now: August is owed its last 11 days, and the
	// first half of September (now on this revision, not the first) its 13.5 days.
	revB := k.revise("2026-08-21", "1260000.00")
	// August's recorded part is lost (only a direct write could do this): the line is taken as
	// paid wholly from its own salary, never as paid nothing.
	// Each statement on its own: the deferred wholeness check would otherwise leave trigger
	// events pending when the table is altered back.
	for _, s := range []string{
		"ALTER TABLE payroll_run_line_salaries DISABLE TRIGGER payroll_run_line_salaries_guard",
		"ALTER TABLE payroll_run_line_salaries DISABLE TRIGGER payroll_run_line_salaries_whole",
		"DELETE FROM payroll_run_line_salaries WHERE run_id = '" + aug + "'",
		"ALTER TABLE payroll_run_line_salaries ENABLE TRIGGER payroll_run_line_salaries_whole",
		"ALTER TABLE payroll_run_line_salaries ENABLE TRIGGER payroll_run_line_salaries_guard",
	} {
		k.e.Exec(s)
	}
	oct := k.open("2026-10", "2026-10-31")
	k.compute(oct)
	sameItems(t, "October, all on the September increment", salaryItems(t, k.ashaLine(oct)), rev2)
	wantAug := total(parts(310, part(old, 200), part(revB, 110))) - total(old)
	wantSep := total(parts(300, part(revB, 135), part(rev2, 135))) - total(parts(300, part(old, 135), part(rev2, 135)))
	if wantAug <= 0 || wantSep <= 0 {
		t.Fatalf("the revision should raise pay: %d, %d", wantAug, wantSep)
	}
	a := k.arrears(oct)
	if len(a) != 1 || a[0].EffectiveFrom != "2026-08-21" || len(a[0].Months) != 2 ||
		a[0].Months[0].Period != "2026-08" || money(t, a[0].Months[0].Value) != wantAug ||
		a[0].Months[1].Period != "2026-09" || money(t, a[0].Months[1].Value) != wantSep {
		t.Fatalf("October's arrears %+v, want August %d and September %d paise", a, wantAug, wantSep)
	}
	k.approve(oct)

	// Nothing more is owed afterwards.
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	if a := k.arrears(nov); len(a) != 0 {
		t.Fatalf("November owes nothing more: %+v", a)
	}
}
