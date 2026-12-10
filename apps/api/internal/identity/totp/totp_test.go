package totp

import (
	"testing"
	"time"
)

// RFC 6238 appendix B, SHA-1, secret "12345678901234567890": the last 6 digits of each 8-digit
// reference code.
var secret = []byte("12345678901234567890")

func TestRFC6238Vectors(t *testing.T) {
	for _, v := range []struct {
		unix int64
		code string
	}{{59, "287082"}, {1111111109, "081804"}, {1111111111, "050471"}, {1234567890, "005924"}, {2000000000, "279037"}, {20000000000, "353130"}} {
		if got := Code(secret, v.unix/Period); got != v.code {
			t.Errorf("t=%d: %s, want %s", v.unix, got, v.code)
		}
	}
}

// BR-SEC-TOTP (owner): the current step and one either side, nothing further.
func TestTheDriftWindow(t *testing.T) {
	now := time.Unix(1234567890, 0)
	step := now.Unix() / Period
	for d, want := range map[int64]bool{-2: false, -1: true, 0: true, 1: true, 2: false} {
		got, ok := Verify(secret, Code(secret, step+d), now)
		if ok != want || (ok && got != step+d) {
			t.Errorf("drift %d: step %d ok %v", d, got, ok)
		}
	}
}

func TestMalformedCodesAreRefused(t *testing.T) {
	now := time.Unix(1234567890, 0)
	good := Code(secret, now.Unix()/Period)
	for _, c := range []string{"", "00592", "0059240", " 005924", "005924 ", "00592a", "٠٠٥٩٢٤", "+05924", "-05924"} {
		if _, ok := Verify(secret, c, now); ok {
			t.Errorf("%q accepted", c)
		}
	}
	// HMAC accepts an empty key, so an empty secret has its own valid-looking codes: refuse them.
	if _, ok := Verify(nil, Code(nil, now.Unix()/Period), now); ok {
		t.Error("an empty secret verified its own code")
	}
	if _, ok := Verify([]byte("another secret 12345"), good, now); ok {
		t.Error("another secret's code verified")
	}
}

// CX-S2W4-2: steps use floor division, so times before 1970 fall in the right step.
func TestStepsUseFloorDivision(t *testing.T) {
	now := time.Unix(-1, 0)
	if step, ok := Verify(secret, Code(secret, -1), now); !ok || step != -1 {
		t.Fatalf("t=-1: step %d ok %v", step, ok)
	}
	if _, ok := Verify(secret, Code(secret, 1), now); ok {
		t.Fatal("t=-1 accepted step 1, two steps away")
	}
}
