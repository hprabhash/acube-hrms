package leave

import (
	"testing"
	"time"
)

// Z-30b (D-20 (1)): leave takes the credits valid at its start, the earliest to expire first; what is
// left after expiry is gone.
func TestCompOffAllocation(t *testing.T) {
	d := func(s string) time.Time { v, _ := time.Parse(time.DateOnly, s); return v }
	credits := []credit{{expires: d("2027-01-10"), left: 1}, {expires: d("2027-02-10"), left: 2}, {expires: d("2027-03-10"), left: 2}}
	uses := []use{
		{start: d("2027-01-05"), need: 2}, // the half day expiring first, then half of the next
		{start: d("2027-02-20"), need: 3}, // only the last credit is valid: it takes 2 and cannot cover the third half
	}
	got := allocate(credits, uses)
	if got[0].left != 0 || got[1].left != 1 || got[2].left != 0 {
		t.Fatalf("left: %+v", got)
	}
	if n := unused(got, d("2027-01-20")); n != 1 {
		t.Fatalf("unused on 20 Jan: %d, want 1 (the second credit's half day)", n)
	}
	if n := unused(got, d("2027-02-11")); n != 0 {
		t.Fatalf("unused after the second credit expires: %d", n)
	}
	if n := unused(allocate([]credit{{expires: d("2027-01-10"), left: 2}}, nil), d("2027-01-10")); n != 2 {
		t.Fatalf("a credit is still there on its expiry day: %d", n)
	}
}
