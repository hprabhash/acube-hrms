package identity

import (
	"fmt"
	"strconv"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
)

// PasswordAccount is what app.find_sign_in_account returned for one identifier.
type PasswordAccount struct {
	UserID       string
	Status       string
	PasswordHash string // empty when the account has no password credential
	SetEpoch     int64  // the credential version (cv)
	LockedUntil  *time.Time
}

// SignInWithPassword verifies a password and, only when it is correct for an active, unlocked
// account, signs a sign-in assertion bound to the account and its credential version. The
// database re-checks all of it when it consumes the assertion (auth_sign_in).
//
// Every refusal is ErrInvalid and costs one Argon2id verification at want's parameters, so
// neither the error nor the time taken reveals whether the account exists or why it was
// refused. A malformed stored hash is also wrapped as password.ErrMalformed, for the log.
// rehash reports a correct password whose stored hash is weaker than want.
func (s *Service) SignInWithPassword(acct *PasswordAccount, pw string, want password.Params) (a Assertion, rehash bool, err error) {
	refuse := func(cause error) (Assertion, bool, error) {
		if cause != nil {
			return Assertion{}, false, fmt.Errorf("%w: password sign-in: %w", ErrInvalid, cause)
		}
		return Assertion{}, false, fmt.Errorf("%w: password sign-in", ErrInvalid)
	}
	if acct == nil || acct.PasswordHash == "" {
		password.VerifyDummy(pw, want)
		return refuse(nil)
	}
	ok, rehash, verr := password.Verify(acct.PasswordHash, pw, want)
	if verr != nil {
		password.VerifyDummy(pw, want) // a malformed hash did no work
		return refuse(verr)
	}
	// Checked after the verification, so a refused account costs the same time.
	if !ok || acct.Status != "active" || (acct.LockedUntil != nil && acct.LockedUntil.After(s.now())) {
		return refuse(nil)
	}
	p, perr := newPrincipal(acct.UserID, AMRPassword, strconv.FormatInt(acct.SetEpoch, 10), PurposeSignIn, "-")
	if perr != nil {
		return refuse(perr)
	}
	a, err = s.sign(p)
	if err != nil {
		return Assertion{}, false, err
	}
	return a, rehash, nil
}
