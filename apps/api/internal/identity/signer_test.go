package identity

import (
	"bytes"
	"encoding/hex"
	"errors"
	"strings"
	"testing"
	"time"
)

const (
	userA     = "00000000-0000-7000-8000-0000000000a1"
	sessionID = "00000000-0000-7000-8000-0000000000a6"
	hex64     = "03714cab1244d5cd101e4e5bbb3411984a72711947c494e8e00c1276a7ece4f8"
)

func vectorService(t *testing.T) *Service {
	t.Helper()
	s, err := New("vec1", bytes.Repeat([]byte{0x11}, 32), 60*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	s.now = func() time.Time { return time.Unix(1800000000, 0) }
	// After the version and variant bits: 00000000-0000-4000-8000-000000000001.
	s.rand = bytes.NewReader([]byte{0, 0, 0, 0, 0, 0, 0x40, 0, 0x80, 0, 0, 0, 0, 0, 0, 1})
	return s
}

// Shared with db/tests/08_assertions.sql ("MAC test vector").
func TestMACMatchesTheSQLTestVector(t *testing.T) {
	p, err := newPrincipal(userA, AMRPassword, "7", PurposeSignIn, "-")
	if err != nil {
		t.Fatal(err)
	}
	a, err := vectorService(t).sign(p)
	if err != nil {
		t.Fatal(err)
	}
	if a.AID != "00000000-0000-4000-8000-000000000001" || a.Kid != "vec1" || a.Aud != "acube-db" || a.V != 1 ||
		a.Iat != 1800000000 || a.Exp != 1800000060 || a.Sub != userA || a.CV != "7" {
		t.Fatalf("claims %+v", a)
	}
	if got := hex.EncodeToString(a.MAC); got != "ddacefc1e2e85757152ccf97353cbc78fa94df1dcd0b1d7e86dfc0038cc6bbd9" {
		t.Fatalf("MAC %s does not match the SQL test vector", got)
	}
}

// Shared with db/tests/08_assertions.sql ("link_google ctx test vector").
func TestGoogleContextMatchesTheSQLTestVector(t *testing.T) {
	if got := GoogleCtx("https://accounts.google.com", "google-subject-a"); got != hex64 {
		t.Fatalf("GoogleCtx = %s", got)
	}
	// Lengths are in bytes, like SQL octet_length: computed independently in
	// Python and with app.google_ctx on PostgreSQL 19.
	if got := GoogleCtx("https://accounts.google.com", "sübject-ä-名前"); got != "81c858f4981bba91d7343595a3e293fabf11b2b7c0b5eb7efcb3f88353685a9e" {
		t.Fatalf("non-ASCII GoogleCtx = %s", got)
	}
	if got := GoogleCtx("https://ïssuer.example/名", "sub"); got != "fd3655d227471a7fbbb64d067960a5e77a1f1b8179abcc4e4dc252c6b2cd4506" {
		t.Fatalf("non-ASCII issuer GoogleCtx = %s", got)
	}
	if GoogleCtx("ab", "c") == GoogleCtx("a", "bc") {
		t.Fatal("the encoding must be unambiguous")
	}
}

func TestEveryClaimIsCoveredByTheMAC(t *testing.T) {
	base := func() Assertion {
		p, _ := newPrincipal(userA, AMRPassword, "7", PurposeSignIn, "-")
		a, err := vectorService(t).sign(p)
		if err != nil {
			t.Fatal(err)
		}
		return a
	}
	want := base().MAC
	key := bytes.Repeat([]byte{0x11}, 32)
	for name, alter := range map[string]func(*Assertion){
		"kid": func(a *Assertion) { a.Kid = "vec2" }, "aid": func(a *Assertion) { a.AID = "00000000-0000-4000-8000-000000000002" },
		"sub": func(a *Assertion) { a.Sub = "00000000-0000-7000-8000-0000000000b1" }, "amr": func(a *Assertion) { a.AMR = "google" },
		"cv": func(a *Assertion) { a.CV = "8" }, "purpose": func(a *Assertion) { a.Purpose = "reauth" },
		"ctx": func(a *Assertion) { a.Ctx = "x" }, "iat": func(a *Assertion) { a.Iat++ }, "exp": func(a *Assertion) { a.Exp++ },
	} {
		a := base()
		alter(&a)
		if bytes.Equal(mac(key, a), want) {
			t.Errorf("changing %s does not change the MAC", name)
		}
	}
}

func TestAssertionIDsAreFreshAndRandom(t *testing.T) {
	s, err := New("k1", bytes.Repeat([]byte{0x22}, 32), 30*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	seen := map[string]bool{}
	for i := 0; i < 200; i++ {
		p, _ := newPrincipal(userA, AMRPassword, "1", PurposeSignIn, "-")
		a, err := s.sign(p)
		if err != nil {
			t.Fatal(err)
		}
		if seen[a.AID] || a.AID[14] != '4' || !strings.ContainsRune("89ab", rune(a.AID[19])) {
			t.Fatalf("assertion ID %s repeated or not a random UUID", a.AID)
		}
		seen[a.AID] = true
		if a.Exp-a.Iat != 30 {
			t.Fatalf("lifetime %d, want 30", a.Exp-a.Iat)
		}
	}
	s.rand = bytes.NewReader(nil) // an exhausted random source must fail closed
	p, _ := newPrincipal(userA, AMRPassword, "1", PurposeSignIn, "-")
	if _, err := s.sign(p); err == nil {
		t.Fatal("signing without randomness must fail")
	}
}

func TestServiceKeepsItsOwnCopyOfTheKey(t *testing.T) {
	key := bytes.Repeat([]byte{0x11}, 32)
	s, err := New("vec1", key, 60*time.Second)
	if err != nil {
		t.Fatal(err)
	}
	for i := range key {
		key[i] = 0 // the caller wipes or reuses its buffer
	}
	s.now = func() time.Time { return time.Unix(1800000000, 0) }
	s.rand = bytes.NewReader([]byte{0, 0, 0, 0, 0, 0, 0x40, 0, 0x80, 0, 0, 0, 0, 0, 0, 1})
	p, _ := newPrincipal(userA, AMRPassword, "7", PurposeSignIn, "-")
	a, err := s.sign(p)
	if err != nil {
		t.Fatal(err)
	}
	if hex.EncodeToString(a.MAC) != "ddacefc1e2e85757152ccf97353cbc78fa94df1dcd0b1d7e86dfc0038cc6bbd9" {
		t.Fatal("the service signs with the caller's buffer, not its own copy")
	}
}

func TestServiceRefusesUnsafeSetup(t *testing.T) {
	for name, c := range map[string]struct {
		kid  string
		key  []byte
		life time.Duration
	}{
		"short key":     {"k", bytes.Repeat([]byte{1}, 31), time.Minute},
		"no kid":        {"", bytes.Repeat([]byte{1}, 32), time.Minute},
		"kid with |":    {"a|b", bytes.Repeat([]byte{1}, 32), time.Minute},
		"uppercase kid": {"Key1", bytes.Repeat([]byte{1}, 32), time.Minute},
		"long kid":      {strings.Repeat("k", 33), bytes.Repeat([]byte{1}, 32), time.Minute},
		"no lifetime":   {"k", bytes.Repeat([]byte{1}, 32), 0},
		"sub-second":    {"k", bytes.Repeat([]byte{1}, 32), 500 * time.Millisecond},
	} {
		if _, err := New(c.kid, c.key, c.life); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: New = %v, want ErrInvalid", name, err)
		}
	}
	s, _ := New("k", bytes.Repeat([]byte{1}, 32), time.Minute)
	if _, err := s.sign(principal{}); !errors.Is(err, ErrInvalid) {
		t.Fatal("the zero principal must never be signed")
	}
}

func TestPrincipalsFollowThePurposeTable(t *testing.T) {
	good := []struct{ amr, cv, purpose, ctx string }{
		{AMRPassword, "3", PurposeSignIn, "-"},
		{AMRGoogle, "3", PurposeSignIn, "-"},
		{AMRTOTP, "4", PurposeTwoStep, sessionID + ":59999999"},
		{AMRGoogle, "-", PurposeLinkGoogle, hex64},
		{AMRTOTP, "-", PurposeTOTPEnrol, hex64 + ":12"},
		{AMRPassword, "-", PurposePlatformSignIn, "-"},
		{AMRTOTP, "-", PurposePlatformTwoStep, sessionID + ":12"},
		{AMRTOTP, "-", PurposePlatformTOTPEnrol, hex64 + ":12"},
		{AMRPassword, "9", PurposeReauth, sessionID},
		{AMRTOTP, "9", PurposeReauth, sessionID + ":12"},
	}
	for _, c := range good {
		if _, err := newPrincipal(userA, c.amr, c.cv, c.purpose, c.ctx); err != nil {
			t.Errorf("%+v refused: %v", c, err)
		}
	}
	bad := []struct{ name, sub, amr, cv, purpose, ctx string }{
		{"totp sign-in", userA, AMRTOTP, "1", PurposeSignIn, "-"},
		{"password two-step", userA, AMRPassword, "1", PurposeTwoStep, sessionID + ":1"},
		{"google platform", userA, AMRGoogle, "-", PurposePlatformSignIn, "-"},
		{"unknown purpose", userA, AMRPassword, "1", "admin", "-"},
		{"sign-in without cv", userA, AMRPassword, "-", PurposeSignIn, "-"},
		{"reauth without cv", userA, AMRPassword, "-", PurposeReauth, sessionID},
		{"two-step without cv", userA, AMRTOTP, "-", PurposeTwoStep, sessionID + ":1"},
		{"cv not digits", userA, AMRPassword, "1a", PurposeSignIn, "-"},
		{"sign-in with ctx", userA, AMRPassword, "1", PurposeSignIn, sessionID},
		{"two-step without step", userA, AMRTOTP, "1", PurposeTwoStep, sessionID},
		{"totp reauth without step", userA, AMRTOTP, "1", PurposeReauth, sessionID},
		{"password reauth with step", userA, AMRPassword, "1", PurposeReauth, sessionID + ":1"},
		{"uppercase uuid ctx", userA, AMRPassword, "1", PurposeReauth, strings.ToUpper(sessionID)},
		{"short google ctx", userA, AMRGoogle, "-", PurposeLinkGoogle, hex64[:62]},
		{"pipe in ctx", userA, AMRPassword, "1", PurposeReauth, sessionID + "|x"},
		{"uppercase sub", strings.ToUpper("00000000-0000-7000-8000-0000000000A1"), AMRPassword, "1", PurposeSignIn, "-"},
		{"sub not a uuid", "user-a", AMRPassword, "1", PurposeSignIn, "-"},
		{"leading zero step", userA, AMRTOTP, "1", PurposeTwoStep, sessionID + ":012"},
		{"cv on a purpose without one", userA, AMRGoogle, "5", PurposeLinkGoogle, hex64},
		{"cv over 18 digits", userA, AMRPassword, strings.Repeat("9", 19), PurposeSignIn, "-"},
		{"step over 15 digits", userA, AMRTOTP, "1", PurposeTwoStep, sessionID + ":" + strings.Repeat("9", 16)},
	}
	for _, c := range bad {
		if _, err := newPrincipal(c.sub, c.amr, c.cv, c.purpose, c.ctx); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: accepted", c.name)
		}
	}
}
