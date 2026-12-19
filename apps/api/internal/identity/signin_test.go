package identity

import (
	"errors"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
)

var cheap = password.Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1}

func testService(t *testing.T) *Service {
	t.Helper()
	s, err := New("test1", make([]byte, 32), time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func account(t *testing.T, pw string) *PasswordAccount {
	t.Helper()
	h, err := cheap.Hash(pw)
	if err != nil {
		t.Fatal(err)
	}
	return &PasswordAccount{UserID: "00000000-0000-7000-8000-0000000000a1", Status: "active", PasswordHash: h, SetEpoch: 7}
}

// A correct password for an active, unlocked account yields a sign-in assertion bound to the
// account and its credential version (TENANT_CONTEXT_DESIGN §9; ADR-007 amendment 1).
func TestACorrectPasswordSignsASignInAssertion(t *testing.T) {
	s := testService(t)
	a, rehash, err := s.SignInWithPassword(account(t, "Correct-Horse-9"), "Correct-Horse-9", cheap)
	if err != nil || rehash != nil {
		t.Fatalf("SignInWithPassword = %v, %v", rehash, err)
	}
	if a.Sub != "00000000-0000-7000-8000-0000000000a1" || a.AMR != AMRPassword || a.CV != "7" ||
		a.Purpose != PurposeSignIn || a.Ctx != "-" || len(a.MAC) != 32 {
		t.Fatalf("assertion %+v", a)
	}
}

// Every refusal is the same ErrInvalid, so the handler cannot leak which check failed.
func TestEveryRefusalIsTheSameError(t *testing.T) {
	s := testService(t)
	past, future := time.Now().Add(-time.Minute), time.Now().Add(time.Hour)
	disabled := account(t, "Correct-Horse-9")
	disabled.Status = "disabled"
	invited := account(t, "Correct-Horse-9")
	invited.Status = "invited"
	locked := account(t, "Correct-Horse-9")
	locked.LockedUntil = &future
	noCredential := account(t, "Correct-Horse-9")
	noCredential.PasswordHash = ""
	malformed := account(t, "Correct-Horse-9")
	malformed.PasswordHash = "$argon2id$v=19$m=1,t=1,p=1$xx$yy"
	badUser := account(t, "Correct-Horse-9")
	badUser.UserID = "00000000-0000-7000-8000-0000000000A1"
	for name, c := range map[string]struct {
		acct *PasswordAccount
		pw   string
	}{
		"wrong password":    {account(t, "Correct-Horse-9"), "Correct-Horse-8"},
		"unknown account":   {nil, "Correct-Horse-9"},
		"disabled account":  {disabled, "Correct-Horse-9"},
		"invited account":   {invited, "Correct-Horse-9"},
		"locked account":    {locked, "Correct-Horse-9"},
		"no password set":   {noCredential, "Correct-Horse-9"},
		"malformed hash":    {malformed, "Correct-Horse-9"},
		"bad subject":       {badUser, "Correct-Horse-9"},
		"overlong password": {account(t, "Correct-Horse-9"), string(make([]byte, 200))},
	} {
		if _, _, err := s.SignInWithPassword(c.acct, c.pw, cheap); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: err = %v, want ErrInvalid", name, err)
		}
	}
	expired := account(t, "Correct-Horse-9")
	expired.LockedUntil = &past
	if _, _, err := s.SignInWithPassword(expired, "Correct-Horse-9", cheap); err != nil {
		t.Fatalf("an expired lock still refused: %v", err)
	}
}

// A malformed stored hash is reported distinctly to the caller's log (by type), never to the user.
func TestAMalformedHashIsVisibleToLogsOnly(t *testing.T) {
	s := testService(t)
	acct := account(t, "Correct-Horse-9")
	acct.PasswordHash = "not a hash"
	_, _, err := s.SignInWithPassword(acct, "Correct-Horse-9", cheap)
	if !errors.Is(err, ErrInvalid) || !errors.Is(err, password.ErrMalformed) {
		t.Fatalf("err = %v", err)
	}
}

// A weaker stored hash still signs in, and comes with a rehash proof (owner, IMP-047 addendum;
// KL-46): a second assertion for the same account and credential version, usable only to store
// the stronger hash (ctx "rehash"; no sign-in accepts it), never the sign-in one.
func TestAWeakerHashAsksForARehash(t *testing.T) {
	s := testService(t)
	a, rehash, err := s.SignInWithPassword(account(t, "Correct-Horse-9"), "Correct-Horse-9",
		password.Params{MemoryKiB: 2048, Iterations: 1, Parallelism: 1})
	if err != nil || rehash == nil {
		t.Fatalf("rehash %v, err %v", rehash, err)
	}
	if rehash.Sub != a.Sub || rehash.AMR != AMRPassword || rehash.CV != "7" || rehash.Purpose != PurposeSignIn ||
		rehash.Ctx != "rehash" || rehash.AID == a.AID || a.Ctx != "-" {
		t.Fatalf("rehash proof %+v, sign-in %+v", rehash, a)
	}
	// A wrong password never gets one.
	if _, r, err := s.SignInWithPassword(account(t, "Correct-Horse-9"), "Wrong-Horse-9",
		password.Params{MemoryKiB: 2048, Iterations: 1, Parallelism: 1}); err == nil || r != nil {
		t.Fatalf("wrong password: %v %v", r, err)
	}
}

// Only a password sign-in may carry the rehash context.
func TestTheRehashContextIsForPasswordsOnly(t *testing.T) {
	if _, err := newPrincipal("00000000-0000-7000-8000-0000000000a1", AMRGoogle, "1", PurposeSignIn, "rehash"); err == nil {
		t.Fatal("a Google sign-in with the rehash context")
	}
	if _, err := newPrincipal("00000000-0000-7000-8000-0000000000a1", AMRPassword, "1", PurposeSignIn, "other"); err == nil {
		t.Fatal("an unknown context")
	}
}

// The unknown-account and refused paths do the work of a real verification, so response time
// does not reveal whether an account exists or why it was refused.
func TestRefusalsCostAVerification(t *testing.T) {
	s := testService(t)
	p := password.Params{MemoryKiB: 16 * 1024, Iterations: 2, Parallelism: 1}
	h, _ := p.Hash("Correct-Horse-9")
	real := &PasswordAccount{UserID: "00000000-0000-7000-8000-0000000000a1", Status: "active", PasswordHash: h, SetEpoch: 1}
	future := time.Now().Add(time.Hour)
	locked := *real
	locked.LockedUntil = &future
	disabled := *real
	disabled.Status = "disabled"
	// Best of interleaved runs: the baseline and the candidate are timed alternately, so load
	// from parallel test packages affects both alike. A skipped verification is orders of
	// magnitude faster and still fails the bound.
	timed := func(f func()) time.Duration { st := time.Now(); f(); return time.Since(st) }
	wrong := func() { _, _, _ = s.SignInWithPassword(real, "Wrong-Horse-9", p) }
	for name, acct := range map[string]*PasswordAccount{"unknown": nil, "locked": &locked, "disabled": &disabled} {
		base, d := time.Hour, time.Hour
		for i := 0; i < 7; i++ {
			base = min(base, timed(wrong))
			d = min(d, timed(func() { _, _, _ = s.SignInWithPassword(acct, "Wrong-Horse-9", p) }))
		}
		if d < base/2 || d > base*2 {
			t.Errorf("%s: %s versus a wrong password's %s", name, d, base)
		}
	}
}
