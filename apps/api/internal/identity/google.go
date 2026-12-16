package identity

import (
	"fmt"
	"strconv"

	oidc "github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
)

// GoogleAccount is what app.find_external_identity returned for a verified Google identity: an
// active user, in an active company that allows Google sign-in.
type GoogleAccount struct {
	UserID      string
	LinkedEpoch int64
}

// verifiedGoogle refuses an identity the provider did not verify: the issuer and subject are the
// key, and the email must be verified (IMP-148). The email is never the key.
func verifiedGoogle(id oidc.Identity) error {
	if id.Issuer == "" || id.Subject == "" || !id.EmailVerified {
		return fmt.Errorf("%w: google identity not verified", ErrInvalid)
	}
	return nil
}

// SignInWithGoogle signs a sign-in assertion for the account an already-linked, verified Google
// identity names, bound to the link's version (cv). The database re-checks the link, the user,
// the company and its switch when it consumes the assertion (auth_sign_in).
func (s *Service) SignInWithGoogle(acct *GoogleAccount, id oidc.Identity) (Assertion, error) {
	if acct == nil {
		return Assertion{}, fmt.Errorf("%w: google sign-in: no linked account", ErrInvalid)
	}
	if err := verifiedGoogle(id); err != nil {
		return Assertion{}, err
	}
	p, err := newPrincipal(acct.UserID, AMRGoogle, strconv.FormatInt(acct.LinkedEpoch, 10), PurposeSignIn, "-")
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}

// LinkGoogle signs a link_google assertion binding a verified Google identity to one user: the
// invitee (auth_accept_invitation_google) or the signed-in, re-authenticated user (app_link_google).
func (s *Service) LinkGoogle(userID string, id oidc.Identity) (Assertion, error) {
	if err := verifiedGoogle(id); err != nil {
		return Assertion{}, err
	}
	p, err := newPrincipal(userID, AMRGoogle, "-", PurposeLinkGoogle, GoogleCtx(id.Issuer, id.Subject))
	if err != nil {
		return Assertion{}, err
	}
	return s.sign(p)
}
