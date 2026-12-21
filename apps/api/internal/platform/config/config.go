// Package config loads and validates the API's configuration from the
// environment (.env.example names). It refuses development-only settings in
// production: fake providers, plain HTTP and databases without verified TLS.
// Secrets are wrapped so they never print (SECURITY_CONTROLS §7).
package config

import (
	"encoding/hex"
	"errors"
	"fmt"
	"net"
	"net/netip"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"

	"github.com/jackc/pgx/v5/pgconn"
)

// ErrInvalid wraps every validation failure.
var ErrInvalid = errors.New("config: invalid")

// Lookup reads one variable (os.LookupEnv in production, a map in tests).
type Lookup func(string) (string, bool)

// Environment is the deployment kind.
type Environment string

const (
	Development Environment = "development"
	Test        Environment = "test"
	Production  Environment = "production"
)

// Config is the validated configuration.
type Config struct {
	Env                    Environment
	HTTPAddr               string
	DBAppURL               Secret
	DBAuthURL              Secret
	DBPlatformURL          Secret
	AssertionKeyID         string
	AssertionKey           SecretBytes
	CSRFKey                SecretBytes
	RateLimitKey           SecretBytes
	FieldKEKID             string
	FieldKEK               SecretBytes // D4: development KEK; production uses key management (BR-INFRA-001)
	PublicOrigin           string
	HSTSMaxAge             int
	TrustedProxies         []netip.Prefix
	EmailProvider          string
	StorageProvider        string
	StorageLocalRoot       string
	StorageLocalSigningKey SecretBytes
	S3
	// ClamAVAddr is the ClamAV daemon (host:port) uploads are scanned by; required in production.
	ClamAVAddr string
	// Google is Google sign-in (IMP-148); nil unless the operator sets all three values.
	Google *Google
	// SMTP is the operator's SMTP server for the in-process mailer (IMP-172, IMP-173); nil unless
	// ACUBE_EMAIL_PROVIDER is smtp. Sending is still off per company until an org admin turns it on.
	SMTP *SMTP
}

// Google is the operator's Google sign-in client. The secret never prints.
type Google struct {
	ClientID     string
	ClientSecret Secret
	RedirectURL  string
	// IssuerOverride points the adapter at a test OpenID provider (loopback only); refused in
	// production. The linked identity is still recorded under Google's issuer.
	IssuerOverride string
}

// GoogleCallbackPath is the only callback path the server serves.
const GoogleCallbackPath = "/api/v1/auth/oidc/google/callback"

var (
	// Z-55b: "ses" and "resend" had no adapter, so choosing one started a deployment that sent no
	// email; production email goes over SMTP (SES SMTP in AWS, D-35).
	emailProviders   = map[string]bool{"fake": true, "smtp": true}
	storageProviders = map[string]bool{"local": true, "s3": true}
	// Development-only adapters that production must never select (IMP-030).
	devOnly = map[string]bool{"fake": true, "local": true}
)

// FromEnv loads from the process environment.
func FromEnv() (Config, error) { return Load(os.LookupEnv) }

