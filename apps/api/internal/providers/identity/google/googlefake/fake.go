// Package googlefake is a local, deterministic OpenID Connect provider that stands in for Google
// in tests (IMP-148). It serves discovery, a JWKS, an authorization page and a token endpoint,
// signs RS256 ID tokens with its own keys, and checks the client, the redirect URI, single-use
// codes and the PKCE verifier as Google does. It makes no network call of its own and holds no
// real credential. It is never wired into a production build: only tests and the browser-test
// server start it.
package googlefake

import (
	"crypto"
	"crypto/rand"
	"crypto/rsa"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"html/template"
	"math/big"
	"net/http"
	"net/http/httptest"
	"net/url"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Tamper names a defect the fake puts into an ID token.
type Tamper int

const (
	None Tamper = iota
	WrongNonce
	WrongAudience
	WrongIssuer
	Expired
	BadSignature
	AlgNone
	AlgHS256
	UnknownKey
	SecondAudience
)

// User is a person at the fake provider. HD is the hosted-domain claim Google adds for
// Workspace accounts; ACUBE checks it against the company's domain list (D-36b), never alone.
type User struct {
	Subject       string
	Email         string
	EmailVerified bool
	HD            string
}

type grant struct {
	clientID, redirect, challenge, nonce string
	user                                 User
	tamper                               Tamper
}

type signingKey struct {
	kid string
	key *rsa.PrivateKey
}

// Server is the fake provider.
type Server struct {
	URL                    string // the issuer
	ClientID, ClientSecret string

	srv   *httptest.Server
	other *rsa.PrivateKey // signs "bad signature" tokens under a published key ID

	mu      sync.Mutex
	keys    []signingKey // published; the last one signs
	grants  map[string]grant
	jwksHit int
	down    bool
	now     func() time.Time
}

// Start runs a fake provider on a loopback port for the client.
func Start(clientID, clientSecret string) (*Server, error) {
	s := &Server{ClientID: clientID, ClientSecret: clientSecret, grants: map[string]grant{}, now: time.Now}
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return nil, err
	}
	if s.other, err = rsa.GenerateKey(rand.Reader, 2048); err != nil {
		return nil, err
	}
	s.keys = []signingKey{{kid: "fake-1", key: k}}
	s.srv = httptest.NewServer(s.Handler())
	s.URL = s.srv.URL
	return s, nil
}

// Close stops the provider.
func (s *Server) Close() { s.srv.Close() }

// Client is an HTTP client for the provider's endpoints.
func (s *Server) Client() *http.Client { return s.srv.Client() }

// Down makes every endpoint answer 503, as an outage would.
func (s *Server) Down(v bool) { s.mu.Lock(); s.down = v; s.mu.Unlock() }

