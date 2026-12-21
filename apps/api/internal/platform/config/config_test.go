package config

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"strings"
	"testing"
)

func env(over map[string]string) Lookup {
	base := map[string]string{
		"ACUBE_ENV":                           "development",
		"ACUBE_HTTP_ADDR":                     "127.0.0.1:8080",
		"ACUBE_DB_APP_URL":                    "postgres://acube_app:pw-app@localhost:54329/acube?sslmode=disable",
		"ACUBE_DB_AUTH_URL":                   "postgres://acube_auth:pw-auth@localhost:54329/acube?sslmode=disable",
		"ACUBE_DB_PLATFORM_URL":               "postgres://acube_platform:pw-plat@localhost:54329/acube?sslmode=disable",
		"ACUBE_ASSERTION_KEY_ID":              "dev-1",
		"ACUBE_CSRF_KEY_HEX":                  "efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef",
		"ACUBE_RATE_LIMIT_KEY_HEX":            "1212121212121212121212121212121212121212121212121212121212121212",
		"ACUBE_ASSERTION_KEY_HEX":             strings.Repeat("ab", 32),
		"ACUBE_FIELD_KEK_ID":                  "dev-kek-1",
		"ACUBE_FIELD_KEK_HEX":                 strings.Repeat("34", 32),
		"ACUBE_PUBLIC_ORIGIN":                 "http://localhost:3000",
		"ACUBE_TRUSTED_PROXY_CIDRS":           "",
		"ACUBE_EMAIL_PROVIDER":                "fake",
		"ACUBE_STORAGE_PROVIDER":              "local",
		"ACUBE_STORAGE_LOCAL_ROOT":            "/srv/acube-files",
		"ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": strings.Repeat("cd", 32),
	}
	for k, v := range over {
		if v == "<unset>" {
			delete(base, k)
		} else {
			base[k] = v
		}
	}
	return func(k string) (string, bool) { v, ok := base[k]; return v, ok }
}

func production(over map[string]string) Lookup {
	m := map[string]string{
		"ACUBE_ENV":                  "production",
		"ACUBE_DB_APP_URL":           "postgres://acube_app:pw-app@db.internal:5432/acube?sslmode=verify-full",
		"ACUBE_DB_AUTH_URL":          "postgres://acube_auth:pw-auth@db.internal:5432/acube?sslmode=verify-full",
		"ACUBE_DB_PLATFORM_URL":      "postgres://acube_platform:pw-plat@db.internal:5432/acube?sslmode=verify-full",
		"ACUBE_PUBLIC_ORIGIN":        "https://hrms.example",
		"ACUBE_STORAGE_PROVIDER":     "s3",
		"ACUBE_HSTS_MAX_AGE_SECONDS": "31536000",
		// Z-55b: S3 needs its bucket and region, and production its ClamAV scanner.
		"ACUBE_S3_BUCKET":   "acube-files-test",
		"ACUBE_S3_REGION":   "ap-south-1",
		"ACUBE_CLAMAV_ADDR": "clamav.internal:3310",
	}
	// Z-55b: production email is SMTP ("ses" had no adapter and is refused now).
	for k, v := range smtpEnv(map[string]string{"ACUBE_DB_MAILER_URL": "postgres://acube_mailer:pw-mail@db.internal:5432/acube?sslmode=verify-full"}) {
		m[k] = v
	}
	for k, v := range over {
		m[k] = v
	}
	return env(m)
}

func TestLoadAValidDevelopmentConfig(t *testing.T) {
	c, err := Load(env(nil))
	if err != nil {
		t.Fatal(err)
	}
	if c.Env != Development || c.HTTPAddr != "127.0.0.1:8080" || c.PublicOrigin != "http://localhost:3000" || c.EmailProvider != "fake" {
		t.Fatalf("config %+v", c)
	}
	if len(c.RateLimitKey.Reveal()) != 32 {
		t.Fatal("rate-limit key not decoded")
	}
	if len(c.CSRFKey.Reveal()) != 32 {
		t.Fatal("CSRF key not decoded")
	}
	if len(c.AssertionKey.Reveal()) != 32 || c.AssertionKeyID != "dev-1" {
		t.Fatal("assertion key not decoded")
	}
}

