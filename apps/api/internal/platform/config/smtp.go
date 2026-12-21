package config

import (
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
)

// SMTP is the deployment's outgoing email server (IMP-172; owner decision 2026-12-16 item 20).
// Every value is set at deploy time and never committed; the password and the mailer's database
// URL never print. Only with ACUBE_EMAIL_PROVIDER=smtp does the API process run the mailer loop.
type SMTP struct {
	Host string
	Port int
	// Mode is "starttls" or "tls": there is no plain-text mode.
	Mode     string
	Username string
	Password Secret
	// From is the envelope sender and the default From address; FromName the default name.
	From     string
	FromName string
	// FromDomains are the domains a company's own From address may use (verified for this server
	// with SPF, DKIM and DMARC); the domain of From when not set.
	FromDomains []string
	// MaxPerMinute is the deployment's send rate (60 when not set).
	MaxPerMinute int
	// DBMailerURL connects as acube_mailer, the only role that can claim the outbox.
	DBMailerURL Secret
	// PrivateKeyFile is the mailer's armored OpenPGP private key, outside the repository; or
	// PrivateKey holds the key itself, as the secret store puts it in the environment (Z-55b).
	// Exactly one is set.
	PrivateKeyFile string
	PrivateKey     Secret
	// RootCAFile optionally adds a private CA for the server's certificate (PEM).
	RootCAFile string
}

var (
	smtpHostRE   = regexp.MustCompile(`\A[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?\z`)
	smtpDomainRE = regexp.MustCompile(`\A[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?(\.[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?)+\z`)
	smtpAddrRE   = regexp.MustCompile("\\A[A-Za-z0-9!#$%&'*+/=?^_`{|}~.-]{1,64}@[A-Za-z0-9.-]{3,253}\\z")
)

// loadSMTP reads ACUBE_SMTP_*: all of the required values with ACUBE_EMAIL_PROVIDER=smtp, none
// without it (half a configuration is refused, never silently ignored).
func loadSMTP(str func(string) string, provider string, prod bool, bad func(name, why string)) *SMTP {
	names := []string{"ACUBE_SMTP_HOST", "ACUBE_SMTP_PORT", "ACUBE_SMTP_TLS", "ACUBE_SMTP_USERNAME", "ACUBE_SMTP_PASSWORD",
		"ACUBE_SMTP_FROM", "ACUBE_SMTP_FROM_NAME", "ACUBE_SMTP_FROM_DOMAINS", "ACUBE_SMTP_MAX_PER_MINUTE", "ACUBE_SMTP_ROOT_CA_FILE"}
	if provider != "smtp" {
		for _, n := range names {
			if str(n) != "" {
				bad(n, "set only with ACUBE_EMAIL_PROVIDER=smtp")
				break
			}
		}
		return nil
	}
	req := func(n string) string {
		v := str(n)
		if v == "" {
			bad(n, "required with ACUBE_EMAIL_PROVIDER=smtp")
		}
		return v
	}
	s := &SMTP{Host: req("ACUBE_SMTP_HOST"), Port: 587, Username: str("ACUBE_SMTP_USERNAME"), Password: Secret{v: str("ACUBE_SMTP_PASSWORD")},
		From: req("ACUBE_SMTP_FROM"), FromName: str("ACUBE_SMTP_FROM_NAME"), MaxPerMinute: 60,
		PrivateKeyFile: str("ACUBE_MAILER_PRIVATE_KEY_FILE"), PrivateKey: Secret{v: str("ACUBE_MAILER_PRIVATE_KEY")}, RootCAFile: str("ACUBE_SMTP_ROOT_CA_FILE")}
	if s.Host != "" && !smtpHostRE.MatchString(s.Host) {
		bad("ACUBE_SMTP_HOST", "must be a host name or address")
	}
	if v := str("ACUBE_SMTP_PORT"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 65535 {
			bad("ACUBE_SMTP_PORT", "must be 1 to 65535")
		}
		s.Port = n
	}
	switch v := str("ACUBE_SMTP_TLS"); v {
	case "":
		s.Mode = "starttls"
		if s.Port == 465 {
			s.Mode = "tls"
		}
	case "starttls", "tls":
		s.Mode = v
	default:
		bad("ACUBE_SMTP_TLS", "TLS is required: starttls or tls")
	}
	if (s.Username == "") != (s.Password.Reveal() == "") {
		bad("ACUBE_SMTP_USERNAME", "ACUBE_SMTP_USERNAME and ACUBE_SMTP_PASSWORD go together")
	}
	if strings.ContainsAny(s.Username+s.Password.Reveal()+s.FromName, "\r\n\x00") {
		bad("ACUBE_SMTP_USERNAME", "the SMTP values must not hold line breaks")
	}
	if s.FromName == "" {
		s.FromName = "HR portal"
	} else if len(s.FromName) > 80 {
		bad("ACUBE_SMTP_FROM_NAME", "at most 80 characters")
	}
	if s.From != "" {
		if !smtpAddrRE.MatchString(s.From) {
			bad("ACUBE_SMTP_FROM", "must be an email address")
		} else {
			_, d, _ := strings.Cut(s.From, "@")
			s.FromDomains = []string{strings.ToLower(d)}
		}
	}
	if v := str("ACUBE_SMTP_FROM_DOMAINS"); v != "" {
		s.FromDomains = nil
		for _, d := range strings.Split(v, ",") {
			d = strings.ToLower(strings.TrimSpace(d))
			if !smtpDomainRE.MatchString(d) {
				bad("ACUBE_SMTP_FROM_DOMAINS", "must be a comma-separated list of domains")
				break
			}
			s.FromDomains = append(s.FromDomains, d)
		}
	}
	if v := str("ACUBE_SMTP_MAX_PER_MINUTE"); v != "" {
		n, err := strconv.Atoi(v)
		if err != nil || n < 1 || n > 6000 {
			bad("ACUBE_SMTP_MAX_PER_MINUTE", "must be 1 to 6000")
		}
		s.MaxPerMinute = n
	}
	switch file, inline := s.PrivateKeyFile != "", s.PrivateKey.Reveal() != ""; {
	case file && inline:
		bad("ACUBE_MAILER_PRIVATE_KEY", "set either it or ACUBE_MAILER_PRIVATE_KEY_FILE, not both")
	case !file && !inline:
		bad("ACUBE_MAILER_PRIVATE_KEY_FILE", "required with ACUBE_EMAIL_PROVIDER=smtp (or ACUBE_MAILER_PRIVATE_KEY)")
	}
	s.DBMailerURL = checkDBURL(req("ACUBE_DB_MAILER_URL"), "ACUBE_DB_MAILER_URL", "acube_mailer", prod, bad)
	for _, f := range []struct{ name, path string }{{"ACUBE_MAILER_PRIVATE_KEY_FILE", s.PrivateKeyFile}, {"ACUBE_SMTP_ROOT_CA_FILE", s.RootCAFile}} {
		if f.path != "" && !filepath.IsAbs(f.path) && !strings.HasPrefix(f.path, "/") {
			bad(f.name, "must be an absolute path")
		}
	}
	if str("ACUBE_MAILER_PRIVATE_KEY_PASSPHRASE") != "" {
		bad("ACUBE_MAILER_PRIVATE_KEY_PASSPHRASE", "not supported: keep the private key unprotected in the secret store (the mailer refuses a protected key)")
	}
	return s
}
