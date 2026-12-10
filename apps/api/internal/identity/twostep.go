package identity

import (
	"crypto/rand"
	"crypto/sha256"
	"encoding/base32"
	"encoding/hex"
	"fmt"
	"net/url"
	"strconv"
	"strings"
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

// TOTPIssuer names the product in authenticator apps (the contract's otpauthUri example).
const TOTPIssuer = "ACUBE HRMS"

// NewTOTPSecret returns a new authenticator secret: 160 random bits (RFC 4226 §4) and the
// unpadded Base32 form shown to the user.
func NewTOTPSecret() ([]byte, string, error) {
	raw := make([]byte, 20)
	if _, err := rand.Read(raw); err != nil {
		return nil, "", fmt.Errorf("identity: totp secret: %w", err)
	}
	return raw, base32.StdEncoding.WithPadding(base32.NoPadding).EncodeToString(raw), nil
}

// TOTPURI is the otpauth:// key URI for a QR code. SHA-1, 6 digits and 30 seconds are the
// format's defaults and BR-SEC-TOTP's values, so they are not repeated.
func TOTPURI(account, secretBase32 string) string {
	esc := func(s string) string { return strings.ReplaceAll(url.QueryEscape(s), "+", "%20") }
	return "otpauth://totp/" + esc(TOTPIssuer) + ":" + esc(account) + "?secret=" + esc(secretBase32) + "&issuer=" + esc(TOTPIssuer)
}

// VerifyEnrolmentCode checks a code against a pending authenticator secret and, if valid, signs
// a totp_enrol assertion bound to the user, to hex(sha256(ciphertext)) of the pending row and
// to the accepted step (§9.2). app_confirm_totp_enrolment re-checks it against the row it
// locks, so a secret replaced meanwhile is refused.
func (s *Service) VerifyEnrolmentCode(userID string, ciphertext, secret []byte, code string) (Assertion, error) {
	if len(ciphertext) == 0 {
		return Assertion{}, fmt.Errorf("%w: no pending authenticator", ErrInvalid)
	}
	step, ok := totp.Verify(secret, code, s.now())
	if !ok {
		return Assertion{}, fmt.Errorf("%w: wrong code", ErrInvalid)
	}
	sum := sha256.Sum256(ciphertext)
	p, err := newPrincipal(userID, AMRTOTP, "-", PurposeTOTPEnrol, hex.EncodeToString(sum[:])+":"+strconv.FormatInt(step, 10))
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}
