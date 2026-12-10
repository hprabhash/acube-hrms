package identity

import (
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"errors"
	"net/url"
	"strconv"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// A new authenticator secret is 160 random bits (RFC 4226 §4 recommends 160), shown as
// unpadded Base32, and no two are alike.
func TestNewTOTPSecret(t *testing.T) {
	seen := map[string]bool{}
	for range 50 {
		raw, b32, err := NewTOTPSecret()
		if err != nil {
			t.Fatal(err)
		}
		if len(raw) != 20 || len(b32) != 32 || seen[b32] {
			t.Fatalf("secret %d bytes, %q", len(raw), b32)
		}
		if d, err := base32.StdEncoding.WithPadding(base32.NoPadding).DecodeString(b32); err != nil || string(d) != string(raw) {
			t.Fatalf("Base32 %q does not decode to the secret: %v", b32, err)
		}
		seen[b32] = true
	}
}

// The otpauth URI names the issuer and the account, escaped, with the issuer repeated as a
// parameter (the Key URI format); the defaults SHA-1, 6 digits and 30 s are BR-SEC-TOTP's.
func TestTOTPURI(t *testing.T) {
	got := TOTPURI("asha+x@tenant-a.example", "JBSWY3DPEHPK3PXP")
	want := "otpauth://totp/ACUBE%20HRMS:asha%2Bx%40tenant-a.example?secret=JBSWY3DPEHPK3PXP&issuer=ACUBE%20HRMS"
	if got != want {
		t.Fatalf("got  %s\nwant %s", got, want)
	}
	u, err := url.Parse(got)
	if err != nil || u.Query().Get("secret") != "JBSWY3DPEHPK3PXP" || u.Query().Get("issuer") != "ACUBE HRMS" {
		t.Fatalf("parse: %v %+v", err, u)
	}
	// An account name with a colon or space cannot break out of the label.
	if u, _ := url.Parse(TOTPURI("a:b c&secret=X@t.example", "S")); u.Query().Get("secret") != "S" || len(u.Query()["secret"]) != 1 {
		t.Fatalf("escaping: %s", TOTPURI("a:b c&secret=X@t.example", "S"))
	}
}

// A valid code for the pending secret signs a totp_enrol assertion bound to the user, to
// hex(sha256(ciphertext)) and to the accepted step, with no credential version (§9.2).
func TestEnrolmentCodeSignsAnAssertion(t *testing.T) {
	s := testService(t)
	now := time.Unix(1_900_000_000, 0)
	s.now = func() time.Time { return now }
	secret, ct := []byte("12345678901234567890"), []byte("ciphertext of the pending secret")
	user := "00000000-0000-7000-8000-0000000000a8"
	step := now.Unix() / totp.Period
	a, err := s.VerifyEnrolmentCode(user, ct, secret, totp.Code(secret, step+1))
	if err != nil {
		t.Fatal(err)
	}
	sum := sha256.Sum256(ct)
	if a.Sub != user || a.AMR != AMRTOTP || a.CV != "-" || a.Purpose != PurposeTOTPEnrol ||
		a.Ctx != hex.EncodeToString(sum[:])+":"+strconv.FormatInt(step+1, 10) {
		t.Fatalf("assertion %+v", a)
	}
	for name, code := range map[string]string{
		"wrong": "000000", "stale": totp.Code(secret, step-2), "malformed": "12345",
	} {
		if code == totp.Code(secret, step) {
			continue
		}
		if _, err := s.VerifyEnrolmentCode(user, ct, secret, code); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
	if _, err := s.VerifyEnrolmentCode(user, nil, secret, totp.Code(secret, step)); !errors.Is(err, ErrInvalid) {
		t.Errorf("no ciphertext: %v", err)
	}
}