// Rotate publishes a new signing key, as Google does, and signs with it from now on.
func (s *Server) Rotate() error {
	k, err := rsa.GenerateKey(rand.Reader, 2048)
	if err != nil {
		return err
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	s.keys = append(s.keys, signingKey{kid: "fake-" + strconv.Itoa(len(s.keys)+1), key: k})
	return nil
}

// JWKSFetches counts the key-set requests, so a test can see a refresh.
func (s *Server) JWKSFetches() int { s.mu.Lock(); defer s.mu.Unlock(); return s.jwksHit }

// SubjectFor is the subject the authorization page gives an email: stable, so the same person
// signs in as the same identity every time.
func SubjectFor(email string) string {
	sum := sha256.Sum256([]byte(strings.ToLower(strings.TrimSpace(email))))
	return "fake-" + hex.EncodeToString(sum[:10])
}

// Grant plays the person signing in at the authorization URL: it returns the code and state the
// provider would redirect back with. The URL's own parameters bind the code.
func (s *Server) Grant(authURL string, u User, t Tamper) (code, state string, err error) {
	ur, err := url.Parse(authURL)
	if err != nil {
		return "", "", err
	}
	q := ur.Query()
	code, err = s.issue(q, u, t)
	return code, q.Get("state"), err
}

func (s *Server) issue(q url.Values, u User, t Tamper) (string, error) {
	if q.Get("response_type") != "code" || q.Get("code_challenge_method") != "S256" || q.Get("code_challenge") == "" ||
		q.Get("client_id") != s.ClientID || q.Get("redirect_uri") == "" {
		return "", errors.New("googlefake: not a code flow with S256 PKCE for this client")
	}
	b := make([]byte, 32)
	if _, err := rand.Read(b); err != nil {
		return "", err
	}
	code := base64.RawURLEncoding.EncodeToString(b)
	s.mu.Lock()
	s.grants[code] = grant{clientID: q.Get("client_id"), redirect: q.Get("redirect_uri"), challenge: q.Get("code_challenge"),
		nonce: q.Get("nonce"), user: u, tamper: t}
	s.mu.Unlock()
	return code, nil
}

// Handler serves the provider's endpoints.
func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	mux.HandleFunc("GET /.well-known/openid-configuration", func(w http.ResponseWriter, _ *http.Request) {
		writeJSON(w, http.StatusOK, map[string]any{
			"issuer": s.URL, "authorization_endpoint": s.URL + "/authorize", "token_endpoint": s.URL + "/token",
			"jwks_uri": s.URL + "/jwks", "response_types_supported": []string{"code"},
			"id_token_signing_alg_values_supported": []string{"RS256"}, "code_challenge_methods_supported": []string{"S256"},
		})
	})
	mux.HandleFunc("GET /jwks", func(w http.ResponseWriter, _ *http.Request) {
		s.mu.Lock()
		s.jwksHit++
		keys := make([]map[string]string, 0, len(s.keys))
		for _, k := range s.keys {
			keys = append(keys, map[string]string{"kty": "RSA", "alg": "RS256", "use": "sig", "kid": k.kid,
				"n": base64.RawURLEncoding.EncodeToString(k.key.N.Bytes()),
				"e": base64.RawURLEncoding.EncodeToString(big.NewInt(int64(k.key.E)).Bytes())})
		}
		s.mu.Unlock()
		writeJSON(w, http.StatusOK, map[string]any{"keys": keys})
	})
	mux.HandleFunc("GET /authorize", s.authorizePage)
	mux.HandleFunc("POST /authorize", s.authorizeSubmit)
	mux.HandleFunc("POST /token", s.token)
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		s.mu.Lock()
		down := s.down
		s.mu.Unlock()
		if down {
			http.Error(w, "unavailable", http.StatusServiceUnavailable)
			return
		}
		mux.ServeHTTP(w, r)
	})
}

var page = template.Must(template.New("authorize").Parse(`<!doctype html>
<html lang="en"><head><meta charset="utf-8"><title>Test sign-in provider</title></head>
<body><main><h1>Test sign-in provider</h1>
<p>This page stands in for Google in tests. It is not Google.</p>
<form method="post" action="/authorize">
{{range $k, $v := .}}<input type="hidden" name="{{$k}}" value="{{index $v 0}}">{{end}}
<label>Email <input name="fake_email" type="email" required></label>
<label><input name="fake_verified" type="checkbox" value="1" checked> Email verified</label>
<label><input name="fake_workspace" type="checkbox" value="1" checked> Managed by a company (Google Workspace)</label>
<button type="submit">Continue</button>
</form></main></body></html>`))

func (s *Server) authorizePage(w http.ResponseWriter, r *http.Request) {
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	_ = page.Execute(w, r.URL.Query())
}

func (s *Server) authorizeSubmit(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		http.Error(w, "bad form", http.StatusBadRequest)
		return
	}
	email := strings.TrimSpace(r.PostForm.Get("fake_email"))
	if email == "" {
		http.Error(w, "email required", http.StatusBadRequest)
		return
	}
	q := url.Values{}
	for _, k := range []string{"response_type", "client_id", "redirect_uri", "scope", "state", "nonce", "code_challenge", "code_challenge_method", "prompt"} {
		q.Set(k, r.PostForm.Get(k))
	}
	u := User{Subject: SubjectFor(email), Email: email, EmailVerified: r.PostForm.Get("fake_verified") == "1"}
	if r.PostForm.Get("fake_workspace") == "1" {
		if at := strings.LastIndex(email, "@"); at >= 0 {
			u.HD = strings.ToLower(email[at+1:]) // a Workspace account names its own domain
		}
	}
	code, err := s.issue(q, u, None)
	if err != nil {
		http.Error(w, err.Error(), http.StatusBadRequest)
		return
	}
	back, err := url.Parse(q.Get("redirect_uri"))
	if err != nil {
		http.Error(w, "bad redirect", http.StatusBadRequest)
		return
	}
	bq := back.Query()
	bq.Set("code", code)
	bq.Set("state", q.Get("state"))
	back.RawQuery = bq.Encode()
	http.Redirect(w, r, back.String(), http.StatusFound)
}

