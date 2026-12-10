package identity

import (
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

func reauthCtx(t *testing.T) *ReauthContext {
	t.Helper()
	h, err := cheap.Hash("Correct-Horse-9")
	if err != nil {
		t.Fatal(err)
	}
	return &ReauthContext{SessionID: "00000000-0000-7000-8000-0000000000e1", UserID: "00000000-0000-7000-8000-0000000000a1",
		PasswordHash: h, SetEpoch: 4, TOTPSecret: []byte("12345678901234567890"), TOTPConfirmedEpoch: 9}
}

// ADR-007 re-authentication: the current password signs a reauth assertion bound to the
// session (ctx) and the password's version (cv); a current code signs one bound to the
// session, the step and the authenticator's version (§9.2).
func TestReauthSignsAnAssertion(t *testing.T) {
	s := testService(t)
	now := time.Unix(1_900_000_000, 0)
	s.now = func() time.Time { return now }
	c := reauthCtx(t)
	a, err := s.ReauthWithPassword(c, "Correct-Horse-9", cheap)
	if err != nil || a.Sub != c.UserID || a.AMR != AMRPassword || a.CV != "4" || a.Purpose != PurposeReauth || a.Ctx != c.SessionID {
		t.Fatalf("password: %+v %v", a, err)
	}
	step := now.Unix() / totp.Period
	a, err = s.ReauthWithTOTP(c, totp.Code(c.TOTPSecret, step))
	if err != nil || a.AMR != AMRTOTP || a.CV != "9" || a.Purpose != PurposeReauth || a.Ctx != c.SessionID+":"+strconv.FormatInt(step, 10) {
		t.Fatalf("totp: %+v %v", a, err)
	}
}

func TestReauthRefusals(t *testing.T) {
	s := testService(t)
	now := time.Unix(1_900_000_000, 0)
	s.now = func() time.Time { return now }
	future, past := now.Add(time.Minute), now.Add(-time.Minute)
	code := totp.Code([]byte("12345678901234567890"), now.Unix()/totp.Period)

	expiredLock := reauthCtx(t)
	expiredLock.PasswordLockedUntil, expiredLock.TOTPLockedUntil = &past, &past
	if _, err := s.ReauthWithPassword(expiredLock, "Correct-Horse-9", cheap); err != nil {
		t.Fatalf("an expired password lock still refused: %v", err)
	}
	if _, err := s.ReauthWithTOTP(expiredLock, code); err != nil {
		t.Fatalf("an expired authenticator lock still refused: %v", err)
	}
	pwLocked, totpLocked, noPassword, noTOTP := reauthCtx(t), reauthCtx(t), reauthCtx(t), reauthCtx(t)
	pwLocked.PasswordLockedUntil, totpLocked.TOTPLockedUntil = &future, &future
	noPassword.PasswordHash, noTOTP.TOTPSecret = "", nil

	for name, err := range map[string]error{
		"no context":           func() error { _, e := s.ReauthWithPassword(nil, "Correct-Horse-9", cheap); return e }(),
		"wrong password":       func() error { _, e := s.ReauthWithPassword(reauthCtx(t), "wrong", cheap); return e }(),
		"locked password":      func() error { _, e := s.ReauthWithPassword(pwLocked, "Correct-Horse-9", cheap); return e }(),
		"no password":          func() error { _, e := s.ReauthWithPassword(noPassword, "Correct-Horse-9", cheap); return e }(),
		"no context (totp)":    func() error { _, e := s.ReauthWithTOTP(nil, code); return e }(),
		"wrong code":           func() error { _, e := s.ReauthWithTOTP(reauthCtx(t), "000000"); return e }(),
		"locked authenticator": func() error { _, e := s.ReauthWithTOTP(totpLocked, code); return e }(),
		"no authenticator":     func() error { _, e := s.ReauthWithTOTP(noTOTP, code); return e }(),
	} {
		if !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
}
