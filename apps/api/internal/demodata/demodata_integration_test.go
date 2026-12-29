//go:build integration

package demodata_test

// D-86 (IMP-415): a platform administrator loads demo data into a company marked Demo. Through the
// API only: who may, the refusals, the shared password, the progress, the load itself, and that it
// leaves every company table with rows (or a reason why not). Fictional data only.

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"slices"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/demodata"
)

const (
	base     = "/api/v1/platform/tenants"
	password = "Lantern-Mango-Harbour-7"
)

type load struct {
	State   string
	Problem *string
	Steps   []struct {
		Key, Title string
		Done       bool
	}
	Users []struct {
		Email, DisplayName, Role string
		SetsUpTwoStep            bool
	}
	StartedAt, FinishedAt *time.Time
}

type problem struct {
	Code   string
	Errors []struct{ Pointer, Code string }
}

func company(t *testing.T, e *apitest.Env, v apitest.PlatformSession, slug, prefix string, demo bool) string {
	t.Helper()
	return apitest.JSON[struct{ Id string }](t, e.P(http.MethodPost, base, v, map[string]any{"name": strings.ToUpper(slug[:1]) + slug[1:] + " Pvt Ltd", "slug": slug,
		"employeeIdPrefix": prefix, "timezone": "Asia/Kolkata", "demo": demo,
		"firstAdmin": map[string]any{"email": "owner@" + slug + "-owner.example", "displayName": "Owner"}}), http.StatusCreated).Id
}

// noRows are the company tables a load leaves empty, each with its reason. Anything else empty fails.
var noRows = map[string]string{
	"public.mfa_totp_factors":               "the demo administrators set up two-step at first sign-in (D-86)",
	"public.mfa_recovery_codes":             "as the authenticators",
	"public.trusted_devices":                "made when a person trusts their own browser at sign-in",
	"public.two_step_challenges":            "made while a person signs in",
	"public.authentication_events":          "the evidence of an account recovery, cleared by its owner",
	"public.clearance_attempts":             "as the authentication events",
	"public.external_identities":            "a person links their own Google account",
	"public.password_reset_tokens":          "sent by email; the demo addresses receive none",
	"public.email_verification_tokens":      "sent by email",
	"public.former_employee_access":         "invites the person by email",
	"public.email_test_sends":               "sends an email",
	"public.second_admin_requests":          "only a company with one administrator asks; this one has two",
	"public.company_suspension_requests":    "as the second administrator's; the platform team decides it",
	"public.statutory_rule_confirmations":   "the values stay provisional until the owner approves them",
	"public.statutory_format_confirmations": "as the rules",
	"public.retention_terms_confirmations":  "the terms are the owner's to confirm",
	"public.attendance_flags":               "raised by the daily attendance check, from the first night on",
	"public.attendance_flag_reviews":        "as the flags",
	"public.announcement_notices":           "sent by the background job for scheduled posts",
	"public.appraisal_reminder_runs":        "a background job's",
	"public.approval_step_events":           "a background job's: reminders and escalations",
	"public.file_object_purges":             "a background job's: files past their retention",
	"public.policy_reminder_runs":           "a background job's",
	"public.report_deliveries":              "a background job's: the saved report's schedule",
	"public.retention_runs":                 "a background job's",
	"public.settlement_due_notices":         "a background job's",
	"public.timesheet_reminders":            "a background job's",
}

// breaking is the load's store, failing once: after a number of kept answers, a load stopped midway,
// or instead of keeping the answer that shows a text, a change made whose answer was lost.
type breaking struct {
	demodata.Store
	left atomic.Int64
	lose atomic.Pointer[string]
	// disabled: the load was stopped while a demo user was disabled.
	disabled atomic.Bool
}

func (b *breaking) DemoDataRemember(ctx context.Context, run, key string, answer json.RawMessage) error {
	if text := b.lose.Load(); text != nil && strings.Contains(string(answer), *text) {
		b.lose.Store(nil)
		return errors.New("lost by the test")
	}
	if err := b.Store.DemoDataRemember(ctx, run, key, answer); err != nil {
		return err
	}
	if key == "keep user to enable again" && b.disabled.CompareAndSwap(false, true) {
		b.left.Store(3) // this one, then that the user is being disabled, then that it was
	}
	if b.left.Add(-1) == 0 {
		return errors.New("stopped by the test")
	}
	return nil
}