func (s *Server) token(w http.ResponseWriter, r *http.Request) {
	if err := r.ParseForm(); err != nil {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_request"})
		return
	}
	id, secret, basic := r.BasicAuth()
	if !basic {
		id, secret = r.PostForm.Get("client_id"), r.PostForm.Get("client_secret")
	}
	if id != s.ClientID || subtle.ConstantTimeCompare([]byte(secret), []byte(s.ClientSecret)) != 1 {
		writeJSON(w, http.StatusUnauthorized, map[string]string{"error": "invalid_client"})
		return
	}
	code := r.PostForm.Get("code")
	s.mu.Lock()
	g, ok := s.grants[code]
	delete(s.grants, code) // single use, even when the exchange fails
	s.mu.Unlock()
	sum := sha256.Sum256([]byte(r.PostForm.Get("code_verifier")))
	if r.PostForm.Get("grant_type") != "authorization_code" || !ok || g.clientID != id || g.redirect != r.PostForm.Get("redirect_uri") ||
		subtle.ConstantTimeCompare([]byte(g.challenge), []byte(base64.RawURLEncoding.EncodeToString(sum[:]))) != 1 {
		writeJSON(w, http.StatusBadRequest, map[string]string{"error": "invalid_grant"})
		return
	}
	tok, err := s.idToken(g)
	if err != nil {
		writeJSON(w, http.StatusInternalServerError, map[string]string{"error": "server_error"})
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{"access_token": "fake-access-token", "token_type": "Bearer", "expires_in": 3600, "id_token": tok})
}

func (s *Server) idToken(g grant) (string, error) {
	now := s.now()
	claims := map[string]any{
		"iss": s.URL, "aud": s.ClientID, "azp": s.ClientID, "sub": g.user.Subject, "email": g.user.Email,
		"email_verified": g.user.EmailVerified, "nonce": g.nonce, "iat": now.Unix(), "exp": now.Add(time.Hour).Unix(),
	}
	if g.user.HD != "" {
		claims["hd"] = g.user.HD
	}
	s.mu.Lock()
	signer := s.keys[len(s.keys)-1]
	s.mu.Unlock()
	header := map[string]any{"alg": "RS256", "kid": signer.kid, "typ": "JWT"}
	key := signer.key
	switch g.tamper {
	case WrongNonce:
		claims["nonce"] = g.nonce + "x"
	case WrongAudience:
		claims["aud"], claims["azp"] = "another-client", "another-client"
	case WrongIssuer:
		claims["iss"] = "https://evil.test"
	case Expired:
		claims["exp"] = now.Add(-time.Second).Unix()
	case BadSignature:
		key = s.other
	case UnknownKey:
		header["kid"] = "not-published"
	case SecondAudience:
		claims["aud"], claims["azp"] = []string{s.ClientID, "another-client"}, "another-client"
	case AlgNone:
		header["alg"] = "none"
	case AlgHS256:
		header["alg"] = "HS256"
	}
	hb, err := json.Marshal(header)
	if err != nil {
		return "", err
	}
	cb, err := json.Marshal(claims)
	if err != nil {
		return "", err
	}
	input := base64.RawURLEncoding.EncodeToString(hb) + "." + base64.RawURLEncoding.EncodeToString(cb)
	if g.tamper == AlgNone {
		return input + ".", nil
	}
	sum := sha256.Sum256([]byte(input))
	sig, err := rsa.SignPKCS1v15(rand.Reader, key, crypto.SHA256, sum[:])
	if err != nil {
		return "", err
	}
	return input + "." + base64.RawURLEncoding.EncodeToString(sig), nil
}

func writeJSON(w http.ResponseWriter, status int, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(v)
}