func TestEveryProblemIsReportedAtOnce(t *testing.T) {
	_, err := Load(env(map[string]string{"ACUBE_ENV": "staging-ish", "ACUBE_DB_APP_URL": "<unset>", "ACUBE_ASSERTION_KEY_HEX": "zz"}))
	if !errors.Is(err, ErrInvalid) {
		t.Fatalf("Load = %v, want ErrInvalid", err)
	}
	for _, want := range []string{"ACUBE_ENV", "ACUBE_DB_APP_URL", "ACUBE_ASSERTION_KEY_HEX"} {
		if !strings.Contains(err.Error(), want) {
			t.Errorf("error does not name %s: %v", want, err)
		}
	}
}

func TestInvalidValuesAreRefused(t *testing.T) {
	for name, over := range map[string]map[string]string{
		"short assertion key":                    {"ACUBE_ASSERTION_KEY_HEX": strings.Repeat("ab", 31)},
		"missing key id":                         {"ACUBE_ASSERTION_KEY_ID": ""},
		"wrong role in app URL":                  {"ACUBE_DB_APP_URL": "postgres://acube_owner:pw@localhost:54329/acube"},
		"superuser in auth URL":                  {"ACUBE_DB_AUTH_URL": "postgres://postgres:pw@localhost:54329/acube"},
		"not a postgres URL":                     {"ACUBE_DB_PLATFORM_URL": "mysql://acube_platform:pw@localhost/acube"},
		"origin with a path":                     {"ACUBE_PUBLIC_ORIGIN": "http://localhost:3000/app"},
		"origin not http":                        {"ACUBE_PUBLIC_ORIGIN": "ftp://localhost"},
		"bad CIDR":                               {"ACUBE_TRUSTED_PROXY_CIDRS": "10.0.0.0/8,not-a-cidr"},
		"unknown email provider":                 {"ACUBE_EMAIL_PROVIDER": "smtp-anything"},
		"relative storage root":                  {"ACUBE_STORAGE_LOCAL_ROOT": "files"},
		"short storage key":                      {"ACUBE_STORAGE_LOCAL_SIGNING_KEY_HEX": "abcd"},
		"missing rate-limit key":                 {"ACUBE_RATE_LIMIT_KEY_HEX": "<unset>"},
		"rate-limit key reused as CSRF key":      {"ACUBE_RATE_LIMIT_KEY_HEX": "efefefefefefefefefefefefefefefefefefefefefefefefefefefefefefefef"},
		"rate-limit key reused as assertion key": {"ACUBE_RATE_LIMIT_KEY_HEX": "abababababababababababababababababababababababababababababababab"},
		"missing CSRF key":                       {"ACUBE_CSRF_KEY_HEX": "<unset>"},
		"short CSRF key":                         {"ACUBE_CSRF_KEY_HEX": "abcd"},
		"CSRF key reused as assertion key":       {"ACUBE_CSRF_KEY_HEX": "abababababababababababababababababababababababababababababababab"},
		"bad listen address":                     {"ACUBE_HTTP_ADDR": "8080"},
		"missing field KEK":                      {"ACUBE_FIELD_KEK_HEX": "<unset>"},
		"missing field KEK ID":                   {"ACUBE_FIELD_KEK_ID": "<unset>"},
		"bad field KEK ID":                       {"ACUBE_FIELD_KEK_ID": "dev kek"},
		"short field KEK":                        {"ACUBE_FIELD_KEK_HEX": strings.Repeat("34", 31)},
		"long field KEK":                         {"ACUBE_FIELD_KEK_HEX": strings.Repeat("34", 33)},
		"field KEK reused as CSRF key":           {"ACUBE_FIELD_KEK_HEX": strings.Repeat("ef", 32)},
		"duplicate sslmode":                      {"ACUBE_DB_APP_URL": "postgres://acube_app:pw@localhost:54329/acube?sslmode=disable&sslmode=disable"},
		"negative HSTS":                          {"ACUBE_HSTS_MAX_AGE_SECONDS": "-1"},
		"HSTS not a number":                      {"ACUBE_HSTS_MAX_AGE_SECONDS": "a year"},
	} {
		if _, err := Load(env(over)); !errors.Is(err, ErrInvalid) {
			t.Errorf("%s: Load = %v, want ErrInvalid", name, err)
		}
	}
}

