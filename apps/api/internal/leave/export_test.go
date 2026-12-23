package leave

import (
	"testing"
	"time"
)

// SetEncashToday pins the date the leave encashment window reads (Z-92c) for one test.
func SetEncashToday(t *testing.T, day string) {
	d, err := time.Parse(time.DateOnly, day)
	if err != nil {
		t.Fatal(err)
	}
	encashToday = func(time.Time) time.Time { return d }
	t.Cleanup(func() { encashToday = func(today time.Time) time.Time { return today } })
}
