//go:build integration

package payroll_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

type salaryPart struct {
	From, To string
	PaidDays float64
	Value    *string
}

// PAY-005 (Z-23e; owner decision D-16 (5)): a month with a mid-month revision shows both parts, with
// their dates, paid days and salary; the parts add up to the salary paid. A month with one revision
// has one part.
func TestMidMonthRevisionPartsShown(t *testing.T) {
	k := newRunKit(t)
	parts := func(run string) []salaryPart {
		t.Helper()
		lines := apitest.JSON[list[runLine]](t, k.e.Do(http.MethodGet, k.path(run)+"/lines", k.fin, nil), 200).Data
		return apitest.JSON[struct{ SalaryParts []salaryPart }](t, k.e.Do(http.MethodGet, k.path(run)+"/lines/"+findLine(t, lines, "ATS-000001").ID, k.fin, nil), 200).SalaryParts
	}
	oct := k.open("2026-10", "2026-10-31")
	k.compute(oct)
	if p := parts(oct); len(p) != 1 || p[0].From != "2026-10-01" || p[0].To != "2026-10-31" || p[0].PaidDays != 31 || p[0].Value == nil ||
		money(t, *p[0].Value) != total(salaryItems(t, k.ashaLine(oct))) {
		t.Fatalf("October's parts %+v, want the whole month", p)
	}
	k.approve(oct)

	k.revise("2026-11-16", "1320000.00")
	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	p := parts(nov)
	if len(p) != 2 || p[0].From != "2026-11-01" || p[0].To != "2026-11-15" || p[0].PaidDays != 15 ||
		p[1].From != "2026-11-16" || p[1].To != "2026-11-30" || p[1].PaidDays != 15 || p[0].Value == nil || p[1].Value == nil {
		t.Fatalf("November's parts %+v, want 1 to 15 and 16 to 30 November", p)
	}
	if sum := money(t, *p[0].Value) + money(t, *p[1].Value); sum != total(salaryItems(t, k.ashaLine(nov))) {
		t.Fatalf("the parts add up to %d, want the salary paid %d", sum, total(salaryItems(t, k.ashaLine(nov))))
	}
	if money(t, *p[1].Value) <= money(t, *p[0].Value) {
		t.Fatalf("the increment's half %s is not above the old half %s", *p[1].Value, *p[0].Value)
	}
}
