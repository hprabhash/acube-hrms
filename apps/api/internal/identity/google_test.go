package identity

import (
	"errors"
	"testing"

	oidc "github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity"
)

var gita = oidc.Identity{Issuer: "https://accounts.google.com", Subject: "1001", Email: "gita@tenant-a.example", EmailVerified: true}

// IMP-148: a verified Google identity linked to an account signs a sign-in assertion bound to the
// link's version; the database re-checks it.
func TestALinkedGoogleIdentitySignsASignInAssertion(t *testing.T) {
	s := testService(t)
	a, err := s.SignInWithGoogle(&GoogleAccount{UserID: "00000000-0000-7000-8000-0000000000a1", LinkedEpoch: 9}, gita)
	if err != nil {
		t.Fatal(err)
	}
	if a.Sub != "00000000-0000-7000-8000-0000000000a1" || a.AMR != AMRGoogle || a.CV != "9" || a.Purpose != PurposeSignIn || a.Ctx != "-" {
		t.Fatalf("assertion %+v", a)
	}
}

// Nothing is signed for an unknown identity, an unverified email or a missing subject (AUTH-003).
func TestGoogleRefusals(t *testing.T) {
	s := testService(t)
	acct := &GoogleAccount{UserID: "00000000-0000-7000-8000-0000000000a1", LinkedEpoch: 9}
	unverified := gita
	unverified.EmailVerified = false
	noSubject := gita
	noSubject.Subject = ""
	for name, f := range map[string]func() error{
		"unknown identity": func() error { _, err := s.SignInWithGoogle(nil, gita); return err },
		"unverified email": func() error { _, err := s.SignInWithGoogle(acct, unverified); return err },
		"no subject":       func() error { _, err := s.SignInWithGoogle(acct, noSubject); return err },
		"link unverified":  func() error { _, err := s.LinkGoogle(acct.UserID, unverified); return err },
		"link bad user":    func() error { _, err := s.LinkGoogle("not-a-uuid", gita); return err },
	} {
		if err := f(); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: %v, want ErrInvalid", name, err)
		}
	}
}

// A link assertion names the user and the identity (issuer and subject), never the email.
func TestALinkAssertionIsBoundToTheIdentity(t *testing.T) {
	s := testService(t)
	a, err := s.LinkGoogle("00000000-0000-7000-8000-0000000000a1", gita)
	if err != nil {
		t.Fatal(err)
	}
	if a.AMR != AMRGoogle || a.Purpose != PurposeLinkGoogle || a.CV != "-" || a.Ctx != GoogleCtx(gita.Issuer, gita.Subject) {
		t.Fatalf("assertion %+v", a)
	}
}
