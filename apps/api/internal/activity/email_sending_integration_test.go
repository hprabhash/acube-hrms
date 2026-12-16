//go:build integration

package activity_test

import (
	"bytes"
	"log/slog"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp/smtptest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type emailSending struct {
	SmtpConfigured, Verified, SendingEnabled bool
	FromName, FromAddress, ReplyTo           *string
	CompanyName                              string
	DeploymentFrom                           *string
	FromDomains                              []string
	LastTest                                 *struct{ Status, RequestedAt string }
	Source                                   string
	SettingsVersion                          int
	Version                                  string
}

func getEmailSending(t *testing.T, e *apitest.Env, s apitest.Session) emailSending {
	t.Helper()
	return apitest.JSON[emailSending](t, e.Do(http.MethodGet, "/api/v1/email-sending", s, nil), 200)
}

func sendingBody(on bool, name, from, reply any) map[string]any {
	return map[string]any{"sendingEnabled": on, "fromName": name, "fromAddress": from, "replyTo": reply}
}

// IMP-172 (owner decision 2026-12-16 item 20): sending is off by default and cannot be turned on
// without the operator's SMTP; the sender is checked; a change is a version of area email, audited
// with the fields only.
func TestEmailSendingIsOffByDefault(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "es172@tenant-a.example", "Esha Admin")
	e.Grant(admin, "organization.settings.manage")
	s := e.SignIn("es172@tenant-a.example")

	g := getEmailSending(t, e, s)
	if g.SmtpConfigured || g.Verified || g.SendingEnabled || g.FromName != nil || g.FromAddress != nil || g.ReplyTo != nil || g.CompanyName != "Tenant A Pvt Ltd" ||
		g.DeploymentFrom != nil || len(g.FromDomains) != 0 || g.LastTest != nil || !strings.Contains(g.Source, "item 20") || g.SettingsVersion != 1 || g.Version == "" {
		t.Fatalf("default: %+v", g)
	}
	w := e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(true, nil, nil, nil), "If-Match", g.Version)
	if body := apitest.Status(t, w, 409, "on without SMTP"); !strings.Contains(body, "email_not_configured") {
		t.Fatalf("on without SMTP: %s", body)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/email-sending/test", s, nil), 409, "a test without SMTP")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(false, nil, nil, nil)), 428, "no If-Match")
	for field, body := range map[string]map[string]any{
		"/fromName":    sendingBody(false, "People\r\nBcc: someone@elsewhere.example", nil, nil),
		"/fromAddress": sendingBody(false, nil, "people@tenant-a.example, someone@elsewhere.example", nil),
		"/replyTo":     sendingBody(false, nil, nil, "not an address"),
	} {
		if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, body, "If-Match", g.Version), 422, field); !strings.Contains(b, field) {
			t.Fatalf("%s: %s", field, b)
		}
	}

	u := apitest.JSON[emailSending](t, e.Do(http.MethodPut, "/api/v1/email-sending", s,
		sendingBody(false, " Tenant A People Team ", nil, "people-desk@tenant-a.example"), "If-Match", g.Version), 200)
	if u.FromName == nil || *u.FromName != "Tenant A People Team" || u.ReplyTo == nil || u.SendingEnabled || u.Source != "Company setting" || u.SettingsVersion != 2 {
		t.Fatalf("saved: %+v", u)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(false, nil, nil, nil), "If-Match", g.Version), 412, "a stale version")
	if n := e.Count(`SELECT count(*) FROM policy_setting_versions WHERE tenant_id = $1 AND area = 'email'`, apitest.TenantA); n != 2 {
		t.Fatalf("versions: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'email.sending_updated' AND actor_user_id = $1
		AND details = '{"changed": "fromName,replyTo", "sendingEnabled": "false", "settingsVersion": "2"}'::jsonb`, admin); n != 1 {
		t.Fatalf("audited with the fields only: %d", n)
	}
	// The same values again: no version, no audit.
	apitest.JSON[emailSending](t, e.Do(http.MethodPut, "/api/v1/email-sending", s,
		sendingBody(false, "Tenant A People Team", nil, "people-desk@tenant-a.example"), "If-Match", u.Version), 200)
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'email.sending_updated'`); n != 1 {
		t.Fatalf("no change audited: %d", n)
	}

	// An org admin's lock refuses a change (IMP-152).
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/policy-settings/email/lock", s, map[string]any{"reason": "Sender agreed with HR"}), 200, "lock")
	if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(false, "Other", nil, nil), "If-Match", u.Version), 409, "locked"); !strings.Contains(b, "setting_locked") {
		t.Fatalf("locked: %s", b)
	}
}

