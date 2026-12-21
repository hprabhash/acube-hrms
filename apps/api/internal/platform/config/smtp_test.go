package config

import (
	"errors"
	"fmt"
	"strings"
	"testing"
)

// Fictional values; no real server or credential.
func smtpEnv(extra map[string]string) map[string]string {
	m := map[string]string{
		"ACUBE_EMAIL_PROVIDER":          "smtp",
		"ACUBE_SMTP_HOST":               "smtp.acube.example",
		"ACUBE_SMTP_USERNAME":           "hr-portal",
		"ACUBE_SMTP_PASSWORD":           "smtp-s3cret-value",
		"ACUBE_SMTP_FROM":               "hr-portal@mail.acube.example",
		"ACUBE_DB_MAILER_URL":           "postgres://acube_mailer:mailer-s3cret@localhost:54329/acube?sslmode=disable",
		"ACUBE_MAILER_PRIVATE_KEY_FILE": "/run/secrets/mailer.asc",
	}
	for k, v := range extra {
		m[k] = v
	}
	return m
}

// IMP-172: no SMTP unless the operator chooses it; then STARTTLS on 587 by default, the sender's
// domain the only From domain, 60 a minute.
func TestSMTPIsOffByDefault(t *testing.T) {
	c, err := Load(env(nil))
	if err != nil || c.SMTP != nil {
		t.Fatalf("SMTP = %+v, %v", c.SMTP, err)
	}
	_, err = Load(env(map[string]string{"ACUBE_SMTP_HOST": "smtp.acube.example"}))
	if !errors.Is(err, ErrInvalid) || !strings.Contains(err.Error(), "ACUBE_EMAIL_PROVIDER=smtp") {
		t.Fatalf("a stray SMTP value: %v", err)
	}
}

func TestSMTPConfiguration(t *testing.T) {
	c, err := Load(env(smtpEnv(nil)))
	if err != nil {
		t.Fatal(err)
	}
	s := c.SMTP
	if s == nil || s.Host != "smtp.acube.example" || s.Port != 587 || s.Mode != "starttls" || s.Username != "hr-portal" ||
		s.Password.Reveal() != "smtp-s3cret-value" || s.FromName != "HR portal" || fmt.Sprint(s.FromDomains) != "[mail.acube.example]" ||
		s.MaxPerMinute != 60 || s.DBMailerURL.Reveal() == "" {
		t.Fatalf("SMTP = %+v", s)
	}
	for _, out := range []string{fmt.Sprintf("%v", *s), fmt.Sprintf("%+v", *s), fmt.Sprintf("%#v", *s)} {
		if strings.Contains(out, "smtp-s3cret-value") || strings.Contains(out, "mailer-s3cret") {
			t.Fatalf("a secret printed: %s", out)
		}
	}
	c, err = Load(env(smtpEnv(map[string]string{"ACUBE_SMTP_PORT": "465", "ACUBE_SMTP_FROM_DOMAINS": "mail.acube.example, Tidewater.example",
		"ACUBE_SMTP_MAX_PER_MINUTE": "120"})))
	if err != nil || c.SMTP.Mode != "tls" || fmt.Sprint(c.SMTP.FromDomains) != "[mail.acube.example tidewater.example]" || c.SMTP.MaxPerMinute != 120 {
		t.Fatalf("SMTP = %+v, %v", c.SMTP, err)
	}
}

// TLS is required, the credentials go together, the mailer connects as acube_mailer, and no error
// echoes a secret.
func TestSMTPRefusals(t *testing.T) {
	for name, over := range map[string]map[string]string{
		"no TLS":           {"ACUBE_SMTP_TLS": "none"},
		"no host":          {"ACUBE_SMTP_HOST": ""},
		"no sender":        {"ACUBE_SMTP_FROM": ""},
		"bad sender":       {"ACUBE_SMTP_FROM": "hr portal"},
		"half credentials": {"ACUBE_SMTP_PASSWORD": ""},
		"bad port":         {"ACUBE_SMTP_PORT": "70000"},
		"bad rate":         {"ACUBE_SMTP_MAX_PER_MINUTE": "0"},
		"bad domains":      {"ACUBE_SMTP_FROM_DOMAINS": "not a domain"},
		"mailer as owner":  {"ACUBE_DB_MAILER_URL": "postgres://acube_owner:mailer-s3cret@localhost:54329/acube?sslmode=disable"},
		"no key":           {"ACUBE_MAILER_PRIVATE_KEY_FILE": ""},
		"relative key":     {"ACUBE_MAILER_PRIVATE_KEY_FILE": "mailer.asc"},
		"protected key":    {"ACUBE_MAILER_PRIVATE_KEY_PASSPHRASE": "key-s3cret"},
		"line break":       {"ACUBE_SMTP_USERNAME": "hr\r\nportal"},
		"long name":        {"ACUBE_SMTP_FROM_NAME": strings.Repeat("n", 81)},
	} {
		_, err := Load(env(smtpEnv(over)))
		if !errors.Is(err, ErrInvalid) {
			t.Fatalf("%s: %v", name, err)
		}
		for _, secret := range []string{"smtp-s3cret-value", "mailer-s3cret", "key-s3cret"} {
			if strings.Contains(err.Error(), secret) {
				t.Fatalf("%s: the error holds a secret: %v", name, err)
			}
		}
	}
	// Production: the mailer's database needs verified TLS like every other pool.
	if _, err := Load(production(smtpEnv(nil))); err == nil || !strings.Contains(err.Error(), "ACUBE_DB_MAILER_URL") {
		t.Fatalf("production without verified TLS to the database: %v", err)
	}
}

// Z-55b: in AWS the secret store puts the mailer's key in the environment
// (ACUBE_MAILER_PRIVATE_KEY); elsewhere it may be a file. Exactly one of the two, and the key never
// prints.
func TestTheMailerKeyMayComeFromTheEnvironment(t *testing.T) {
	const key = "-----BEGIN PGP PRIVATE KEY BLOCK-----\nfictional\n-----END PGP PRIVATE KEY BLOCK-----"
	c, err := Load(env(smtpEnv(map[string]string{"ACUBE_MAILER_PRIVATE_KEY_FILE": "<unset>", "ACUBE_MAILER_PRIVATE_KEY": key})))
	if err != nil || c.SMTP.PrivateKey.Reveal() != key || c.SMTP.PrivateKeyFile != "" {
		t.Fatalf("SMTP = %+v, %v", c.SMTP, err)
	}
	if s := fmt.Sprintf("%v %+v %#v", *c.SMTP, *c.SMTP, *c.SMTP); strings.Contains(s, "fictional") {
		t.Fatalf("the key printed: %s", s)
	}
	for name, over := range map[string]map[string]string{
		"both":    {"ACUBE_MAILER_PRIVATE_KEY": key},
		"neither": {"ACUBE_MAILER_PRIVATE_KEY_FILE": "<unset>"},
	} {
		if _, err := Load(env(smtpEnv(over))); !errors.Is(err, ErrInvalid) || strings.Contains(err.Error(), "fictional") {
			t.Errorf("%s: %v, want ErrInvalid without the key", name, err)
		}
	}
}
