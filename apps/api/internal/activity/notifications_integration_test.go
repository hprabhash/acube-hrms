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
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

const xenaEmployee = "00000000-0000-7000-8000-0000000135e1"

// xena adds Xena Example, an employee at the head office with an account, and returns her user.
func xena(e *apitest.Env) string {
	u := e.User(apitest.TenantA, "xena@tenant-a.example", "Xena Example")
	e.Exec(`INSERT INTO employees (id, tenant_id, user_id, employee_code, first_name, last_name, joining_date, status)
		VALUES ($1, $2, $3, 'ATS-000135', 'Xena', 'Example', '2025-01-06', 'active')`, xenaEmployee, apitest.TenantA, u)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2025-01-06', $3, '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, xenaEmployee, headOffice)
	return u
}

type emailChoice struct {
	Category string
	Enabled  bool
}

// IMP-135 (NOTIF-001..003, KL-108): an event writes the notification and, unless the person's
// choice turns it off, queues its email; a mandatory email ignores the choice; the real mailer
// delivers through the console sink and the delivery reads accepted. In-app stays on; the inbox
// filters by category and marks all read.
func TestNotificationDelivery(t *testing.T) {
	e := apitest.New(t)
	key := e.MailerKey()
	// IMP-172: a company's email sending is off by default (email_sending_integration_test.go); this
	// company has turned it on, so the precedence below is what decides.
	e.Exec(`UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = $1`, apitest.TenantA)
	xena(e)
	e.Grant(e.User(apitest.TenantA, "it135@tenant-a.example", "IT person"), "assets.view", "assets.manage")
	e.Grant(e.User(apitest.TenantA, "hr135@tenant-a.example", "HR person"), "exits.manage")
	x := e.SignIn("xena@tenant-a.example")
	it := e.SignIn("it135@tenant-a.example")
	hr := e.SignIn("hr135@tenant-a.example")

	// Xena turns system email off; the five categories are listed, in order.
	type prefs struct {
		Data  []preference
		Email []emailChoice
	}
	p := apitest.JSON[prefs](t, e.Do(http.MethodGet, "/api/v1/me/notification-preferences", x, nil), 200)
	if len(p.Email) != 5 || p.Email[0].Category != "approvals" || p.Email[4].Category != "helpdesk" || !p.Email[2].Enabled {
		t.Fatalf("email choices: %+v", p.Email)
	}
	for _, d := range p.Data {
		if !d.Enabled || !d.Mandatory || d.Channel != "in_app" {
			t.Fatalf("in-app is always on: %+v", d)
		}
	}
	if w := e.Do(http.MethodPut, "/api/v1/me/notification-preferences", x, map[string]any{"data": []map[string]any{{"notificationType": "asset.assigned", "channel": "email", "enabled": false}}}); !contains(apitest.Status(t, w, 422, "email per type"), "/data/0/channel") {
		t.Fatalf("email per type: %s", w.Body)
	}
	p = apitest.JSON[prefs](t, e.Do(http.MethodPut, "/api/v1/me/notification-preferences", x, map[string]any{"email": []map[string]any{{"category": "system", "enabled": false}}}), 200)
	if p.Email[2].Category != "system" || p.Email[2].Enabled || !p.Email[0].Enabled {
		t.Fatalf("system off: %+v", p.Email)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'notification.preferences_updated'`) != 1 {
		t.Fatal("the change is audited")
	}

	// An asset handed over: in the app, its email suppressed by her choice.
	a := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/assets", it, map[string]any{"tag": "LAP-0135", "category": "laptop", "name": "ThinkPad T14"}), 201)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/assets/"+a.ID+"/assign", it, map[string]any{"employeeId": xenaEmployee, "assignedOn": "2026-12-01", "condition": "new"}), 200, "assign")
	delivery := func(typ string) string {
		var s string
		if err := e.D.Owner(t).QueryRow(t.Context(), `SELECT d.status || ' ' || coalesce(d.last_error, '-') FROM notifications n
			JOIN notification_deliveries d ON d.notification_id = n.id WHERE n.notification_type = $1`, typ).Scan(&s); err != nil {
			t.Fatalf("%s delivery: %v", typ, err)
		}
		return s
	}
	if got := delivery("asset.assigned"); got != "suppressed preference" {
		t.Fatalf("asset email: %s", got)
	}

	// HR starts her exit: a mandatory email, queued despite her choice, then delivered.
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	lwd := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days+20).Format(time.DateOnly)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/exits", hr, map[string]any{"employeeId": xenaEmployee, "separationType": "end_of_contract",
		"reason": "Contract ends", "note": nil, "finalLastWorkingDay": lwd, "waivedDays": 0, "waiverReason": nil}, "Idempotency-Key", "x135"), 201, "start exit")
	if got := delivery("exit.started"); got != "queued -" {
		t.Fatalf("mandatory email: %s", got)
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
	if want := `notification for xena@tenant-a.example: "Your exit process has started" ` + apitest.Origin + `/me/profile/separation`; !strings.Contains(out.String(), want) {
		t.Fatalf("printed %q, want %q", out.String(), want)
	}
	if strings.Contains(out.String(), "Contract ends") {
		t.Fatal("the reason never leaves in the email")
	}
	if got := delivery("exit.started"); got != "accepted -" {
		t.Fatalf("delivered: %s", got)
	}
	if worked, err := m.RunOnce(t.Context()); worked || err != nil {
		t.Fatalf("nothing more to send: %v %v", worked, err)
	}

	// The inbox: by category, unread, then all marked read; nobody else's touched.
	type list struct{ Data []notification }
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notifications?category=system", x, nil), 200); len(l.Data) != 2 {
		t.Fatalf("system: %+v", l.Data)
	}
	if l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/notifications?category=payroll", x, nil), 200); len(l.Data) != 0 {
		t.Fatalf("payroll: %+v", l.Data)
	}
	if w := e.Do(http.MethodGet, "/api/v1/me/notifications?category=salary", x, nil); !contains(apitest.Status(t, w, 422, "an unknown category"), "/category") {
		t.Fatalf("unknown category: %s", w.Body)
	}
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/notifications/read-all?category=salary", x, nil), 422, "an unknown category to mark")
	if r := apitest.JSON[struct{ Marked int }](t, e.Do(http.MethodPost, "/api/v1/me/notifications/read-all?category=approvals", x, nil), 200); r.Marked != 0 {
		t.Fatalf("approvals marked: %+v", r)
	}
	if r := apitest.JSON[struct{ Marked int }](t, e.Do(http.MethodPost, "/api/v1/me/notifications/read-all", x, nil), 200); r.Marked != 2 {
		t.Fatalf("all marked: %+v", r)
	}
	if n := apitest.JSON[struct{ Unread int }](t, e.Do(http.MethodGet, "/api/v1/me/notifications/unread-count", x, nil), 200).Unread; n != 0 {
		t.Fatalf("unread %d", n)
	}
	if r := apitest.JSON[struct{ Marked int }](t, e.Do(http.MethodPost, "/api/v1/me/notifications/read-all", it, nil), 200); r.Marked != 0 {
		t.Fatalf("IT had none: %+v", r)
	}
}

// IMP-135: every title in the catalogue is fixed text with only the allowed placeholders, no
// amounts, bank or identity data, or reasons; every type has a category of the five.
func TestNotificationTitleScanner(t *testing.T) {
	e := apitest.New(t)
	rows, err := e.D.Owner(t).Query(t.Context(), `SELECT notification_type, category, title FROM app.notification_types`)
	if err != nil {
		t.Fatal(err)
	}
	defer rows.Close()
	banned := []string{"₹", "rs.", "inr", "amount", "salary", "net pay", "ctc", "bank", "account", "ifsc", "pan ", "aadhaar", "reason", "{name}", "{reason}"}
	n := 0
	for rows.Next() {
		var typ, cat, title string
		if err := rows.Scan(&typ, &cat, &title); err != nil {
			t.Fatal(err)
		}
		n++
		low := strings.ToLower(title)
		for _, b := range banned {
			if strings.Contains(low, b) {
				t.Errorf("%s: title %q carries %q", typ, title, b)
			}
		}
		if strings.ContainsAny(strings.NewReplacer("{month}", "", "{date}", "", "{year}", "", "{ticket}", "").Replace(title), "{}0123456789") {
			t.Errorf("%s: title %q has a placeholder or digit outside the allow-list", typ, title)
		}
		if !strings.Contains("approvals payroll system announcements helpdesk", cat) {
			t.Errorf("%s: category %q", typ, cat)
		}
	}
	if err := rows.Err(); err != nil {
		t.Fatal(err)
	}
	if n < 39 {
		t.Fatalf("%d types", n)
	}
}

type template struct {
	NotificationType, Category, Subject, Intro string
	Enabled, Mandatory, Edited                 bool
}
type notificationSettings struct {
	Categories    []emailChoice
	Templates     []template
	Placeholders  []string
	OutgoingEmail struct{ Delivery string }
}

// IMP-135: the company's email switches and templates: all-branch organization.settings.manage
// only; placeholders from the allow-list; a subject is one line; a mandatory email stays on;
// another company never sees them.
func TestNotificationSettings(t *testing.T) {
	e := apitest.New(t)
	e.Grant(e.User(apitest.TenantA, "set135@tenant-a.example", "Settings admin"), "organization.settings.manage")
	s := e.SignIn("set135@tenant-a.example")
	a := e.SignIn("Asha@tenant-a.example")
	const path = "/api/v1/notification-settings"

	apitest.Status(t, e.Do(http.MethodGet, path, a, nil), 403, "an employee")
	apitest.Status(t, e.Do(http.MethodPut, path, a, map[string]any{"categories": []map[string]any{{"category": "payroll", "enabled": false}}}), 403, "an employee changes nothing")
	got := apitest.JSON[notificationSettings](t, e.Do(http.MethodGet, path, s, nil), 200)
	if len(got.Categories) != 5 || len(got.Templates) < 30 || strings.Join(got.Placeholders, ",") != "{first_name},{company},{link}" || got.OutgoingEmail.Delivery != "none" {
		t.Fatalf("defaults: %+v", got)
	}
	for _, c := range got.Categories {
		if !c.Enabled {
			t.Fatalf("every category on by default: %+v", got.Categories)
		}
	}
	for _, x := range got.Templates {
		if x.Edited || !x.Enabled || x.Subject == "" || x.Intro == "" {
			t.Fatalf("a default template: %+v", x)
		}
	}

	put := func(templates ...map[string]any) string {
		return apitest.Status(t, e.Do(http.MethodPut, path, s, map[string]any{"templates": templates}), 422, "refused")
	}
	tpl := func(typ, subject, intro string, enabled bool) map[string]any {
		return map[string]any{"notificationType": typ, "subject": subject, "intro": intro, "enabled": enabled}
	}
	for _, c := range []struct {
		body map[string]any
		want string
	}{
		{tpl("asset.assigned", "Hello {name}", "Intro", true), "/templates/0/subject"},
		{tpl("asset.assigned", "Subject", "Your salary {amount}", true), "/templates/0/intro"},
		{tpl("asset.assigned", "Two\nlines", "Intro", true), "/templates/0/subject"},
		{tpl("nothing.here", "Subject", "Intro", true), "/templates/0/notificationType"},
	} {
		if b := put(c.body); !contains(b, c.want) {
			t.Errorf("%v: want %s: %s", c.body, c.want, b)
		}
	}
	// Codex review (IMP-135): an unknown category is a 422 with its pointer (the contract's request
	// validation answers before the handler), never ignored.
	if w := e.Do(http.MethodPut, path, s, map[string]any{"categories": []map[string]any{{"category": "salary", "enabled": false}}}); !contains(apitest.Status(t, w, 422, "unknown category"), "/categories/0/category") {
		t.Errorf("unknown company category: %s", w.Body)
	}
	if w := e.Do(http.MethodPut, "/api/v1/me/notification-preferences", a, map[string]any{"email": []map[string]any{{"category": "salary", "enabled": false}}}); !contains(apitest.Status(t, w, 422, "unknown category"), "/email/0/category") {
		t.Errorf("unknown personal category: %s", w.Body)
	}
	if b := put(tpl("exit.started", "Subject", "Intro", false)); !contains(b, "mandatory_notification") {
		t.Fatalf("a mandatory email stays on: %s", b)
	}

	saved := apitest.JSON[notificationSettings](t, e.Do(http.MethodPut, path, s, map[string]any{
		"templates":  []map[string]any{tpl("asset.assigned", "A new asset for you at {company}", "Hello {first_name}, see {link}.", false)},
		"categories": []map[string]any{{"category": "payroll", "enabled": false}},
	}), 200)
	for _, c := range saved.Categories {
		if c.Enabled == (c.Category == "payroll") {
			t.Fatalf("payroll off, the rest on: %+v", saved.Categories)
		}
	}
	for _, x := range saved.Templates {
		if x.NotificationType == "asset.assigned" && (!x.Edited || x.Enabled || x.Subject != "A new asset for you at {company}") {
			t.Fatalf("edited: %+v", x)
		}
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'notification.settings_updated' AND entity_id IS NULL`) != 1 {
		t.Fatal("a change is audited once, with no entity id")
	}

	// Another company's settings are its own.
	e.Grant(apitest.UserB1, "organization.settings.manage")
	b := apitest.JSON[notificationSettings](t, e.Do(http.MethodGet, path, e.SignIn("bala@tenant-b.example"), nil), 200)
	for _, c := range b.Categories {
		if !c.Enabled {
			t.Fatalf("tenant B sees tenant A's switch: %+v", b.Categories)
		}
	}
}
