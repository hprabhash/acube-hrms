//go:build integration

package authn

import (
	"strings"
	"testing"
)

// Z-09c (D-08): a sign-in for an account that does not exist is reported for the platform's
// unknown-account alert, by client address, kept hashed; a known account's failure is not.
func TestAnUnknownAccountSignInIsCountedForTheAlert(t *testing.T) {
	e := newEnv(t)
	e.signIn("nobody@tenant-a.example", "Wrong-Horse-Battery-9", from("203.0.113.9"))
	e.signIn("asha@tenant-a.example", "Wrong-Horse-Battery-9", from("203.0.113.9"))
	if n := e.count(`SELECT count(*) FROM app.security_signals WHERE kind = 'unknown_sign_in'
		AND subject = encode(sha256(convert_to('203.0.113.9', 'UTF8')), 'hex')`); n != 1 {
		t.Fatalf("%d unknown-account signals, want 1", n)
	}
	if strings.Contains(e.logText(), "nobody@") {
		t.Fatal("the identifier reached the log")
	}
}
