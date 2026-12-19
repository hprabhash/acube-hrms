//go:build integration

package activity_test

import (
	"bytes"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

type integration struct {
	Key, Name, Category, Status, Reason, Source string
	Google                                      *struct {
		Configured, Allowed bool
		LinkedUsers         int
	}
	Email *struct {
		Delivery   string
		Days       int
		Deliveries struct {
			Queued, Accepted, Delivered, Bounced, Failed, Suppressed int
			SuppressedBy                                             map[string]int
		}
	}
	BankAdvice *struct {
		Format      string
		CanOpenRuns bool
	}
}

func integrations(t *testing.T, e *apitest.Env, s apitest.Session) map[string]integration {
	t.Helper()
	list := apitest.JSON[struct{ Data []integration }](t, e.Do(http.MethodGet, "/api/v1/integrations", s, nil), 200)
	out := map[string]integration{}
	for _, i := range list.Data {
		out[i.Key] = i
	}
	return out
}

// IMP-150 (ADM-001): the catalogue is fixed; every state is true; nothing is "connected" without
// configuration; each card that is not available carries its reason and source.
func TestIntegrationsCatalogue(t *testing.T) {
	e := apitest.NewWithoutGoogle(t)
	admin := e.User(apitest.TenantA, "int150@tenant-a.example", "Ira Admin")
	e.Grant(admin, "organization.settings.manage")
	s := e.SignIn("int150@tenant-a.example")

	got := integrations(t, e, s)
	want := []string{"google_sign_in", "email_delivery", "bank_advice", "microsoft_sign_in", "microsoft_teams", "slack", "essl_biometric", "hdfc_salary_file", "traces", "jira_cloud"}
	if len(got) != len(want) {
		t.Fatalf("catalogue: %d entries, want %d: %+v", len(got), len(want), got)
	}
	for _, k := range want {
		i, ok := got[k]
		if !ok || i.Name == "" || i.Source == "" || i.Reason == "" {
			t.Fatalf("%s: %+v", k, i)
		}
	}
	// Without the operator's Google client: not configured, and the switch is not offered as on.
	if g := got["google_sign_in"]; g.Status != "not_configured" || g.Reason != "operator_setup" || g.Google == nil || g.Google.Configured {
		t.Fatalf("google: %+v %+v", g, g.Google)
	}
	// No mailer key: email is not configured; nothing claims to be connected.
	if m := got["email_delivery"]; m.Status != "not_configured" || m.Reason != "operator_setup" || m.Email == nil || m.Email.Delivery != "none" || m.Email.Days != 7 {
		t.Fatalf("email: %+v", m)
	}
	if b := got["bank_advice"]; b.Status != "available" || b.Reason != "generic_export" || b.Source != "PAY-011" || b.BankAdvice == nil || b.BankAdvice.Format != "generic" || b.BankAdvice.CanOpenRuns {
		t.Fatalf("bank advice without payroll rights: %+v %+v", b, b.BankAdvice)
	}
	// IMP-153: the owner decided the first release (2026-12-16, item 20): eSSL, the HDFC file and
	// Teams/Slack are not in it; TRACES keeps its reason.
	const first = "not_in_first_release Owner decision 2026-12-16 (item 20)"
	for k, want := range map[string]string{"microsoft_sign_in": "deferred AUTH-015", "microsoft_teams": first, "slack": first,
		"essl_biometric": first, "hdfc_salary_file": first, "traces": "blocked BR-INT-001", "jira_cloud": "not_planned TIME-002"} {
		if i := got[k]; i.Status != "not_available" || i.Reason+" "+i.Source != want || i.Google != nil || i.Email != nil || i.BankAdvice != nil {
			t.Fatalf("%s: %+v, want not_available %s", k, i, want)
		}
	}

	// With a mailer key: the demo console, with this company's last 7 days by state.
	e.MailerKey()
	e.Exec(`INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, category, title, link_path) VALUES
		('00000000-0000-7000-8000-0000000150f1', $1, $2, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll'),
		('00000000-0000-7000-8000-0000000150f2', $1, $2, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll'),
		('00000000-0000-7000-8000-0000000150f3', $1, $2, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll'),
		('00000000-0000-7000-8000-0000000150f4', $3, $4, 'loan.approved', 'payroll', 'Your loan was approved', '/me/payroll')`,
		apitest.TenantA, admin, apitest.TenantB, apitest.UserB1)
	e.Exec(`INSERT INTO notification_deliveries (tenant_id, notification_id, channel, status, last_error) VALUES
		($1, '00000000-0000-7000-8000-0000000150f1', 'email', 'accepted', NULL),
		($1, '00000000-0000-7000-8000-0000000150f2', 'email', 'suppressed', 'preference'),
		($1, '00000000-0000-7000-8000-0000000150f3', 'email', 'queued', NULL),
		($2, '00000000-0000-7000-8000-0000000150f4', 'email', 'failed', NULL)`, apitest.TenantA, apitest.TenantB)
	m := integrations(t, e, s)["email_delivery"]
	if m.Status != "available" || m.Reason != "console_demo" || m.Email.Delivery != "console" {
		t.Fatalf("email with a key: %+v", m)
	}
	d := m.Email.Deliveries
	if d.Accepted != 1 || d.Queued != 1 || d.Suppressed != 1 || d.Failed != 0 || d.SuppressedBy["preference"] != 1 || d.SuppressedBy["notConfigured"] != 0 {
		t.Fatalf("this company's deliveries only: %+v", d)
	}

	// A payroll runs viewer (all branches) may open the runs from the bank advice card.
	e.Grant(admin, "payroll.runs.view")
	if b := integrations(t, e, s)["bank_advice"]; !b.BankAdvice.CanOpenRuns {
		t.Fatalf("bank advice with payroll rights: %+v", b.BankAdvice)
	}
}

// IMP-150: Google configured by the operator; the card follows the company switch and its domain
// list (D-36b), and counts the company's linked users.
func TestIntegrationsGoogle(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "int150g@tenant-a.example", "Ira Admin")
	e.Grant(admin, "organization.settings.manage")
	s := e.SignIn("int150g@tenant-a.example")
	e.Exec(`INSERT INTO external_identities (tenant_id, user_id, issuer, subject, email_at_link) VALUES ($1, $2, 'https://accounts.google.com', 'google-subject-int150', 'int150g@tenant-a.example')`,
		apitest.TenantA, admin)

	// D-36b: with no company domain listed, Google is not available.
	g := integrations(t, e, s)["google_sign_in"]
	if g.Status != "not_configured" || g.Reason != "no_domains" || !g.Google.Configured || !g.Google.Allowed {
		t.Fatalf("google with no domain: %+v %+v", g, g.Google)
	}
	e.Exec(`UPDATE organization_settings SET google_sign_in_domains = '{tenant-a.example}' WHERE tenant_id = $1`, apitest.TenantA)
	g = integrations(t, e, s)["google_sign_in"]
	if g.Status != "available" || g.Reason != "in_use" || g.Source != "AUTH-002" || !g.Google.Configured || !g.Google.Allowed || g.Google.LinkedUsers != 1 {
		t.Fatalf("google on: %+v %+v", g, g.Google)
	}
	e.Exec(`UPDATE organization_settings SET google_sign_in_allowed = false WHERE tenant_id = $1`, apitest.TenantA)
	g = integrations(t, e, s)["google_sign_in"]
	if g.Status != "not_configured" || g.Reason != "company_off" || !g.Google.Configured || g.Google.Allowed {
		t.Fatalf("google off by the company: %+v %+v", g, g.Google)
	}
}

