//go:build integration

// Package apitest builds the whole API (every module, internal/serve) over a fresh copy of the
// synthetic test database, for the modules' integration tests and the browser-test and demo
// servers. Synthetic data and keys only; nothing here is compiled into the API.
package apitest

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/demodata"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/config"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/fieldcrypt"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/server"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google/googlefake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/scanfake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage/storagelocal"
	"github.com/hprabhash/acube-hrms/apps/api/internal/serve"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Fixture identities (db/tests/_fixtures.sql) and their password.
const (
	Origin   = "https://hrms.test"
	TenantA  = "00000000-0000-7000-8000-00000000000a"
	TenantB  = "00000000-0000-7000-8000-00000000000b"
	UserA1   = "00000000-0000-7000-8000-0000000000a1"
	UserB1   = "00000000-0000-7000-8000-0000000000b1"
	Password = "Correct-Horse-Battery-9"
)

// FastParams keeps Argon2id cheap in tests.
var FastParams = password.Params{MemoryKiB: 1024, Iterations: 1, Parallelism: 1}

// Env is one API over one test database.
type Env struct {
	T *testing.T
	D *testdb.DB
	H http.Handler
	// Fields is the API's field cipher, for tests that check what was stored encrypted.
	Fields *fieldcrypt.Cipher
	// Store is the local storage adapter under a temporary directory, its clock moved by
	// StorageLater; Scanner is the test scanner (EICAR only), which ScannerDown takes offline.
	Store   *storagelocal.Store
	Scanner *SwitchScanner
	skew    atomic.Int64
	// Google is the local test OpenID provider the API's Google sign-in uses; nil without Google.
	Google *googlefake.Server
	// Email is the operator's SMTP set-up the API sees (IMP-172): empty until SMTP sets it.
	Email *email.Deployment
	// Demo loads demo data into demo companies (D-86).
	Demo *demodata.Loader
	// origin is the public origin the API answers; Do sends it.
	origin string
	mu     sync.Mutex
	lg     bytes.Buffer
}

func (e *Env) Write(p []byte) (int, error) { e.mu.Lock(); defer e.mu.Unlock(); return e.lg.Write(p) }

// Logs is everything the API logged.
func (e *Env) Logs() string { e.mu.Lock(); defer e.mu.Unlock(); return e.lg.String() }

func repoRoot() string {
	_, file, _, _ := runtime.Caller(0)
	return filepath.Join(filepath.Dir(file), "..", "..", "..", "..")
}

// New builds the API for the test origin.
func New(t *testing.T) *Env { t.Helper(); return NewFor(t, Origin) }

// NewFor builds the API for another public origin (the web app's, in browser tests). Google sign-in
// is configured against a local test provider (googlefake): no network, no real credentials.
func NewFor(t *testing.T, origin string) *Env { t.Helper(); return build(t, origin, true) }

// NewWithoutGoogle builds the API as a server the operator has not configured for Google.
func NewWithoutGoogle(t *testing.T) *Env { t.Helper(); return build(t, Origin, false) }

