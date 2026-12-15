package identity

import (
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/url"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/totp"
)

// Platform admins are separate accounts (X-14): their assertions carry the platform purposes,
// no credential version ("-"), and the database functions app.platform_* consume them
// (TENANT_CONTEXT_DESIGN §11.6).

// PlatformTOTPIssuer names the platform in authenticator apps (the contract's otpauthUri example).
const PlatformTOTPIssuer = "ACUBE HRMS Platform"

// PlatformTOTPSecretContext is the associated data a platform admin's TOTP secret is encrypted
// under (D4): distinct from a tenant user's, so a secret copied across zones does not decrypt.
func PlatformTOTPSecretContext(adminID string) []byte {
	return []byte("acube-platform-totp-secret-v1\x00" + adminID)
}

// PlatformTOTPURI is the otpauth:// key URI for a platform admin's QR code.
func PlatformTOTPURI(account, secretBase32 string) string {
	esc := func(s string) string { return strings.ReplaceAll(url.QueryEscape(s), "+", "%20") }
	return "otpauth://totp/" + esc(PlatformTOTPIssuer) + ":" + esc(account) + "?secret=" + esc(secretBase32) + "&issuer=" + esc(PlatformTOTPIssuer)
}

// PlatformSignInWithPassword is SignInWithPassword for a platform admin (app.platform_find_account):
// the same constant-cost refusals; a platform_sign_in assertion on success. The database re-checks
// the account's status and lock when it consumes the assertion (app.platform_sign_in).
func (s *Service) PlatformSignInWithPassword(acct *PasswordAccount, pw string, want password.Params) (Assertion, error) {
	refuse := fmt.Errorf("%w: platform sign-in", ErrInvalid)
	if acct == nil || acct.PasswordHash == "" {
		password.VerifyDummy(pw, want)
		return Assertion{}, refuse
	}
	ok, _, verr := password.Verify(acct.PasswordHash, pw, want)
	if verr != nil {
		password.VerifyDummy(pw, want)
		return Assertion{}, fmt.Errorf("%w: %w", refuse, verr)
	}
	if !ok || acct.Status != "active" || (acct.LockedUntil != nil && acct.LockedUntil.After(s.now())) {
		return Assertion{}, refuse
	}
	p, err := newPrincipal(acct.UserID, AMRPassword, "-", PurposePlatformSignIn, "-")
	if err != nil {
		return Assertion{}, refuse
	}
	return s.sign(p)
}

// VerifyPlatformTwoStepCode checks a platform admin's authenticator code for the calling session
// and signs a platform_two_step assertion bound to the admin, the session and the accepted step.
// app.platform_complete_two_step refuses a step already used and a locked account.
func (s *Service) VerifyPlatformTwoStepCode(adminID, sessionID string, secret []byte, lockedUntil *time.Time, code string) (Assertion, error) {
	now := s.now()
	if lockedUntil != nil && lockedUntil.After(now) {
		return Assertion{}, fmt.Errorf("%w: locked", ErrInvalid)
	}
	step, ok := totp.Verify(secret, code, now)
	if !ok {
		return Assertion{}, fmt.Errorf("%w: wrong code", ErrInvalid)
	}
	p, err := newPrincipal(adminID, AMRTOTP, "-", PurposePlatformTwoStep, sessionID+":"+strconv.FormatInt(step, 10))
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}

// VerifyPlatformEnrolmentCode checks a code against a platform admin's pending authenticator and
// signs a platform_totp_enrol assertion bound to hex(sha256(ciphertext)) of the pending secret
// and the accepted step. app.platform_confirm_totp_enrolment re-checks it against the row it
// locks, and the session binding and lock (E10).
func (s *Service) VerifyPlatformEnrolmentCode(adminID string, ciphertext, secret []byte, code string) (Assertion, error) {
	if len(ciphertext) == 0 {
		return Assertion{}, fmt.Errorf("%w: no pending authenticator", ErrInvalid)
	}
	step, ok := totp.Verify(secret, code, s.now())
	if !ok {
		return Assertion{}, fmt.Errorf("%w: wrong code", ErrInvalid)
	}
	sum := sha256.Sum256(ciphertext)
	p, err := newPrincipal(adminID, AMRTOTP, "-", PurposePlatformTOTPEnrol, hex.EncodeToString(sum[:])+":"+strconv.FormatInt(step, 10))
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}
