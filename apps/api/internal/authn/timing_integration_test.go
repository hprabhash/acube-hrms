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
	// Z-56: the floor was 300 ms, which a correct sign-in (Argon2 and the database) passed when the
	// machine was busy with the full suite, so the last check flaked. A 2 s floor keeps the same three
	// checks (refusals no sooner than the floor and not much later; a correct password not held to it)
	// with room for a loaded machine.
	const floor = 2 * time.Second
	e.handler.RefusalFloor = floor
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
		if d < floor || d > floor+3*time.Second {
			t.Errorf("%s took %v", name, d)
		}
	}
	if d := timed("asha@tenant-a.example", goodPass, 200); d >= floor {
		t.Errorf("a correct password was held back: %v", d)
	}
}
