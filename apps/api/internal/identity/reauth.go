package identity

import (
	"fmt"
	"strconv"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// ReauthContext is a signed-in user's credentials for re-authentication, from
// app.auth_reauth_context (00014), with the authenticator secret already decrypted.
type ReauthContext struct {
	SessionID, UserID   string
	PasswordHash        string // empty: no password credential
	SetEpoch            int64
	PasswordLockedUntil *time.Time
	TOTPSecret          []byte // nil: no confirmed authenticator
	TOTPConfirmedEpoch  int64
	TOTPLockedUntil     *time.Time
}

// ReauthWithPassword checks the current password and, if it is right and not locked, signs a
// reauth assertion bound to the session and the password's version (ADR-007; §9.2). Every
// refusal costs one Argon2id verification at want's parameters.
func (s *Service) ReauthWithPassword(c *ReauthContext, pw string, want password.Params) (Assertion, error) {
	if c == nil || c.PasswordHash == "" {
		password.VerifyDummy(pw, want)
		return Assertion{}, fmt.Errorf("%w: reauth: no password", ErrInvalid)
	}
	ok, _, err := password.Verify(c.PasswordHash, pw, want)
	if err != nil {
		password.VerifyDummy(pw, want)
		return Assertion{}, fmt.Errorf("%w: reauth: %w", ErrInvalid, err)
	}
	if !ok || (c.PasswordLockedUntil != nil && c.PasswordLockedUntil.After(s.now())) {
		return Assertion{}, fmt.Errorf("%w: reauth: password", ErrInvalid)
	}
	p, err := newPrincipal(c.UserID, AMRPassword, strconv.FormatInt(c.SetEpoch, 10), PurposeReauth, c.SessionID)
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}

// ReauthWithTOTP checks a current authenticator code (BR-SEC-TOTP) and, if it is right and the
// authenticator is not locked, signs a reauth assertion bound to the session, the accepted step
// and the authenticator's version. The database refuses a step already used (11.6).
func (s *Service) ReauthWithTOTP(c *ReauthContext, code string) (Assertion, error) {
	if c == nil || c.TOTPSecret == nil {
		return Assertion{}, fmt.Errorf("%w: reauth: no authenticator", ErrInvalid)
	}
	now := s.now()
	if c.TOTPLockedUntil != nil && c.TOTPLockedUntil.After(now) {
		return Assertion{}, fmt.Errorf("%w: reauth: locked", ErrInvalid)
	}
	step, ok := totp.Verify(c.TOTPSecret, code, now)
	if !ok {
		return Assertion{}, fmt.Errorf("%w: reauth: wrong code", ErrInvalid)
	}
	p, err := newPrincipal(c.UserID, AMRTOTP, strconv.FormatInt(c.TOTPConfirmedEpoch, 10), PurposeReauth,
		c.SessionID+":"+strconv.FormatInt(step, 10))
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}
