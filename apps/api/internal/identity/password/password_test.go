package password

import (
	"errors"
	"strings"
	"testing"
	"time"
)

// Small parameters keep the unit tests fast; Default is checked separately.
var fast = Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1}

func TestAHashVerifiesOnlyItsOwnPassword(t *testing.T) {
	h, err := fast.Hash("correct horse battery")
	if err != nil {
		t.Fatal(err)
	}
	if !strings.HasPrefix(h, "$argon2id$v=19$m=1024,t=1,p=1$") {
		t.Fatalf("not a PHC Argon2id string: %s", h)
	}
	ok, rehash, err := Verify(h, "correct horse battery", fast)
	if err != nil || !ok || rehash {
		t.Fatalf("Verify = %v, %v, %v", ok, rehash, err)
	}
	for _, wrong := range []string{"correct horse batterY", "", "correct horse battery "} {
		if ok, _, err := Verify(h, wrong, fast); err != nil || ok {
			t.Fatalf("Verify(%q) = %v, %v", wrong, ok, err)
		}
	}
}

func TestEachHashHasItsOwnSalt(t *testing.T) {
	a, _ := fast.Hash("same password here")
	b, _ := fast.Hash("same password here")
	if a == b {
		t.Fatal("two hashes of one password are equal: the salt is not random")
	}
}

// Parameters are stored with each hash (ADR-007): an older, weaker hash still verifies and is
// reported for rehashing; a stronger one is not downgraded.
func TestWeakerParametersAskForARehash(t *testing.T) {
	old, _ := fast.Hash("an older password")
	stronger := Params{MemoryKiB: 2048, Iterations: 2, Parallelism: 1}
	ok, rehash, err := Verify(old, "an older password", stronger)
	if err != nil || !ok || !rehash {
		t.Fatalf("Verify = %v, %v, %v", ok, rehash, err)
	}
	for name, want := range map[string]Params{
		"memory only":      {MemoryKiB: 2048, Iterations: 1, Parallelism: 1},
		"iterations only":  {MemoryKiB: 1024, Iterations: 2, Parallelism: 1},
		"parallelism only": {MemoryKiB: 1024, Iterations: 1, Parallelism: 2},
	} {
		if _, rehash, _ := Verify(old, "an older password", want); !rehash {
			t.Errorf("%s: a weaker hash was not marked for rehash", name)
		}
	}
	newer, _ := stronger.Hash("a newer password")
	if _, rehash, _ := Verify(newer, "a newer password", fast); rehash {
		t.Fatal("a stronger hash was marked for rehash under weaker parameters")
	}
}

// The fixture hashes in the database tests use this exact form; they must parse.
func TestStoredHashesAreParsedStrictly(t *testing.T) {
	for name, h := range map[string]string{
		"argon2i":          "$argon2i$v=19$m=1024,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"version":          "$argon2id$v=16$m=1024,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"bad base64":       "$argon2id$v=19$m=1024,t=1,p=1$!!!$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"short salt":       "$argon2id$v=19$m=1024,t=1,p=1$c2FsdA$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"huge memory":      "$argon2id$v=19$m=99999999,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"huge iterations":  "$argon2id$v=19$m=1024,t=1000,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"zero parallelism": "$argon2id$v=19$m=1024,t=1,p=0$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"leading zero":     "$argon2id$v=19$m=01024,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"plus sign":        "$argon2id$v=19$m=+1024,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"trailing text":    "$argon2id$v=19$m=1024,t=1,p=1junk$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx",
		"extra field":      "$argon2id$v=19$m=1024,t=1,p=1$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx$x",
		"empty":            "",
	} {
		if _, _, err := Verify(h, "anything at all", fast); !errors.Is(err, ErrMalformed) {
			t.Errorf("%s: Verify err = %v, want ErrMalformed", name, err)
		}
	}
	fixture := "$argon2id$v=19$m=65536,t=3,p=4$c2FsdHNhbHRzYWx0$aGFzaGhhc2hoYXNoaGFzaGhhc2gx"
	if ok, _, err := Verify(fixture, "not the fixture's password", fast); err != nil || ok {
		t.Fatalf("the database fixture form: %v, %v", ok, err)
	}
}

func TestOverlongPasswordsAreRefusedBeforeHashing(t *testing.T) {
	long := strings.Repeat("a", MaxLength+1)
	if _, err := fast.Hash(long); !errors.Is(err, ErrTooLong) {
		t.Fatalf("Hash err = %v", err)
	}
	h, _ := fast.Hash("short enough password")
	if ok, _, err := Verify(h, long, fast); ok || err != nil {
		t.Fatalf("Verify = %v, %v", ok, err)
	}
}

// An unknown account costs the same work as a known one, so timing does not reveal which
// accounts exist (ADR-007; SECURITY_CONTROLS).
func TestTheDummyVerificationDoesTheSameWork(t *testing.T) {
	p := Params{MemoryKiB: 16 * 1024, Iterations: 2, Parallelism: 1}
	h, _ := p.Hash("a real password value")
	measure := func(f func()) time.Duration {
		best := time.Hour
		for i := 0; i < 5; i++ {
			s := time.Now()
			f()
			if d := time.Since(s); d < best {
				best = d
			}
		}
		return best
	}
	real := measure(func() { _, _, _ = Verify(h, "wrong password value", p) })
	dummy := measure(func() { VerifyDummy("wrong password value", p) })
	if dummy < real/2 || dummy > real*2 {
		t.Fatalf("dummy %s versus real %s: not comparable work", dummy, real)
	}
}

func TestDefaultParameters(t *testing.T) {
	// RFC 9106 section 4, second recommended option (a DEFAULT until production hardware is
	// measured; ADR-007 asks for about 100 ms there).
	if Default != (Params{MemoryKiB: 64 * 1024, Iterations: 3, Parallelism: 4}) {
		t.Fatalf("Default = %+v", Default)
	}
}

// BR-SEC-001 (owner-approved): at least 12 characters, 3 of 4 character classes, not the email.
func TestThePasswordPolicy(t *testing.T) {
	for pw, want := range map[string]error{
		"Abcdefghij1!":             nil,
		"abcdefghij12":             ErrTooWeak, // two classes
		"abcdefghiJ12":             nil,        // three classes
		"Abc1!":                    ErrTooShort,
		"Ab1!Ab1!Ab1":              ErrTooShort, // 11
		"asha@tenant-a.example":    ErrIsEmail,
		"ASHA@Tenant-A.example":    ErrIsEmail,
		strings.Repeat("Ab1!", 33): ErrTooLong, // 132
		"Pässwörd-ünd-1":           nil,        // non-ASCII letters count as letters
		"           Ab1":           nil,        // spaces are symbols; length counts characters
		"ééééééééééé1":             ErrTooWeak,
		"日本語のパスワードです12":            ErrTooWeak, // letters (no case) and digits: two classes
	} {
		if got := Check(pw, "asha@tenant-a.example"); !errors.Is(got, want) && !(got == nil && want == nil) {
			t.Errorf("Check(%q) = %v, want %v", pw, got, want)
		}
	}
}