func build(t *testing.T, origin string, withGoogle bool) *Env {
	t.Helper()
	e := &Env{T: t, D: testdb.New(t), origin: origin, Email: &email.Deployment{}}
	sql, err := os.ReadFile(filepath.Join(repoRoot(), "db", "security", "install-approved-parameters.sql"))
	if err != nil {
		t.Fatal(err)
	}
	e.Exec(string(sql))
	key := bytes.Repeat([]byte{0x11}, 32)
	e.Exec(`SELECT app.install_assertion_key('test1', $1)`, key)
	for _, u := range []string{UserA1, UserB1} {
		e.SetPassword(u, Password)
	}
	signer, err := identity.New("test1", key, time.Minute)
	if err != nil {
		t.Fatal(err)
	}
	c, err := contract.Load()
	if err != nil {
		t.Fatal(err)
	}
	kek, err := fieldcrypt.NewLocal("test-kek", bytes.Repeat([]byte{0x34}, 32))
	if err != nil {
		t.Fatal(err)
	}
	e.Fields = fieldcrypt.New(kek)
	log := slog.New(slog.NewJSONHandler(e, nil))
	auth := e.D.Pool(t, testdb.Auth)
	h := &authn.Handlers{
		Auth:           db.NewAuth(auth),
		Tenant:         db.NewTenant(e.D.Pool(t, testdb.App)),
		Signer:         signer,
		Limiter:        ratelimit.New(bytes.Repeat([]byte{0x12}, 32), db.NewRateLimitCounter(auth)),
		CSRFKey:        bytes.Repeat([]byte{0xef}, 32),
		Fields:         e.Fields,
		PasswordParams: FastParams,
		Log:            log,
	}
	if withGoogle {
		h.Google = e.startGoogle(origin)
	}
	store, err := storagelocal.New(t.TempDir(), origin+server.StoragePath, bytes.Repeat([]byte{0x56}, 32),
		func() time.Time { return time.Now().Add(time.Duration(e.skew.Load())) })
	if err != nil {
		t.Fatal(err)
	}
	e.Store, e.Scanner = store, &SwitchScanner{}
	providers := serve.Providers{Storage: store, Scanner: e.Scanner, Platform: db.NewPlatform(e.D.Pool(t, testdb.Platform)), Email: e.Email}
	e.Demo = serve.NewDemoLoader(h, providers, c, store.Handler(), origin)
	t.Cleanup(e.Demo.Close)
	providers.Demo = e.Demo
	e.H = server.Handler(server.Options{PublicOrigin: origin, Log: log, Storage: store.Handler(), Devices: devices.Handler(h.Auth, log),
		API: api.Routes(serve.New(h, providers), c, log)})
	return e
}

// GoogleClientID is the test provider's client; never a real Google client.
const GoogleClientID = "acube-test-client"

func (e *Env) startGoogle(origin string) *authn.Google {
	t := e.T
	fake, err := googlefake.Start(GoogleClientID, "test-only-client-secret")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(fake.Close)
	redirect := origin + config.GoogleCallbackPath
	p, err := google.New(google.Config{ClientID: GoogleClientID, ClientSecret: "test-only-client-secret", RedirectURIs: []string{redirect},
		DiscoveryIssuer: fake.URL, HTTPClient: fake.Client()})
	if err != nil {
		t.Fatal(err)
	}
	e.Google = fake
	return &authn.Google{Provider: p, RedirectURI: redirect}
}

// StorageLater moves the storage adapter's clock forward, so pre-signed URLs expire.
func (e *Env) StorageLater(d time.Duration) { e.skew.Add(int64(d)) }

// SwitchScanner is scanfake (EICAR only) that can be taken offline, as a scanner outage.
type SwitchScanner struct{ down atomic.Bool }

// Down takes the scanner offline (true) or back (false).
func (s *SwitchScanner) Down(v bool) { s.down.Store(v) }

// Scan implements scan.Scanner.
func (s *SwitchScanner) Scan(ctx context.Context, r io.Reader, size int64) (scan.Result, error) {
	if s.down.Load() {
		return scan.Result{}, scan.ErrUnavailable
	}
	return scanfake.New().Scan(ctx, r, size)
}

// Raw sends a request to an absolute URL the API handed out (a pre-signed storage URL),
// without a session, with the headers given as name, value pairs.
func (e *Env) Raw(method, rawURL string, body []byte, headers ...string) *httptest.ResponseRecorder {
	e.T.Helper()
	u, err := url.Parse(rawURL)
	if err != nil {
		e.T.Fatal(err)
	}
	r := httptest.NewRequest(method, u.RequestURI(), bytes.NewReader(body))
	for i := 0; i+1 < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	r.RemoteAddr = "198.51.100.7:4242"
	w := httptest.NewRecorder()
	e.H.ServeHTTP(w, r)
	return w
}

