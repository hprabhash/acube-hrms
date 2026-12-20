//go:build integration

package payroll_test

import (
	"regexp"
	"strings"
	"testing"
)

// recovery is a line's SAL_REC item, in paise, and its name; ok is false when it has none.
func recovery(t *testing.T, l runLine) (v int64, name string, ok bool) {
	t.Helper()
	for _, i := range l.Items {
		if i.Code == "SAL_REC" {
			if i.Kind != "earning" {
				t.Fatalf("SAL_REC is a %s, want an earning", i.Kind)
			}
			return signedMoney(t, i.Value), i.Name, true
		}
	}
	return 0, "", false
}

var leftToRecover = regexp.MustCompile(`^Excess salary recovered for Oct 2026 \(₹([\d,]+(?:\.\d\d)?) left\)$`)

// left is what a capped recovery's name says is left to recover, in paise.
func left(t *testing.T, name string) int64 {
	t.Helper()
	m := leftToRecover.FindStringSubmatch(name)
	if m == nil {
		t.Fatalf("recovery %q does not say what is left", name)
	}
	s := strings.ReplaceAll(m[1], ",", "")
	if !strings.Contains(s, ".") {
		s += ".00"
	}
	return money(t, s)
}

// PAY-005 (Z-23c; owner decision D-16 (3)): a revision recorded after October was paid lowers
// October's pay. November recovers the excess as its own payslip line, at most half its net pay, and
// says what is left; December recovers more, knowing what November recovered; the arrears list shows
// the recoveries below zero.
func TestBackDatedDecreaseRecovered(t *testing.T) {
	k := newRunKit(t)
	oct := k.open("2026-10", "2026-10-31")
	k.compute(oct)
	k.approve(oct)
	paid := total(salaryItems(t, k.ashaLine(oct)))

	// ₹12,00,000 a year cut to ₹1,20,000 from 1 October: October was paid about ₹90,000 too much.
	due := total(k.revise("2026-10-01", "120000.00"))
	excess := paid - due
	if excess <= 0 {
		t.Fatalf("October paid %d, due %d: no excess", paid, due)
	}

	nov := k.open("2026-11", "2026-11-30")
	k.compute(nov)
	line := k.ashaLine(nov)
	v1, name, ok := recovery(t, line)
	if !ok || v1 >= 0 {
		t.Fatalf("November recovers nothing (%v %q)", v1, name)
	}
	if net := money(t, line.Net); -v1 > net {
		t.Fatalf("November recovered %d, more than the %d net left", -v1, net)
	}
	if got := left(t, name); got != excess+v1 {
		t.Fatalf("November says %d is left, want %d", got, excess+v1)
	}
	a := k.arrears(nov)
	if len(a) != 1 || len(a[0].Months) != 1 || a[0].Months[0].Period != "2026-10" || money(t, strings.TrimPrefix(a[0].Months[0].Value, "-")) != -v1 ||
		!strings.HasPrefix(a[0].Months[0].Value, "-") {
		t.Fatalf("November's arrears %+v, want October's recovery of %d", a, -v1)
	}
	k.approve(nov)

	dec := k.open("2026-12", "2026-12-31")
	k.compute(dec)
	v2, name, ok := recovery(t, k.ashaLine(dec))
	if !ok || v2 >= 0 {
		t.Fatalf("December recovers nothing more (%v %q)", v2, name)
	}
	if got := left(t, name); got != excess+v1+v2 {
		t.Fatalf("December says %d is left, want %d: what November recovered is carried forward", got, excess+v1+v2)
	}
}