func TestProductionRefusesDevelopmentOnlySettings(t *testing.T) {
	if _, err := Load(production(nil)); err != nil {
		t.Fatalf("a correct production config is refused: %v", err)
	}
	for name, over := range map[string]map[string]string{
		"fake email":           {"ACUBE_EMAIL_PROVIDER": "fake"},
		"local storage":        {"ACUBE_STORAGE_PROVIDER": "local"},
		"plain HTTP origin":    {"ACUBE_PUBLIC_ORIGIN": "http://hrms.example"},
		"database without TLS": {"ACUBE_DB_APP_URL": "postgres://acube_app:pw@db.internal:5432/acube?sslmode=require"},
		"database TLS omitted": {"ACUBE_DB_AUTH_URL": "postgres://acube_auth:pw@db.internal:5432/acube"},
		"duplicate sslmode":    {"ACUBE_DB_APP_URL": "postgres://acube_app:pw@db.internal:5432/acube?sslmode=verify-full&sslmode=disable"},
		"no HSTS max-age":      {"ACUBE_HSTS_MAX_AGE_SECONDS": "<unset>"},
	} {
		if _, err := Load(production(over)); !errors.Is(err, ErrInvalid) {
			t.Errorf("production with %s: Load = %v, want ErrInvalid", name, err)
		}
	}
}

func TestSecretsNeverPrint(t *testing.T) {
	c, err := Load(env(nil))
	if err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	slog.New(slog.NewJSONHandler(&logs, nil)).Info("config", "config", c)
	// A secret logged on its own goes through LogValue, not JSON marshalling.
	slog.New(slog.NewTextHandler(&logs, nil)).Info("keys", "assertion", c.AssertionKey, "db", c.DBAppURL, "storage", c.StorageLocalSigningKey)
	slog.New(slog.NewJSONHandler(&logs, nil)).Info("keys", "assertion", c.AssertionKey, "db", c.DBAppURL)
	// Handlers escape raw bytes, so searching for them proves little: require the marker.
	for _, want := range []string{"assertion=[REDACTED]", "db=[REDACTED]", "storage=[REDACTED]", `"assertion":"[REDACTED]"`, `"db":"[REDACTED]"`} {
		if !strings.Contains(logs.String(), want) {
			t.Fatalf("log lacks %s: %s", want, logs.String())
		}
	}
	js, _ := json.Marshal(c)
	for _, out := range []string{fmt.Sprintf("%v", c), fmt.Sprintf("%+v", c), fmt.Sprintf("%#v", c), string(js), logs.String()} {
		for _, secret := range []string{"pw-app", "pw-auth", "pw-plat", strings.Repeat("ab", 32), strings.Repeat("cd", 32), strings.Repeat("ef", 32), strings.Repeat("12", 32),
			strings.Repeat("\xab", 32), strings.Repeat("\xcd", 32), // the raw key bytes
			fmt.Sprintf("%v", []byte(strings.Repeat("\xab", 32))), fmt.Sprintf("%v", []byte(strings.Repeat("\xcd", 32)))} {
			if strings.Contains(out, secret) {
				t.Fatalf("a secret is printed: %s", out)
			}
		}
	}
	if !strings.Contains(c.DBAppURL.Reveal(), "pw-app") {
		t.Fatal("Reveal must return the value")
	}
}

func TestFakeProvidersAllowedOutsideProduction(t *testing.T) {
	for _, e := range []string{"development", "test"} {
		if _, err := Load(env(map[string]string{"ACUBE_ENV": e})); err != nil {
			t.Errorf("%s with fakes: %v", e, err)
		}
	}
}