// Load reads and validates; it reports every problem at once.
func Load(get Lookup) (Config, error) {
	var c Config
	var problems []string
	bad := func(name, why string) { problems = append(problems, name+": "+why) }
	str := func(name string) string { v, _ := get(name); return strings.TrimSpace(v) }
	required := func(name string) string {
		v := str(name)
		if v == "" {
			bad(name, "required")
		}
		return v
	}

	switch e := Environment(required("ACUBE_ENV")); e {
	case Development, Test, Production:
		c.Env = e
	case "":
	default:
		bad("ACUBE_ENV", "must be development, test or production")
	}
	prod := c.Env == Production

	c.HTTPAddr = str("ACUBE_HTTP_ADDR")
	if c.HTTPAddr == "" {
		c.HTTPAddr = "127.0.0.1:8080"
	}
	if _, _, err := net.SplitHostPort(c.HTTPAddr); err != nil {
		bad("ACUBE_HTTP_ADDR", "must be host:port")
	}

	dbURL := func(name, role string) Secret { return checkDBURL(required(name), name, role, prod, bad) }
	c.DBAppURL = dbURL("ACUBE_DB_APP_URL", "acube_app")
	c.DBAuthURL = dbURL("ACUBE_DB_AUTH_URL", "acube_auth")
	c.DBPlatformURL = dbURL("ACUBE_DB_PLATFORM_URL", "acube_platform")

	if v := str("ACUBE_HSTS_MAX_AGE_SECONDS"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 0 {
			bad("ACUBE_HSTS_MAX_AGE_SECONDS", "must be a whole number of seconds")
		}
		c.HSTSMaxAge = n
	} else if prod {
		bad("ACUBE_HSTS_MAX_AGE_SECONDS", "required in production (a deployment decision, SECURITY_CONTROLS §13)")
	}

	c.AssertionKeyID = required("ACUBE_ASSERTION_KEY_ID")
	c.AssertionKey = hexKey(str("ACUBE_ASSERTION_KEY_HEX"), "ACUBE_ASSERTION_KEY_HEX", bad)

	// A dedicated key: one key never serves two purposes.
	c.CSRFKey = hexKey(str("ACUBE_CSRF_KEY_HEX"), "ACUBE_CSRF_KEY_HEX", bad)
	if k := c.CSRFKey.Reveal(); len(k) > 0 && string(k) == string(c.AssertionKey.Reveal()) {
		bad("ACUBE_CSRF_KEY_HEX", "must differ from the assertion key")
	}
	c.RateLimitKey = hexKey(str("ACUBE_RATE_LIMIT_KEY_HEX"), "ACUBE_RATE_LIMIT_KEY_HEX", bad)
	if k := string(c.RateLimitKey.Reveal()); k != "" && (k == string(c.AssertionKey.Reveal()) || k == string(c.CSRFKey.Reveal())) {
		bad("ACUBE_RATE_LIMIT_KEY_HEX", "must differ from the assertion and CSRF keys")
	}
	c.FieldKEKID = required("ACUBE_FIELD_KEK_ID")
	if c.FieldKEKID != "" && !kekIDRE.MatchString(c.FieldKEKID) {
		bad("ACUBE_FIELD_KEK_ID", "must be 1 to 64 letters, digits, '.', '_' or '-'")
	}
	c.FieldKEK = hexKey(str("ACUBE_FIELD_KEK_HEX"), "ACUBE_FIELD_KEK_HEX", bad)
	if k := string(c.FieldKEK.Reveal()); k != "" {
		switch {
		case len(k) != 32:
			bad("ACUBE_FIELD_KEK_HEX", "must be exactly 64 hex characters (32 bytes, AES-256)")
		case k == string(c.AssertionKey.Reveal()) || k == string(c.CSRFKey.Reveal()) || k == string(c.RateLimitKey.Reveal()):
			bad("ACUBE_FIELD_KEK_HEX", "must differ from the assertion, CSRF and rate-limit keys")
		}
	}

	c.PublicOrigin = required("ACUBE_PUBLIC_ORIGIN")
	if c.PublicOrigin != "" {
		u, err := url.Parse(c.PublicOrigin)
		switch {
		case err != nil || (u.Scheme != "http" && u.Scheme != "https") || u.Host == "" ||
			(u.Path != "" && u.Path != "/") || u.RawQuery != "" || u.Fragment != "" || u.User != nil:
			bad("ACUBE_PUBLIC_ORIGIN", "must be an origin such as https://hrms.example")
		case prod && u.Scheme != "https":
			bad("ACUBE_PUBLIC_ORIGIN", "production requires https")
		default:
			c.PublicOrigin = u.Scheme + "://" + u.Host
		}
	}

	for _, s := range strings.Split(str("ACUBE_TRUSTED_PROXY_CIDRS"), ",") {
		if s = strings.TrimSpace(s); s == "" {
			continue
		}
		p, err := netip.ParsePrefix(s)
		if err != nil {
			bad("ACUBE_TRUSTED_PROXY_CIDRS", fmt.Sprintf("%q is not a CIDR", s))
			continue
		}
		c.TrustedProxies = append(c.TrustedProxies, p.Masked())
	}

	provider := func(name string, known map[string]bool) string {
		v := required(name)
		switch {
		case v == "":
		case !known[v]:
			bad(name, "unknown provider")
		case prod && devOnly[v]:
			bad(name, "production must not use the development-only "+v+" adapter")
		}
		return v
	}
	c.EmailProvider = provider("ACUBE_EMAIL_PROVIDER", emailProviders)
	c.StorageProvider = provider("ACUBE_STORAGE_PROVIDER", storageProviders)
	if c.StorageProvider == "local" {
		c.StorageLocalRoot = required("ACUBE_STORAGE_LOCAL_ROOT")
		if c.StorageLocalRoot != "" && !filepath.IsAbs(c.StorageLocalRoot) && !strings.HasPrefix(c.StorageLocalRoot, "/") {
			bad("ACUBE_STORAGE_LOCAL_ROOT", "must be an absolute path")
		}
		c.StorageLocalSigningKey = hexKey(str("ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX"), "ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX", bad)
	}

	c.S3 = loadS3(str, c.StorageProvider, prod, bad)
	c.ClamAVAddr = loadClamAV(str, prod, bad)
	c.Google = loadGoogle(str, c.PublicOrigin, prod, bad)
	c.SMTP = loadSMTP(str, c.EmailProvider, prod, bad)

	if len(problems) > 0 {
		return Config{}, fmt.Errorf("%w:\n  %s", ErrInvalid, strings.Join(problems, "\n  "))
	}
	return c, nil
}