func TestDemoDataLoad(t *testing.T) {
	e := apitest.New(t)
	e.MailerKey()
	v, _, _ := e.PlatformEnrolled(e.NewPlatformAdmin("nila@platform.example", "Nila Platform"))
	demo, plain := company(t, e, v, "sahyadri", "SHY", true), company(t, e, v, "plain", "PLN", false)
	path := base + "/" + demo + "/demo-data"
	body := map[string]any{"password": password}

	// Who may, and where.
	apitest.Status(t, e.P(http.MethodPost, path, apitest.PlatformSession{}, body), http.StatusUnauthorized, "no session")
	apitest.Status(t, e.P(http.MethodPost, path, apitest.PlatformSession{Token: v.Token}, body), http.StatusForbidden, "no CSRF token")
	apitest.Status(t, e.P(http.MethodGet, base+"/"+plain+"/demo-data", v, nil), http.StatusNotFound, "a company that is not demo has none")
	if p := apitest.JSON[problem](t, e.P(http.MethodPost, base+"/"+plain+"/demo-data", v, body), http.StatusConflict); p.Code != "not_demo" {
		t.Fatalf("a company that is not demo: %+v", p)
	}
	if n := e.Count(`SELECT count(*) FROM users WHERE tenant_id = $1`, plain); n != 1 {
		t.Fatalf("a refused load made users: %d", n)
	}
	apitest.Status(t, e.P(http.MethodPost, base+"/00000000-0000-7000-8000-00000000ffff/demo-data", v, body), http.StatusNotFound, "an unknown company")
	// The password: the normal rules.
	for _, pw := range []string{"short-7A", "alllowercaseletters"} {
		if p := apitest.JSON[problem](t, e.P(http.MethodPost, path, v, map[string]any{"password": pw}), http.StatusUnprocessableEntity); len(p.Errors) != 1 || p.Errors[0].Pointer != "/password" {
			t.Fatalf("password %q: %+v", pw, p)
		}
	}
	before := apitest.JSON[load](t, e.P(http.MethodGet, path, v, nil), http.StatusOK)
	if before.State != "none" || len(before.Users) != 9 || before.Steps[0].Done {
		t.Fatalf("before the load: %+v", before)
	}

	// The load, stopped twice midway and started again: it goes on where it was, with the password
	// typed last.
	store := &breaking{Store: e.Demo.Store}
	e.Demo.Store = store
	ended := func() load {
		t.Helper()
		for until := time.Now().Add(5 * time.Minute); time.Now().Before(until); time.Sleep(200 * time.Millisecond) {
			if s := apitest.JSON[load](t, e.P(http.MethodGet, path, v, nil), http.StatusOK); s.State != "running" {
				return s
			}
		}
		t.Fatal("still running")
		return load{}
	}
	for i, answers := range []int64{50, 500} {
		store.left.Store(answers)
		apitest.JSON[load](t, e.P(http.MethodPost, path, v, map[string]any{"password": "Earlier-Password-4"}), http.StatusAccepted)
		if s := ended(); s.State != "failed" || s.Problem == nil || !strings.HasSuffix(*s.Problem, "an answer was not kept") || s.Steps[len(s.Steps)-1].Done || s.Steps[0].Done != (i > 0) {
			t.Fatalf("stopped after %d answers: %+v", answers, s)
		}
	}
	// A change that cannot be made twice, its answer lost: a file attached to a ticket.
	attached := `"originalName":"vpn-error.png"`
	store.lose.Store(&attached)
	apitest.JSON[load](t, e.P(http.MethodPost, path, v, map[string]any{"password": "Earlier-Password-4"}), http.StatusAccepted)
	if s := ended(); s.State != "failed" || s.Problem == nil || *s.Problem != "Help desk: an answer was not kept" {
		t.Fatalf("stopped at the attachment: %+v", s)
	}
	// Stopped while a demo user it signs in as is disabled.
	apitest.JSON[load](t, e.P(http.MethodPost, path, v, map[string]any{"password": "Earlier-Password-4"}), http.StatusAccepted)
	if s := ended(); s.State != "failed" || s.Problem == nil || *s.Problem != "Reports, exports and administration: an answer was not kept" ||
		e.Count(`SELECT count(*) FROM users WHERE tenant_id = $1 AND status = 'disabled'`, demo) != 1 {
		t.Fatalf("stopped with a user disabled: %+v", s)
	}
	people := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1`, demo)
	if s := apitest.JSON[load](t, e.P(http.MethodPost, path, v, body), http.StatusAccepted); s.State != "running" || s.StartedAt == nil {
		t.Fatalf("started: %+v", s)
	}
	if p := apitest.JSON[problem](t, e.P(http.MethodPost, path, v, body), http.StatusConflict); p.Code != "demo_data_running" {
		t.Fatalf("a second start: %+v", p)
	}
	got := ended()
	if got.State != "loaded" {
		why := "?"
		if got.Problem != nil {
			why = *got.Problem
		}
		t.Fatalf("the load ended %s: %s", got.State, why)
	}
	for _, s := range got.Steps {
		if !s.Done {
			t.Errorf("step %s not done", s.Key)
		}
	}
	if p := apitest.JSON[problem](t, e.P(http.MethodPost, path, v, body), http.StatusConflict); p.Code != "demo_data_loaded" {
		t.Fatalf("a load after the load: %+v", p)
	}
	if strings.Contains(e.Logs(), password) {
		t.Fatal("the password is in the logs")
	}

	// The users: each signs in with the typed password; the administrators must set up two-step.
	for _, u := range got.Users {
		w := e.Do(http.MethodPost, "/api/v1/auth/sign-in", apitest.Session{}, map[string]any{"identifier": u.Email, "password": password})
		apitest.Status(t, w, http.StatusOK, "sign-in as "+u.Role)
		if strings.Contains(w.Body.String(), "two_step_required") {
			t.Errorf("%s is asked for an authenticator nobody has", u.Role)
		}
	}
	if n := e.Count(`SELECT count(DISTINCT r.key) FROM users u JOIN user_roles ur ON ur.user_id = u.id JOIN roles r ON r.id = ur.role_id AND r.is_system
		JOIN employees m ON m.user_id = u.id WHERE u.tenant_id = $1 AND u.status = 'active'`, demo); n != 8 {
		t.Errorf("demo users with a standard role and an employee record: %d, want 8", n)
	}
	// Nothing is made twice: the joiners are the only people added after the first stops.
	if n := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1`, demo); n != 28 {
		t.Errorf("%d people (%d when stopped), want 28", n, people)
	}
	covered(t, e, demo)
	// No other company is touched.
	if n := e.Count(`SELECT count(*) FROM employees WHERE tenant_id = $1`, plain); n != 0 {
		t.Errorf("the other company has %d employees", n)
	}
}

