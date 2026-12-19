// Package identity verifies who a caller is and signs database assertions
// (TENANT_CONTEXT_DESIGN §9).
//
// The signing boundary is held by the compiler and by an architecture test:
//   - principal is unexported. Only this package's verifiers create one (password
//     after Argon2id and the lockout check, Google after the token checks, TOTP
//     after a correct code), through newPrincipal.
//   - sign is unexported. No exported function signs for an arbitrary caller,
//     and the signer takes no user, company or permission from outside.
//   - internal/archtest fails the build if this package exports a signing or
//     principal identifier, if the MAC prefix appears elsewhere, or if anything
//     outside this package, config and cmd reads the assertion key.
package identity

import (
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"regexp"
	"strconv"
	"time"
)

// ErrInvalid wraps every refusal.
var ErrInvalid = errors.New("identity: invalid")

// Authentication methods (amr).
const (
	AMRPassword = "password"
	AMRGoogle   = "google"
	AMRTOTP     = "totp"
)

// Purposes (§9.2).
const (
	PurposeSignIn            = "sign_in"
	PurposeTwoStep           = "two_step"
	PurposeLinkGoogle        = "link_google"
	PurposeTOTPEnrol         = "totp_enrol"
	PurposePlatformSignIn    = "platform_sign_in"
	PurposePlatformTwoStep   = "platform_two_step"
	PurposePlatformTOTPEnrol = "platform_totp_enrol"
	PurposeReauth            = "reauth"
)

const audience = "acube-db"

// CtxRehash is the context of a rehash proof (KL-46).
const CtxRehash = "rehash"

// Closed formats. Each is a subset of what app.verify_assertion accepts, so
// nothing this package signs can fail its shape check, and no field can hold "|".
var (
	uuidRE  = regexp.MustCompile(`\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z`)
	hex64RE = regexp.MustCompile(`\A[0-9a-f]{64}\z`)
	cvRE    = regexp.MustCompile(`\A(0|[1-9][0-9]{0,17})\z`)
	stepRE  = regexp.MustCompile(`\A(0|[1-9][0-9]{0,14})\z`)
	kidRE   = regexp.MustCompile(`\A[a-z0-9][a-z0-9_-]{0,31}\z`)
)

type rule struct {
	amr     map[string]bool
	needsCV bool
	ctx     func(amr, ctx string) bool
}

func dash(_, c string) bool { return c == "-" }

// withStep accepts "<base>:<step>".
func withStep(base func(string) bool) func(string, string) bool {
	return func(_, c string) bool {
		for i := len(c) - 1; i >= 0; i-- {
			if c[i] == ':' {
				return base(c[:i]) && stepRE.MatchString(c[i+1:])
			}
		}
		return false
	}
}

var rules = map[string]rule{
	// ctx "rehash" (KL-46): a password sign-in's second assertion, accepted only by
	// app.auth_rehash_password, never by a sign-in.
	PurposeSignIn: {map[string]bool{AMRPassword: true, AMRGoogle: true}, true, func(amr, c string) bool {
		return c == "-" || amr == AMRPassword && c == CtxRehash
	}},
	PurposeTwoStep:           {map[string]bool{AMRTOTP: true}, true, withStep(uuidRE.MatchString)},
	PurposeLinkGoogle:        {map[string]bool{AMRGoogle: true}, false, func(_, c string) bool { return hex64RE.MatchString(c) }},
	PurposeTOTPEnrol:         {map[string]bool{AMRTOTP: true}, false, withStep(hex64RE.MatchString)},
	PurposePlatformSignIn:    {map[string]bool{AMRPassword: true}, false, dash},
	PurposePlatformTwoStep:   {map[string]bool{AMRTOTP: true}, false, withStep(uuidRE.MatchString)},
	PurposePlatformTOTPEnrol: {map[string]bool{AMRTOTP: true}, false, withStep(hex64RE.MatchString)},
	PurposeReauth: {map[string]bool{AMRPassword: true, AMRTOTP: true}, true, func(amr, c string) bool {
		if amr == AMRTOTP {
			return withStep(uuidRE.MatchString)(amr, c)
		}
		return uuidRE.MatchString(c)
	}},
}

// principal is an authenticated subject for one purpose. Unexported: only this
// package's verifiers make one.
type principal struct {
	sub, amr, cv, purpose, ctx string
	ok                         bool
}

