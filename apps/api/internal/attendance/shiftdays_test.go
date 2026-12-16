package attendance

import "testing"

func TestLateAfter(t *testing.T) {
	core := 11 * 60
	if (&dayShift{kind: "fixed", start: 9 * 60}).lateAfter(15) != 9*60+15 {
		t.Fatal("fixed: start + grace")
	}
	if (&dayShift{kind: "flexi", start: 8 * 60, coreStart: &core}).lateAfter(15) != 11*60+15 {
		t.Fatal("flexi: core start + grace")
	}
}

// The same rule as app.shift_crosses_window, with the database test's cases.
func TestCrossesWindow(t *testing.T) {
	m := func(h, mm int) int { return h*60 + mm }
	for i, c := range []struct {
		s, e, f, t int
		want       bool
	}{
		{m(18, 30), m(3, 30), m(19, 0), m(7, 0), true},
		{m(9, 0), m(18, 0), m(19, 0), m(7, 0), false},
		{m(9, 0), m(19, 30), m(20, 0), m(6, 0), false},
		{m(9, 0), m(20, 30), m(20, 0), m(6, 0), true},
		{m(5, 0), m(9, 0), m(21, 30), m(7, 0), true},
		{m(7, 0), m(19, 0), m(19, 0), m(7, 0), false},
	} {
		if got := crossesWindow(c.s, c.e, c.f, c.t); got != c.want {
			t.Errorf("case %d: got %v", i+1, got)
		}
	}
}
