package claimplan

import (
	"testing"
	"time"
)

// Z-26g (owner decision D-18 (8)): a journey block runs in whole calendar years from its first year.
func TestJourneyBlockSpan(t *testing.T) {
	b := Block{Journeys: 2, Years: 4, First: 2026}
	day := func(s string) time.Time { d, _ := time.Parse("2006-01-02", s); return d }
	for _, c := range []struct {
		on       string
		from, to int
	}{
		{"2026-01-01", 2026, 2029}, {"2029-12-31", 2026, 2029}, {"2030-01-01", 2030, 2033}, {"2025-12-31", 2022, 2025}, {"2018-06-01", 2018, 2021},
	} {
		if f, l := b.Span(day(c.on)); f != c.from || l != c.to {
			t.Errorf("%s: %d-%d, want %d-%d", c.on, f, l, c.from, c.to)
		}
	}
	if err := (Block{Journeys: 2, Years: 4, First: 2026}).Check(2); err == nil {
		t.Fatal("a third journey in the block was allowed")
	}
	if err := (Block{Journeys: 2, Years: 4, First: 2026}).Check(1); err != nil {
		t.Fatalf("a second journey: %v", err)
	}
}