// Exec runs SQL as the database owner (bypassing row-level security), for test set-up.
func (e *Env) Exec(sql string, args ...any) {
	e.T.Helper()
	if _, err := e.D.Owner(e.T).Exec(context.Background(), sql, args...); err != nil {
		e.T.Fatalf("%s: %v", sql, err)
	}
}

// Count runs a counting query as the owner.
func (e *Env) Count(sql string, args ...any) int {
	e.T.Helper()
	var n int
	if err := e.D.Owner(e.T).QueryRow(context.Background(), sql, args...).Scan(&n); err != nil {
		e.T.Fatalf("%s: %v", sql, err)
	}
	return n
}

// Notified lists the lower-cased emails of the recipients of every notification of type typ, one
// per notification, sorted (IMP-135 recipient tests).
func (e *Env) Notified(typ string) string {
	e.T.Helper()
	var s string
	if err := e.D.Owner(e.T).QueryRow(context.Background(), `SELECT coalesce(string_agg(lower(u.email), ',' ORDER BY lower(u.email)), '')
		FROM notifications n JOIN users u ON u.tenant_id = n.tenant_id AND u.id = n.recipient_user_id WHERE n.notification_type = $1`, typ).Scan(&s); err != nil {
		e.T.Fatal(err)
	}
	return s
}

// WantNotified fails unless the recipients of typ are exactly want (Notified's form).
func (e *Env) WantNotified(typ, want string) {
	e.T.Helper()
	if got := e.Notified(typ); got != want {
		e.T.Fatalf("%s notified %q, want %q", typ, got, want)
	}
}

// LogsMention lists the values that the API's logs carry as numbers of their own (MentionsNumber),
// for the checks that no amount reaches the logs (SEC-005).
func (e *Env) LogsMention(values ...string) []string {
	logs := e.Logs()
	var out []string
	for _, v := range values {
		if MentionsNumber(logs, v) {
			out = append(out, v)
		}
	}
	return out
}

// MentionsNumber reports whether text holds v as a number of its own: not inside a longer
// number, an identifier or a timestamp's fraction. A plain substring check failed by chance
// when a log line's time read "…:51.951339+05:30" and the amount was 95133 (IMP-123 finding).
func MentionsNumber(text, v string) bool {
	return regexp.MustCompile(`(?:^|[^0-9A-Za-z.])` + regexp.QuoteMeta(v) + `(?:[^0-9A-Za-z]|$)`).MatchString(text)
}

// SetPassword gives a user a password.
func (e *Env) SetPassword(userID, pw string) {
	e.T.Helper()
	hash, err := FastParams.Hash(pw)
	if err != nil {
		e.T.Fatal(err)
	}
	e.Exec(`INSERT INTO password_credentials (user_id, tenant_id, password_hash)
	        SELECT id, tenant_id, $2 FROM users WHERE id = $1
	        ON CONFLICT (user_id) DO UPDATE SET password_hash = EXCLUDED.password_hash`, userID, hash)
}

// Grant gives a user a new role in their company holding the codes (scope all, all branches).
func (e *Env) Grant(userID string, codes ...string) {
	e.T.Helper()
	var roleID string
	err := e.D.Owner(e.T).QueryRow(context.Background(), `INSERT INTO roles (tenant_id, key, name, is_system, requires_two_step)
		SELECT tenant_id, 'test_' || translate(substr(md5(random()::text), 1, 12), '0123456789', 'ghijklmnop'), 'Test role', false, false FROM users WHERE id = $1 RETURNING id`, userID).Scan(&roleID)
	if err != nil {
		e.T.Fatal(err)
	}
	for _, c := range codes {
		e.Exec(`INSERT INTO role_permissions (tenant_id, role_id, permission_code, grant_kind) SELECT tenant_id, $1, $2, 'use' FROM roles WHERE id = $1`, roleID, c)
	}
	e.Exec(`INSERT INTO user_roles (tenant_id, user_id, role_id, all_branches, granted_by) SELECT tenant_id, $1, $2, true, $1 FROM users WHERE id = $1`, userID, roleID)
}

