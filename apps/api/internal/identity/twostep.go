package identity

import (
	"fmt"
	"strconv"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// TwoStepFactor is a challenge's authenticator, from app.auth_two_step_context, with its
// secret already decrypted.
type TwoStepFactor struct {
	ChallengeID    string
	UserID         string
	Secret         []byte
	ConfirmedEpoch int64 // the authenticator's credential version (cv)
	LockedUntil    *time.Time
}

// TOTPSecretContext is the associated data a user's TOTP secret is encrypted under (D4), so a
// secret copied to another user's row does not decrypt.
func TOTPSecretContext(userID string) []byte { return []byte("acube-totp-secret-v1\x00" + userID) }

// VerifyTwoStepCode checks an authenticator code for a sign-in challenge (BR-SEC-TOTP) and, if
// it is valid and the authenticator is not locked, signs a two_step assertion bound to the
// user, the authenticator's version, the challenge and the accepted time step. The database
// re-checks all of it and refuses a step already used (auth_complete_two_step).
func (s *Service) VerifyTwoStepCode(f *TwoStepFactor, code string) (Assertion, error) {
	if f == nil {
		return Assertion{}, fmt.Errorf("%w: no authenticator", ErrInvalid)
	}
	now := s.now()
	if f.LockedUntil != nil && f.LockedUntil.After(now) {
		return Assertion{}, fmt.Errorf("%w: locked", ErrInvalid)
	}
	step, ok := totp.Verify(f.Secret, code, now)
	if !ok {
		return Assertion{}, fmt.Errorf("%w: wrong code", ErrInvalid)
	}
	p, err := newPrincipal(f.UserID, AMRTOTP, strconv.FormatInt(f.ConfirmedEpoch, 10), PurposeTwoStep,
		f.ChallengeID+":"+strconv.FormatInt(step, 10))
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}