// checkDBURL validates a runtime role's connection URL; the value is never echoed.
func checkDBURL(v, name, role string, prod bool, bad func(string, string)) Secret {
	if v == "" {
		return Secret{}
	}
	u, err := url.Parse(v)
	switch {
	case err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Host == "":
		bad(name, "must be a postgres:// URL")
	case u.User.Username() != role:
		bad(name, "must connect as "+role+" (never the owner or a superuser)")
	case len(u.Query()["sslmode"]) > 1:
		bad(name, "sslmode is given more than once")
	case prod && u.Query().Get("sslmode") != "verify-full":
		bad(name, "production requires sslmode=verify-full")
	case prod && !verifiedTLS(v):
		bad(name, "production requires verified TLS with no fallback")
	}
	return Secret{v}
}

var kekIDRE = regexp.MustCompile(`\A[A-Za-z0-9._-]{1,64}\z`)

// hexKey decodes a key of at least 32 bytes; the value is never echoed.
func hexKey(v, name string, bad func(string, string)) SecretBytes {
	if v == "" {
		bad(name, "required")
		return SecretBytes{}
	}
	b, err := hex.DecodeString(v)
	if err != nil || len(b) < 32 {
		bad(name, "must be at least 64 hex characters (32 bytes)")
		return SecretBytes{}
	}
	return SecretBytes{b}
}

// verifiedTLS checks what pgx will actually do with the URL: every attempt,
// fallbacks included, uses TLS that verifies the certificate and the host name.
func verifiedTLS(dsn string) bool {
	cfg, err := pgconn.ParseConfig(dsn)
	if err != nil || cfg.TLSConfig == nil || cfg.TLSConfig.InsecureSkipVerify || cfg.TLSConfig.ServerName == "" {
		return false
	}
	for _, f := range cfg.Fallbacks {
		if f.TLSConfig == nil || f.TLSConfig.InsecureSkipVerify {
			return false
		}
	}
	return true
}
