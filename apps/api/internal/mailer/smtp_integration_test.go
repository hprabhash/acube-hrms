//go:build integration

package mailer

import (
	"bytes"
	"context"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp/smtptest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Fictional credentials of the in-process sink; nothing leaves this process.
const sinkUser, sinkPass = "mailer-int", "sink-only-Pa55-Not-Real"

type smtpEnv struct {
	d     *testdb.DB
	m     *Mailer
	logs  *bytes.Buffer
	sink  *smtptest.Server
	priv  string
	owner func(sql string, args ...any)
	value func(sql string, args ...any) string
}

func newSMTPEnv(t *testing.T, replies map[string]string) *smtpEnv {
	t.Helper()
	ctx := context.Background()
	d := testdb.New(t)
	pub, priv := keyPair(t)
	owner := d.Owner(t)
	if _, err := owner.Exec(ctx, `SELECT app.install_mailer_key('test-1', $1)`, pub); err != nil {
		t.Fatal(err)
	}
	installParameters(t, ctx, d)
	e := &smtpEnv{d: d, priv: priv, logs: &bytes.Buffer{}}
	e.owner = func(sql string, args ...any) {
		t.Helper()
		if _, err := owner.Exec(ctx, sql, args...); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
	}
	e.value = func(sql string, args ...any) string {
		t.Helper()
		var v string
		if err := owner.QueryRow(ctx, sql, args...).Scan(&v); err != nil {
			t.Fatalf("%s: %v", sql, err)
		}
		return v
	}
	e.sink = e.startSink(t, replies)
	dec, err := NewPGPDecrypter([]byte(priv))
	if err != nil {
		t.Fatal(err)
	}
	e.m = &Mailer{Store: NewPGStore(d.Pool(t, testdb.Mailer)), Decrypter: dec, Sender: e.sender(t, e.sink),
		Log: slog.New(slog.NewJSONHandler(e.logs, nil))}
	return e
}

func (e *smtpEnv) startSink(t *testing.T, replies map[string]string) *smtptest.Server {
	t.Helper()
	s, err := smtptest.Start(smtptest.Options{Mode: smtptest.StartTLS, Username: sinkUser, Password: sinkPass, Replies: replies})
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func (e *smtpEnv) sender(t *testing.T, s *smtptest.Server) *smtp.Sender {
	t.Helper()
	snd, err := smtp.New(smtp.Config{Host: s.Host(), Port: s.Port(), Mode: smtp.StartTLS, Username: sinkUser, Password: sinkPass,
		EnvelopeFrom: "hr-portal@mail.acube.example", DefaultFromName: "HR portal", FromDomains: []string{"mail.acube.example"},
		Origin: "https://hrms.acube.example", RootCAs: s.RootCAs(), Timeout: 5 * time.Second})
	if err != nil {
		t.Fatal(err)
	}
	return snd
}

// queueNotification writes what app.notify writes for Asha (Tenant A): a notification, its queued
// email delivery and the encrypted outbox row.
func (e *smtpEnv) queueNotification(id string) {
	e.owner(`INSERT INTO notifications (id, tenant_id, recipient_user_id, notification_type, category, title, link_path)
		VALUES ($1, '00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'leave.approved', 'approvals', 'Your leave request was approved', '/leave')`, id)
	e.owner(`INSERT INTO notification_deliveries (tenant_id, notification_id, channel, status) VALUES ('00000000-0000-7000-8000-00000000000a', $1, 'email', 'queued')`, id)
	e.owner(`INSERT INTO app.auth_email_outbox (tenant_id, user_id, kind, payload_ciphertext, source_kind, source_id)
		VALUES ('00000000-0000-7000-8000-00000000000a', '00000000-0000-7000-8000-0000000000a1', 'notification',
		        app.mailer_encrypt('{"subject":"Your leave request was approved","intro":"Hi Asha, your leave request was approved.","title":"Your leave request was approved","link":"/leave"}'),
		        'notification', $1)`, id)
}

func (e *smtpEnv) runOnce(t *testing.T) bool {
	t.Helper()
	worked, err := e.m.RunOnce(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	return worked
}

// IMP-172/173 end to end over SMTP: with the company's sending off (the default) a queued
// notification email is suppressed and never sent; account emails still go; once the company turns
// sending on, its notification goes over TLS from its sender name with its reply-to, and the
// delivery reads accepted. Nothing secret or personal is logged.
func TestNotificationEmailOverSMTP(t *testing.T) {
	e := newSMTPEnv(t, nil)
	if got := e.value(`SELECT sending_enabled::text FROM email_sender_settings WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'`); got != "false" {
		t.Fatalf("sending is %s by default", got)
	}
	e.queueNotification("00000000-0000-7000-8000-000000172a01")
	if e.runOnce(t) {
		t.Fatal("a notification was claimed while the company's sending is off")
	}
	if got := e.value(`SELECT status || ' ' || last_error FROM notification_deliveries WHERE notification_id = '00000000-0000-7000-8000-000000172a01'`); got != "suppressed sending_off" {
		t.Fatalf("delivery: %s", got)
	}
	if n := len(e.sink.Messages()); n != 0 {
		t.Fatalf("%d messages reached the server", n)
	}

	// An account email does not depend on the switch.
	if _, err := e.d.Pool(t, testdb.Auth).Exec(context.Background(), `SELECT app.auth_request_password_reset('asha@tenant-a.example', 'req-172')`); err != nil {
		t.Fatal(err)
	}
	if !e.runOnce(t) || len(e.sink.Messages()) != 1 || !strings.Contains(e.sink.Messages()[0].Data, "/reset-password#token=") {
		t.Fatalf("the reset was not sent: %+v", e.sink.Messages())
	}

	e.owner(`UPDATE email_sender_settings SET sending_enabled = true, from_name = 'Tenant A People Team', from_address = 'people@mail.acube.example',
		reply_to = 'people-desk@tenant-a.example' WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'`)
	e.queueNotification("00000000-0000-7000-8000-000000172a02")
	if !e.runOnce(t) {
		t.Fatal("nothing claimed")
	}
	msgs := e.sink.Messages()
	if len(msgs) != 2 {
		t.Fatalf("%d messages", len(msgs))
	}
	m := msgs[1]
	for _, want := range []string{"From: \"Tenant A People Team\" <people@mail.acube.example>\r\n", "Reply-To: <people-desk@tenant-a.example>\r\n",
		"Subject: Your leave request was approved\r\n", "https://hrms.acube.example/leave"} {
		if !strings.Contains(m.Data, want) {
			t.Fatalf("message lacks %q:\n%s", want, m.Data)
		}
	}
	if !m.TLS || m.Auth != sinkUser || !strings.EqualFold(m.To[0], "asha@tenant-a.example") {
		t.Fatalf("envelope %+v", m)
	}
	if got := e.value(`SELECT status FROM notification_deliveries WHERE notification_id = '00000000-0000-7000-8000-000000172a02'`); got != "accepted" {
		t.Fatalf("delivery: %s", got)
	}
	if out := strings.ToLower(e.logs.String()); strings.Contains(out, strings.ToLower(sinkPass)) || strings.Contains(out, "asha@") || strings.Contains(out, "token") {
		t.Fatalf("the log holds a secret or an address: %s", out)
	}
}

// IMP-173: a deferred recipient waits with backoff (not claimable until then); a refused one is
// dead-lettered with its reason code and the notification's delivery reads failed.
func TestRetryBackoffAndDeadLetter(t *testing.T) {
	e := newSMTPEnv(t, map[string]string{"RCPT": "451 4.3.0 try again later"})
	e.owner(`UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'`)
	e.queueNotification("00000000-0000-7000-8000-000000172b01")
	if !e.runOnce(t) {
		t.Fatal("nothing claimed")
	}
	row := func() string {
		return e.value(`SELECT attempts || ' ' || (failed_at IS NOT NULL) || ' ' || (lease_id IS NULL) || ' ' || coalesce(last_error, '-') || ' '
			|| (next_attempt_at BETWEEN clock_timestamp() + interval '50 seconds' AND clock_timestamp() + interval '61 seconds')
			FROM app.auth_email_outbox WHERE source_id = '00000000-0000-7000-8000-000000172b01'`)
	}
	if got := row(); got != "1 false true rcpt_451 true" {
		t.Fatalf("after a deferred recipient: %s", got)
	}
	if e.runOnce(t) {
		t.Fatal("a row waiting for its retry was claimed")
	}
	if got := e.value(`SELECT status FROM notification_deliveries WHERE notification_id = '00000000-0000-7000-8000-000000172b01'`); got != "queued" {
		t.Fatalf("delivery while waiting: %s", got)
	}

	// The retry is due; the server now refuses the recipient for good.
	e.owner(`UPDATE app.auth_email_outbox SET next_attempt_at = clock_timestamp() - interval '1 second' WHERE source_id = '00000000-0000-7000-8000-000000172b01'`)
	e.m.Sender = e.sender(t, e.startSink(t, map[string]string{"RCPT": "550 5.1.1 unknown user"}))
	if !e.runOnce(t) {
		t.Fatal("the due retry was not claimed")
	}
	if got := e.value(`SELECT attempts || ' ' || (failed_at IS NOT NULL) || ' ' || last_error FROM app.auth_email_outbox WHERE source_id = '00000000-0000-7000-8000-000000172b01'`); got != "2 true rcpt_550" {
		t.Fatalf("after a refused recipient: %s", got)
	}
	if got := e.value(`SELECT status || ' ' || last_error FROM notification_deliveries WHERE notification_id = '00000000-0000-7000-8000-000000172b01'`); got != "failed rcpt_550" {
		t.Fatalf("delivery: %s", got)
	}
	if e.runOnce(t) {
		t.Fatal("a dead-lettered row was claimed again")
	}
}

// D-09 (Z-10) end to end: with sending on, a disabled user's notification email and a suspended
// company's are never sent; each delivery reads why. Enabled and reactivated, mail goes again.
func TestMailSkipsDisabledUsersAndSuspendedCompanies(t *testing.T) {
	e := newSMTPEnv(t, nil)
	e.owner(`UPDATE email_sender_settings SET sending_enabled = true WHERE tenant_id = '00000000-0000-7000-8000-00000000000a'`)

	e.owner(`UPDATE users SET status = 'disabled', disabled_at = now() WHERE id = '00000000-0000-7000-8000-0000000000a1'`)
	e.queueNotification("00000000-0000-7000-8000-000000180a01")
	if e.runOnce(t) {
		t.Fatal("a disabled user's email was claimed")
	}
	if got := e.value(`SELECT status || ' ' || last_error FROM notification_deliveries WHERE notification_id = '00000000-0000-7000-8000-000000180a01'`); got != "suppressed user_disabled" {
		t.Fatalf("disabled user's delivery: %s", got)
	}
	e.owner(`UPDATE users SET status = 'active', disabled_at = NULL WHERE id = '00000000-0000-7000-8000-0000000000a1'`)

	e.owner(`UPDATE tenants SET status = 'suspended', suspended_at = now() WHERE id = '00000000-0000-7000-8000-00000000000a'`)
	e.queueNotification("00000000-0000-7000-8000-000000180a02")
	if e.runOnce(t) {
		t.Fatal("a suspended company's email was claimed")
	}
	if got := e.value(`SELECT status || ' ' || last_error FROM notification_deliveries WHERE notification_id = '00000000-0000-7000-8000-000000180a02'`); got != "suppressed company_suspended" {
		t.Fatalf("suspended company's delivery: %s", got)
	}
	if n := len(e.sink.Messages()); n != 0 {
		t.Fatalf("%d messages reached the server", n)
	}

	e.owner(`UPDATE tenants SET status = 'active', suspended_at = NULL WHERE id = '00000000-0000-7000-8000-00000000000a'`)
	e.queueNotification("00000000-0000-7000-8000-000000180a03")
	if !e.runOnce(t) {
		t.Fatal("an active company's email was not claimed")
	}
	if n := len(e.sink.Messages()); n != 1 {
		t.Fatalf("%d messages reached the server, want 1", n)
	}
}