// User adds an active user with the fixture password to a company and returns its id.
func (e *Env) User(tenantID, email, name string) string {
	e.T.Helper()
	var id string
	if err := e.D.Owner(e.T).QueryRow(context.Background(), `INSERT INTO users (tenant_id, email, display_name, status) VALUES ($1, $2, $3, 'active') RETURNING id`,
		tenantID, email, name).Scan(&id); err != nil {
		e.T.Fatal(err)
	}
	e.SetPassword(id, Password)
	return id
}

// Session is a signed-in browser: its cookie value and CSRF token.
type Session struct{ Token, CSRF string }

// SignIn signs a user in with the fixture password.
func (e *Env) SignIn(identifier string) Session {
	e.T.Helper()
	w := e.Do(http.MethodPost, "/api/v1/auth/sign-in", Session{}, map[string]any{"identifier": identifier, "password": Password})
	var body struct{ Session struct{ CsrfToken string } }
	_ = json.Unmarshal(w.Body.Bytes(), &body)
	for _, c := range w.Result().Cookies() {
		if c.Name == "__Host-acube_session" && w.Code == 200 {
			return Session{Token: c.Value, CSRF: body.Session.CsrfToken}
		}
	}
	e.T.Fatalf("sign-in for %s failed: %d %s", identifier, w.Code, w.Body.String())
	return Session{}
}

// Do sends a request as the session (CSRF header included for unsafe methods). body is JSON
// unless nil; headers are name, value pairs.
func (e *Env) Do(method, path string, s Session, body any, headers ...string) *httptest.ResponseRecorder {
	e.T.Helper()
	var rd io.Reader
	if body != nil {
		b, err := json.Marshal(body)
		if err != nil {
			e.T.Fatal(err)
		}
		rd = bytes.NewReader(b)
	}
	r := httptest.NewRequest(method, path, rd)
	if body != nil {
		r.Header.Set("Content-Type", "application/json")
	}
	r.Header.Set("Origin", e.origin)
	r.RemoteAddr = "198.51.100.7:4242"
	if s.Token != "" {
		r.AddCookie(&http.Cookie{Name: "__Host-acube_session", Value: s.Token})
		if method != http.MethodGet && method != http.MethodHead {
			r.Header.Set("X-CSRF-Token", s.CSRF)
		}
	}
	for i := 0; i+1 < len(headers); i += 2 {
		r.Header.Set(headers[i], headers[i+1])
	}
	w := httptest.NewRecorder()
	e.H.ServeHTTP(w, r)
	return w
}

// JSON decodes a response body, failing the test on a status other than want.
func JSON[T any](t *testing.T, w *httptest.ResponseRecorder, want int) T {
	t.Helper()
	var v T
	if w.Code != want {
		t.Fatalf("status %d, want %d: %s", w.Code, want, w.Body.String())
	}
	if err := json.Unmarshal(w.Body.Bytes(), &v); err != nil {
		t.Fatalf("decode: %v: %s", err, w.Body.String())
	}
	return v
}

// Status fails the test unless the response has the status; it returns the body for messages.
func Status(t *testing.T, w *httptest.ResponseRecorder, want int, what string) string {
	t.Helper()
	if w.Code != want {
		t.Fatalf("%s: status %d, want %d: %s", what, w.Code, want, strings.TrimSpace(w.Body.String()))
	}
	return w.Body.String()
}

// Must is fmt.Sprintf for paths.
func Path(format string, args ...any) string { return fmt.Sprintf(format, args...) }

// SMTP makes the API see an SMTP server set up by the operator (IMP-172): its host:port, the
// deployment's sender and the domains a company's From address may use. Nothing is sent by this;
// tests that send run the mailer against an in-process sink (smtptest).
func (e *Env) SMTP(server, from string, domains ...string) {
	*e.Email = email.Deployment{Server: server, DefaultFrom: from, FromDomains: domains}
}