// IMP-150: the page and the test email are for all-branch settings managers only.
func TestIntegrationsPermission(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	branch := e.User(apitest.TenantA, "int150b@tenant-a.example", "Ishan Branch")
	e.GrantIn(branch, []string{headOffice}, "organization.settings.manage")
	hr := e.User(apitest.TenantA, "int150h@tenant-a.example", "Hema HR")
	e.Grant(hr, "employees.records.view", "employees.records.manage")
	pay := e.User(apitest.TenantA, "int150p@tenant-a.example", "Pari Payroll")
	e.Grant(pay, "payroll.runs.view", "payroll.runs.manage")
	for _, who := range []string{"int150b@tenant-a.example", "int150h@tenant-a.example", "int150p@tenant-a.example"} {
		s := e.SignIn(who)
		apitest.Status(t, e.Do(http.MethodGet, "/api/v1/integrations", s, nil), 403, who+" lists integrations")
		apitest.Status(t, e.Do(http.MethodPost, "/api/v1/notification-settings/templates/loan.approved/test", s, nil), 403, who+" sends a test")
	}
	if n := e.Count(`SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test'`); n != 0 {
		t.Fatalf("refused tests queued %d emails", n)
	}
}

// IMP-150 (ADM-001 "Send test"): the template, with sample values, to the caller alone; no
// notification; audited with the type only; 5 an hour per user.
func TestSendTemplateTest(t *testing.T) {
	e := apitest.New(t)
	admin := e.User(apitest.TenantA, "int150t@tenant-a.example", "Ira Admin")
	e.Grant(admin, "organization.settings.manage")
	s := e.SignIn("int150t@tenant-a.example")
	test := func(typ string) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/notification-settings/templates/"+typ+"/test", s, nil)
	}

	// No outgoing email set up: nothing is queued.
	if body := apitest.Status(t, test("loan.approved"), 409, "no mailer key"); !strings.Contains(body, "email_not_configured") {
		t.Fatalf("no mailer key: %s", body)
	}
	key := e.MailerKey()

	// The saved subject is used, with the sample first name and the company's name.
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/notification-settings", s, map[string]any{"templates": []map[string]any{{
		"notificationType": "loan.approved", "subject": "{first_name}, news from {company}", "intro": "Hi {first_name}.", "enabled": true}}}), 200, "save template")
	if r := apitest.JSON[struct{ Delivery string }](t, test("loan.approved"), 200); r.Delivery != "console" {
		t.Fatalf("delivery: %+v", r)
	}
	if n := e.Count(`SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test' AND user_id = $1`, admin); n != 1 {
		t.Fatalf("outbox rows to the caller: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM notifications WHERE recipient_user_id = $1`, admin); n != 0 {
		t.Fatalf("a test writes no notification: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'notification.template_tested' AND actor_user_id = $1 AND details = '{"notificationType": "loan.approved"}'::jsonb`, admin); n != 1 {
		t.Fatalf("audited with the type only: %d", n)
	}
	dec, err := mailer.NewPGPDecrypter(key)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	m := &mailer.Mailer{Store: mailer.NewPGStore(e.D.Pool(t, testdb.Mailer)), Decrypter: dec,
		Sender: &apitest.ConsoleSender{Origin: apitest.Origin, Out: &out}, Log: slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil))}
	if worked, err := m.RunOnce(t.Context()); !worked || err != nil {
		t.Fatalf("mailer: %v %v", worked, err)
	}
	if want := `template test for int150t@tenant-a.example: "[Test] Divya, news from Tenant A Pvt Ltd"`; !strings.Contains(out.String(), want) {
		t.Fatalf("printed %q, want %q", out.String(), want)
	}

	// A mandatory email may be tested; an unknown type is 404.
	apitest.Status(t, test("exit.confirmed"), 200, "mandatory type")
	apitest.Status(t, test("no.such_type"), 404, "unknown type")

	// At most 5 an hour per user, every attempt counted: four so far, one more, then 429.
	apitest.Status(t, test("loan.approved"), 200, "fifth attempt")
	w := test("loan.approved")
	apitest.Status(t, w, 429, "sixth attempt")
	if w.Header().Get("Retry-After") == "" {
		t.Fatal("429 without Retry-After")
	}
	if n := e.Count(`SELECT count(*) FROM app.auth_email_outbox WHERE kind = 'template_test'`); n != 3 {
		t.Fatalf("queued tests: %d", n)
	}
}
