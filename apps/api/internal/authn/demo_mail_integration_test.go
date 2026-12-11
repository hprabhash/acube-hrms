//go:build integration

package authn

import (
	"bytes"
	"context"
	"log/slog"
	"net/http"
	"regexp"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// The local demo (TestServeDemo) has no email provider: its console sender prints each
// email's link to the terminal instead. Test infrastructure only.
func TestDemoConsoleSender(t *testing.T) {
	var out bytes.Buffer
	s := &consoleSender{origin: "http://localhost:3000", out: &out}
	msg := email.Message{
		IdempotencyKey: "outbox:1",
		To:             email.Address{Email: "asha@tenant-a.example"},
		Template:       "password_reset",
		Locale:         "en",
		Data:           map[string]string{"token": "ab+/=c"},
	}
	r, err := s.Send(context.Background(), msg)
	if err != nil || r.Status != email.StatusAccepted || r.ProviderMessageID == "" {
		t.Fatalf("send: %+v %v", r, err)
	}
	want := "password reset for asha@tenant-a.example: http://localhost:3000/reset-password#token=ab%2B%2F%3Dc\n"
	if !strings.HasSuffix(out.String(), want) {
		t.Fatalf("printed %q, want it to end with %q", out.String(), want)
	}

	// Every invitation kind links to the acceptance screen (W9).
	for _, kind := range []string{"invitation", "first_admin_invitation", "second_admin_invitation"} {
		out.Reset()
		msg.Template, msg.Data = email.TemplateID(kind), map[string]string{"token": "inv+1"}
		if _, err := s.Send(context.Background(), msg); err != nil {
			t.Fatal(err)
		}
		if want := "invitation for asha@tenant-a.example: http://localhost:3000/invitation#token=inv%2B1\n"; !strings.HasSuffix(out.String(), want) {
			t.Fatalf("%s: printed %q", kind, out.String())
		}
	}

	// Kinds with no screen yet name the kind and recipient only, never the data.
	out.Reset()
	msg.Template, msg.Data = "email_confirmation", map[string]string{"token": "secret-confirm"}
	if _, err := s.Send(context.Background(), msg); err != nil {
		t.Fatal(err)
	}
	if got := out.String(); !strings.Contains(got, "email_confirmation for asha@tenant-a.example") || strings.Contains(got, "secret-confirm") {
		t.Fatalf("printed %q", got)
	}

	// An invalid message is refused, as a real provider would.
	msg.To.Email = ""
	if _, err := s.Send(context.Background(), msg); err == nil {
		t.Fatal("an invalid message was accepted")
	}
}

// The demo's mail path end to end: a reset request is queued encrypted, the real mailer
// decrypts it with the demo's private key, the console prints the link, and the printed
// link sets a new password.
func TestDemoResetLinkWorks(t *testing.T) {
	e := newEnv(t)
	key := e.mailerKey()
	if w := e.public("/api/v1/auth/password-reset", map[string]any{"identifier": "ATS-000001"}); w.Code != 202 {
		t.Fatalf("reset request: %d", w.Code)
	}
	dec, err := mailer.NewPGPDecrypter(key)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	m := &mailer.Mailer{
		Store:     mailer.NewPGStore(e.d.Pool(t, testdb.Mailer)),
		Decrypter: dec,
		Sender:    &consoleSender{origin: origin, out: &out},
		Log:       slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)),
	}
	if worked, err := m.RunOnce(t.Context()); !worked || err != nil {
		t.Fatalf("mailer: %v %v", worked, err)
	}
	link := regexp.MustCompile(regexp.QuoteMeta(origin) + `/reset-password#token=(\S+)`).FindStringSubmatch(out.String())
	if link == nil {
		t.Fatalf("no reset link printed: %q", out.String())
	}
	tok := unescapeFragment(t, link[1])
	w := e.public("/api/v1/auth/password-reset/confirm", map[string]any{"token": tok, "newPassword": "Fresh-Demo-Password-42"})
	if w.Code != http.StatusNoContent {
		t.Fatalf("confirm with the printed link: %d %s", w.Code, w.Body.String())
	}
	if w := e.signIn("ATS-000001", "Fresh-Demo-Password-42"); w.Code != 200 {
		t.Fatalf("sign in with the new password: %d", w.Code)
	}
}

// The demo queues one invitation (Chitra C) through the outbox; the printed link accepts it.
func TestDemoInvitationLinkWorks(t *testing.T) {
	e := newEnv(t)
	key := e.mailerKey()
	demoInvite(e)
	dec, err := mailer.NewPGPDecrypter(key)
	if err != nil {
		t.Fatal(err)
	}
	var out bytes.Buffer
	m := &mailer.Mailer{
		Store:     mailer.NewPGStore(e.d.Pool(t, testdb.Mailer)),
		Decrypter: dec,
		Sender:    &consoleSender{origin: origin, out: &out},
		Log:       slog.New(slog.NewJSONHandler(&bytes.Buffer{}, nil)),
	}
	if worked, err := m.RunOnce(t.Context()); !worked || err != nil {
		t.Fatalf("mailer: %v %v", worked, err)
	}
	link := regexp.MustCompile(`invitation for ` + regexp.QuoteMeta(demoInviteeEmail) + `: ` + regexp.QuoteMeta(origin) + `/invitation#token=(\S+)`).FindStringSubmatch(out.String())
	if link == nil {
		t.Fatalf("no invitation link printed: %q", out.String())
	}
	tok := unescapeFragment(t, link[1])
	if w := e.public("/api/v1/auth/invitations/inspect", map[string]any{"token": tok}); w.Code != 200 || !strings.Contains(w.Body.String(), "Chitra C") {
		t.Fatalf("inspect: %d %s", w.Code, w.Body.String())
	}
	if w := e.public("/api/v1/auth/invitations/accept", map[string]any{"token": tok, "newPassword": "Chitra-First-Password-3"}); w.Code != 200 {
		t.Fatalf("accept: %d %s", w.Code, w.Body.String())
	}
}