// IMP-172 and IMP-173: with the operator's SMTP, a test email to the caller through the real SMTP
// client and an in-process sink (no real email); turning on needs the accepted test; the card reads
// the true state at each step; a new server needs a new test.
func TestEmailSendingWithSMTP(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "es172s@tenant-a.example", "Esha Admin")
	e.Grant(admin, "organization.settings.manage")
	s := e.SignIn("es172s@tenant-a.example")
	key := e.MailerKey()
	sink, err := smtptest.Start(smtptest.Options{Mode: smtptest.StartTLS, Username: "portal", Password: "sink-pass-172"})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = sink.Close() })
	e.SMTP(sink.Addr(), "hr-portal@mail.acube.example", "mail.acube.example")

	g := getEmailSending(t, e, s)
	if !g.SmtpConfigured || g.Verified || g.SendingEnabled || g.DeploymentFrom == nil || *g.DeploymentFrom != "hr-portal@mail.acube.example" ||
		strings.Join(g.FromDomains, ",") != "mail.acube.example" || g.LastTest != nil {
		t.Fatalf("SMTP, not tested: %+v", g)
	}
	if m := integrations(t, e, s)["email_delivery"]; m.Status != "not_configured" || m.Reason != "awaiting_test" || m.Email.Delivery != "smtp" {
		t.Fatalf("card before a test: %+v", m)
	}
	if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(true, nil, nil, nil), "If-Match", g.Version), 409, "on untested"); !strings.Contains(b, "email_not_verified") {
		t.Fatalf("on untested: %s", b)
	}
	if b := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(false, nil, "people@elsewhere.example", nil), "If-Match", g.Version), 422, "foreign domain"); !strings.Contains(b, "from_domain") {
		t.Fatalf("foreign domain: %s", b)
	}

	if r := apitest.JSON[struct{ Status string }](t, e.Do(http.MethodPost, "/api/v1/email-sending/test", s, nil), 200); r.Status != "queued" {
		t.Fatalf("test: %+v", r)
	}
	if g = getEmailSending(t, e, s); g.LastTest == nil || g.LastTest.Status != "queued" || g.Verified {
		t.Fatalf("queued test: %+v", g)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'email.test_requested' AND actor_user_id = $1`, admin); n != 1 {
		t.Fatalf("audited: %d", n)
	}

	// The mailer sends it over STARTTLS to the sink; the server's acceptance verifies it.
	dec, err := mailer.NewPGPDecrypter(key)
	if err != nil {
		t.Fatal(err)
	}
	snd, err := smtp.New(smtp.Config{Host: sink.Host(), Port: sink.Port(), Mode: smtp.StartTLS, Username: "portal", Password: "sink-pass-172",
		EnvelopeFrom: "hr-portal@mail.acube.example", DefaultFromName: "HR portal", FromDomains: []string{"mail.acube.example"},
		Origin: apitest.Origin, RootCAs: sink.RootCAs(), Timeout: 10 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	var logs bytes.Buffer
	m := &mailer.Mailer{Store: mailer.NewPGStore(e.D.Pool(t, testdb.Mailer)), Decrypter: dec, Sender: snd, Log: slog.New(slog.NewJSONHandler(&logs, nil))}
	if worked, err := m.RunOnce(t.Context()); !worked || err != nil {
		t.Fatalf("mailer: %v %v", worked, err)
	}
	msgs := sink.Messages()
	if len(msgs) != 1 || strings.Join(msgs[0].To, ",") != "es172s@tenant-a.example" || !msgs[0].TLS || msgs[0].Auth != "portal" ||
		!strings.Contains(msgs[0].Data, "Test email") || !strings.Contains(msgs[0].Data, "Tenant A Pvt Ltd") {
		t.Fatalf("sink: %+v", msgs)
	}
	if strings.Contains(logs.String(), "sink-pass-172") || strings.Contains(e.Logs(), "sink-pass-172") {
		t.Fatal("the SMTP password was logged")
	}
	g = getEmailSending(t, e, s)
	if !g.Verified || g.LastTest == nil || g.LastTest.Status != "accepted" {
		t.Fatalf("accepted test: %+v", g)
	}
	if c := integrations(t, e, s)["email_delivery"]; c.Status != "not_configured" || c.Reason != "company_off" {
		t.Fatalf("card tested, sending off: %+v", c)
	}

	on := apitest.JSON[emailSending](t, e.Do(http.MethodPut, "/api/v1/email-sending", s,
		sendingBody(true, "Tenant A People Team", "people@mail.acube.example", nil), "If-Match", g.Version), 200)
	if !on.SendingEnabled || on.FromAddress == nil || *on.FromAddress != "people@mail.acube.example" {
		t.Fatalf("on: %+v", on)
	}
	if c := integrations(t, e, s)["email_delivery"]; c.Status != "available" || c.Reason != "smtp_configured" || c.Email.Delivery != "smtp" {
		t.Fatalf("card on: %+v", c)
	}

	// Another server needs its own test; the card says so.
	e.SMTP("smtp.other.example:587", "hr-portal@mail.acube.example", "mail.acube.example")
	if g = getEmailSending(t, e, s); g.Verified || g.LastTest != nil {
		t.Fatalf("a new server: %+v", g)
	}
	if c := integrations(t, e, s)["email_delivery"]; c.Reason != "awaiting_test" {
		t.Fatalf("card for a new server: %+v", c)
	}
}

// IMP-172: the page and the test email are for all-branch settings managers only; Tenant B never
// sees Tenant A's settings or tests.
func TestEmailSendingPermission(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	e.SMTP("127.0.0.1:2525", "hr-portal@mail.acube.example", "mail.acube.example")
	branch := e.User(apitest.TenantA, "es172b@tenant-a.example", "Eshan Branch")
	e.GrantIn(branch, []string{headOffice}, "organization.settings.manage")
	hr := e.User(apitest.TenantA, "es172h@tenant-a.example", "Hema HR")
	e.Grant(hr, "employees.records.view", "employees.records.manage")
	for _, who := range []string{"es172b@tenant-a.example", "es172h@tenant-a.example"} {
		s := e.SignIn(who)
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/email-sending", s, nil), 403, who+" reads")
		apitest.Status(t, e.Do(http.MethodPut, "/api/v1/email-sending", s, sendingBody(false, nil, nil, nil), "If-Match", `"1"`), 403, who+" changes")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/email-sending/test", s, nil), 403, who+" tests")
	}
	if n := e.Count(`SELECT count(*) FROM email_test_sends`); n != 0 {
		t.Fatalf("refused tests recorded %d", n)
	}
	bAdmin := e.User(apitest.TenantB, "es172x@tenant-b.example", "Bina Admin")
	e.Grant(bAdmin, "organization.settings.manage")
	a := e.User(apitest.TenantA, "es172a@tenant-a.example", "Esha Admin")
	e.Grant(a, "organization.settings.manage")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/email-sending/test", e.SignIn("es172a@tenant-a.example"), nil), 200, "Tenant A tests")
	if g := getEmailSending(t, e, e.SignIn("es172x@tenant-b.example")); g.LastTest != nil || g.CompanyName == "Tenant A Pvt Ltd" {
		t.Fatalf("Tenant B sees Tenant A: %+v", g)
	}
}

// IMP-172: at most 5 test emails an hour per user, every attempt counted.
func TestEmailTestRateLimit(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	e.SMTP("127.0.0.1:2525", "hr-portal@mail.acube.example", "mail.acube.example")
	admin := e.User(apitest.TenantA, "es172r@tenant-a.example", "Esha Admin")
	e.Grant(admin, "organization.settings.manage")
	s := e.SignIn("es172r@tenant-a.example")
	for i := 0; i < 5; i++ {
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/email-sending/test", s, nil), 200, "a test within the limit")
	}
	w := e.Do(http.MethodPost, "/api/v1/email-sending/test", s, nil)
	apitest.Status(t, w, 429, "the sixth test")
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("429 without Retry-After")
	}
	if n := e.Count(`SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'email_test'`); n != 5 {
		t.Fatalf("queued tests: %d", n)
	}
}
