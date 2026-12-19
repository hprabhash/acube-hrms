//go:build integration

package authn

import (
	"testing"
	"time"
)

// KL-47 (Z-04): an existing account's failed sign-in does one more database write than an unknown
// identifier's. Every refused password sign-in now answers no sooner than the refusal floor after
// the request began, so both take the same time; a correct password is not held back.
func TestRefusedSignInsTakeTheSameTime(t *testing.T) {
	e := newEnv(t)
	e.handler.RefusalFloor = 300 * time.Millisecond
	timed := func(id, pw string, want int) time.Duration {
		t.Helper()
		start := time.Now()
		if w := e.signIn(id, pw); w.Code != want {
			t.Fatalf("%s: %d", id, w.Code)
		}
		return time.Since(start)
	}
	for name, d := range map[string]time.Duration{
		"unknown identifier": timed("nobody@tenant-a.example", "Wrong-Horse-Battery-9", 401),
		"wrong password":     timed("asha@tenant-a.example", "Wrong-Horse-Battery-9", 401),
	} {
		if d < 300*time.Millisecond || d > 1500*time.Millisecond {
			t.Errorf("%s took %v", name, d)
		}
	}
	if d := timed("asha@tenant-a.example", goodPass, 200); d >= 300*time.Millisecond {
		t.Errorf("a correct password was held back: %v", d)
	}
}