// covered fails for a company table without the company's rows that noRows does not explain, and for
// an explained one that has rows.
func covered(t *testing.T, e *apitest.Env, tenant string) {
	t.Helper()
	rows, err := e.D.Owner(t).Query(context.Background(), `SELECT n.nspname || '.' || c.relname FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
		JOIN pg_attribute a ON a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
		WHERE c.relkind IN ('r', 'p') AND NOT c.relispartition AND n.nspname = 'public' ORDER BY 1`)
	if err != nil {
		t.Fatal(err)
	}
	var tables, empty []string
	for rows.Next() {
		var s string
		if err := rows.Scan(&s); err != nil {
			t.Fatal(err)
		}
		tables = append(tables, s)
	}
	if len(tables) < 200 {
		t.Fatalf("only %d company tables found: the check is broken", len(tables))
	}
	for _, s := range tables {
		n := e.Count(fmt.Sprintf(`SELECT count(*) FROM (SELECT 1 FROM %s WHERE tenant_id = $1 LIMIT 1) x`, s), tenant)
		if _, ok := noRows[s]; n == 0 && !ok {
			empty = append(empty, strings.TrimPrefix(s, "public."))
		} else if n > 0 && ok {
			t.Errorf("%s has rows: take it off the list", s)
		}
	}
	for s := range noRows {
		if !slices.Contains(tables, s) {
			t.Errorf("%s is no company table", s)
		}
	}
	if len(empty) > 0 {
		t.Errorf("%d of %d company tables have no demo rows:\n%s", len(empty), len(tables), strings.Join(empty, " "))
	}
}
