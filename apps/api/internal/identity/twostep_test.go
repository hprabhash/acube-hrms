package identity

import (
	"errors"
	"strconv"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

func TestATwoStepCodeSignsAnAssertion(t *testing.T) {
	s := testService(t)
	now := time.Unix(1_900_000_000, 0)
	s.now = func() time.Time { return now }
	f := &TwoStepFactor{ChallengeID: "00000000-0000-7000-8000-0000000000c1", UserID: "00000000-0000-7000-8000-0000000000a8",
		Secret: []byte("12345678901234567890"), ConfirmedEpoch: 7}
	step := now.Unix() / totp.Period
	a, err := s.VerifyTwoStepCode(f, totp.Code(f.Secret, step-1))
	if err != nil {
		t.Fatal(err)
	}
	if a.Sub != f.UserID || a.AMR != AMRTOTP || a.CV != "7" || a.Purpose != PurposeTwoStep ||
		a.Ctx != f.ChallengeID+":"+strconv.FormatInt(step-1, 10) {
		t.Fatalf("assertion %+v", a)
	}
}

func TestTwoStepRefusals(t *testing.T) {
	s := testService(t)
	now := time.Unix(1_900_000_000, 0)
	s.now = func() time.Time { return now }
	good := &TwoStepFactor{ChallengeID: "00000000-0000-7000-8000-0000000000c1", UserID: "00000000-0000-7000-8000-0000000000a8",
		Secret: []byte("12345678901234567890"), ConfirmedEpoch: 7}
	code := totp.Code(good.Secret, now.Unix()/totp.Period)
	future, past := now.Add(time.Minute), now.Add(-time.Minute)
	locked, unlocked := *good, *good
	locked.LockedUntil, unlocked.LockedUntil = &future, &past
	if _, err := s.VerifyTwoStepCode(&unlocked, code); err != nil {
		t.Fatalf("an expired lock still refused: %v", err)
	}
	for name, tc := range map[string]struct {
		f    *TwoStepFactor
		code string
	}{
		"no factor": {nil, code}, "locked": {&locked, code}, "wrong code": {good, "000000"},
		"stale code": {good, totp.Code(good.Secret, now.Unix()/totp.Period-2)},
	} {
		if _, err := s.VerifyTwoStepCode(tc.f, tc.code); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v", name, err)
		}
	}
}