func newPrincipal(sub, amr, cv, purpose, ctx string) (principal, error) {
	r, known := rules[purpose]
	switch {
	case !known:
		return principal{}, fmt.Errorf("%w: unknown purpose", ErrInvalid)
	case !uuidRE.MatchString(sub):
		return principal{}, fmt.Errorf("%w: subject is not a lowercase UUID", ErrInvalid)
	case !r.amr[amr]:
		return principal{}, fmt.Errorf("%w: %s is not allowed for %s", ErrInvalid, amr, purpose)
	case r.needsCV && !cvRE.MatchString(cv), !r.needsCV && cv != "-":
		return principal{}, fmt.Errorf("%w: credential version", ErrInvalid)
	case !r.ctx(amr, ctx):
		return principal{}, fmt.Errorf("%w: context does not match %s", ErrInvalid, purpose)
	}
	return principal{sub: sub, amr: amr, cv: cv, purpose: purpose, ctx: ctx, ok: true}, nil
}

// Assertion is the signed claim set; it maps field for field onto app.assertion.
type Assertion struct {
	V       int
	Kid     string
	AID     string
	Sub     string
	AMR     string
	CV      string
	Aud     string
	Purpose string
	Ctx     string
	Iat     int64
	Exp     int64
	MAC     []byte
}

// Service holds the active key. Its exported surface verifies credentials
// (added with the sign-in slices); it never signs on request.
type Service struct {
	kid      string
	key      []byte
	lifetime int64
	now      func() time.Time
	rand     io.Reader
}

// New creates the service. lifetime must not exceed the database's
// assertion_max_seconds (owner decision D21, pending): the database refuses
// longer assertions, and refuses every assertion while the parameter is unset.
func New(kid string, key []byte, lifetime time.Duration) (*Service, error) {
	switch {
	case !kidRE.MatchString(kid):
		return nil, fmt.Errorf("%w: key ID", ErrInvalid)
	case len(key) < 32:
		return nil, fmt.Errorf("%w: key shorter than 32 bytes", ErrInvalid)
	case lifetime < time.Second:
		return nil, fmt.Errorf("%w: lifetime", ErrInvalid)
	}
	return &Service{kid: kid, key: append([]byte(nil), key...), lifetime: int64(lifetime / time.Second), now: time.Now, rand: rand.Reader}, nil
}

// sign issues a single-use assertion for an authenticated principal.
func (s *Service) sign(p principal) (Assertion, error) {
	if !p.ok {
		return Assertion{}, fmt.Errorf("%w: no authenticated principal", ErrInvalid)
	}
	var b [16]byte
	if _, err := io.ReadFull(s.rand, b[:]); err != nil {
		return Assertion{}, fmt.Errorf("identity: no randomness for the assertion ID: %w", err)
	}
	b[6] = b[6]&0x0f | 0x40 // version 4
	b[8] = b[8]&0x3f | 0x80 // RFC 9562 variant
	h := hex.EncodeToString(b[:])
	iat := s.now().Unix()
	a := Assertion{
		V: 1, Kid: s.kid, AID: h[0:8] + "-" + h[8:12] + "-" + h[12:16] + "-" + h[16:20] + "-" + h[20:],
		Sub: p.sub, AMR: p.amr, CV: p.cv, Aud: audience, Purpose: p.purpose, Ctx: p.ctx,
		Iat: iat, Exp: iat + s.lifetime,
	}
	a.MAC = mac(s.key, a)
	return a, nil
}

// mac is HMAC-SHA-256 over the §9.2 message. The audience is fixed, exactly as
// app.verify_assertion recomputes it.
func mac(key []byte, a Assertion) []byte {
	m := hmac.New(sha256.New, key)
	io.WriteString(m, "acube-assertion|v1|"+a.Kid+"|"+a.AID+"|"+a.Sub+"|"+a.AMR+"|"+a.CV+"|"+audience+"|"+
		a.Purpose+"|"+a.Ctx+"|"+strconv.FormatInt(a.Iat, 10)+"|"+strconv.FormatInt(a.Exp, 10))
	return m.Sum(nil)
}

// GoogleCtx is the link_google context: hex(sha256(len(issuer) ":" issuer
// len(subject) ":" subject)), length-prefixed so it is unambiguous.
func GoogleCtx(issuer, subject string) string {
	sum := sha256.Sum256([]byte(strconv.Itoa(len(issuer)) + ":" + issuer + strconv.Itoa(len(subject)) + ":" + subject))
	return hex.EncodeToString(sum[:])
}
