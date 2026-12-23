package smtp_test

import (
	"bytes"
	"context"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"mime"
	"mime/multipart"
	"net/mail"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailtest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp/smtptest"
)

// Fictional credentials for the in-process sink only.
const (
	user = "mailer-test"
	pass = "s3cret-Pa55-for-the-sink-only"
)

func sink(t *testing.T, o smtptest.Options) *smtptest.Server {
	t.Helper()
	s, err := smtptest.Start(o)
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { _ = s.Close() })
	return s
}

func config(s *smtptest.Server, mode smtp.Mode) smtp.Config {
	return smtp.Config{Host: s.Host(), Port: s.Port(), Mode: mode, Username: user, Password: pass,
		EnvelopeFrom: "hr-portal@mail.acube.example", DefaultFromName: "HR portal", Origin: "https://hrms.acube.example",
		RootCAs: s.RootCAs(), Timeout: 5 * time.Second, Now: func() time.Time { return time.Date(2026, 12, 17, 9, 30, 0, 0, time.UTC) }}
}

func sender(t *testing.T, cfg smtp.Config) *smtp.Sender {
	t.Helper()
	s, err := smtp.New(cfg)
	if err != nil {
		t.Fatal(err)
	}
	return s
}

func notification(key string) email.Message {
	return email.Message{
		IdempotencyKey: key,
		To:             email.Address{Email: "asha@tenant-a.example", Name: "Asha A"},
		Template:       "notification",
		Locale:         "en",
		Data: map[string]string{"subject": "Your payslip is ready", "intro": "Hi Asha, your new payslip is ready.",
			"title": "Your payslip for November 2026 is ready", "link": "/me/payroll"},
		Correlation: map[string]string{"outbox_id": "0193a1b2-0000-7000-8000-00000000d001"},
	}
}

// The contract every adapter passes (IMP-030), against the in-process sink over STARTTLS with AUTH.
func TestContract(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	emailtest.Run(t, func(t *testing.T) email.Sender { return sender(t, config(s, smtp.StartTLS)) })
}

// IMP-172: one message, over TLS, authenticated, from the deployment's sender, to one recipient,
// as plain text with no attachment; the Message-ID is the outbox row's, so a repeat is the same
// message.
func TestSendOverStartTLS(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	snd := sender(t, config(s, smtp.StartTLS))
	r, err := snd.Send(context.Background(), notification("outbox:0193a1b2-0000-7000-8000-00000000d001"))
	if err != nil {
		t.Fatal(err)
	}
	if r.Status != email.StatusAccepted || r.ProviderMessageID != "<outbox.0193a1b2-0000-7000-8000-00000000d001@mail.acube.example>" {
		t.Fatalf("result %+v", r)
	}
	msgs := s.Messages()
	if len(msgs) != 1 {
		t.Fatalf("%d messages", len(msgs))
	}
	m := msgs[0]
	if !m.TLS || m.Auth != user || m.From != "hr-portal@mail.acube.example" || len(m.To) != 1 || m.To[0] != "asha@tenant-a.example" {
		t.Fatalf("envelope %+v", m)
	}
	for _, want := range []string{
		"From: \"HR portal\" <hr-portal@mail.acube.example>\r\n",
		"To: \"Asha A\" <asha@tenant-a.example>\r\n",
		"Subject: Your payslip is ready\r\n",
		"Date: Thu, 17 Dec 2026 09:30:00 +0000\r\n",
		"Message-ID: <outbox.0193a1b2-0000-7000-8000-00000000d001@mail.acube.example>\r\n",
		"Content-Type: text/plain; charset=utf-8\r\n",
		"Content-Transfer-Encoding: quoted-printable\r\n",
		"Auto-Submitted: auto-generated\r\n",
		"Sign in to see it: https://hrms.acube.example/me/payroll",
	} {
		if !strings.Contains(m.Data, want) {
			t.Fatalf("message lacks %q:\n%s", want, m.Data)
		}
	}
	// Owner item 27: a payslip email only says it is ready; nothing is ever attached.
	for _, never := range []string{"multipart", "attachment", "Content-Disposition", "Reply-To"} {
		if strings.Contains(m.Data, never) {
			t.Fatalf("message holds %q:\n%s", never, m.Data)
		}
	}
	// AUTH came after STARTTLS, and the password never travelled before it.
	cmds := strings.Join(s.Commands(), " ")
	if !strings.HasPrefix(cmds, "EHLO STARTTLS EHLO AUTH MAIL RCPT DATA") {
		t.Fatalf("commands %s", cmds)
	}
}

func TestSendOverImplicitTLS(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.Implicit, Username: user, Password: pass})
	if _, err := sender(t, config(s, smtp.ImplicitTLS)).Send(context.Background(), notification("outbox:implicit-1")); err != nil {
		t.Fatal(err)
	}
	if m := s.Messages(); len(m) != 1 || !m[0].TLS {
		t.Fatalf("messages %+v", m)
	}
}

// TLS is required: a server without STARTTLS, a plain-text server on the TLS port and a server whose
// certificate is not trusted all get nothing (no AUTH, no MAIL), and the send is retried later.
func TestTLSIsRequired(t *testing.T) {
	plain := sink(t, smtptest.Options{Mode: smtptest.PlainOnly, Username: user, Password: pass})
	_, err := sender(t, config(plain, smtp.StartTLS)).Send(context.Background(), notification("outbox:plain-1"))
	if !email.IsRetryable(err) || email.ReasonOf(err) != "starttls_missing" {
		t.Fatalf("no STARTTLS: %v (%s)", err, email.ReasonOf(err))
	}
	if got := strings.Join(plain.Commands(), " "); strings.Contains(got, "AUTH") || strings.Contains(got, "MAIL") {
		t.Fatalf("a server without TLS saw %s", got)
	}

	greeting := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	_, err = sender(t, config(greeting, smtp.ImplicitTLS)).Send(context.Background(), notification("outbox:plain-2"))
	if !email.IsRetryable(err) || email.ReasonOf(err) != "tls" || len(greeting.Messages()) != 0 {
		t.Fatalf("implicit TLS to a plain greeting: %v (%s)", err, email.ReasonOf(err))
	}

	starttls := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	untrusted := config(starttls, smtp.StartTLS)
	untrusted.RootCAs = nil // the system roots do not know the sink's certificate
	_, err = sender(t, untrusted).Send(context.Background(), notification("outbox:untrusted-1"))
	if !email.IsRetryable(err) || email.ReasonOf(err) != "tls" {
		t.Fatalf("untrusted certificate: %v (%s)", err, email.ReasonOf(err))
	}
	if got := strings.Join(starttls.Commands(), " "); strings.Contains(got, "AUTH") || strings.Contains(got, "MAIL") || len(starttls.Messages()) != 0 {
		t.Fatalf("an unverified server saw %s", got)
	}
}

// Only a 5xx reply to RCPT or DATA is final for the message; a refused login, a refused sender and
// any 4xx are retried, so a misconfiguration never dead-letters the outbox at once. No error holds
// the credentials or the server's text.
func TestErrorsAreClassified(t *testing.T) {
	for _, c := range []struct {
		name      string
		replies   map[string]string
		password  string
		reason    string
		permanent bool
	}{
		{"wrong password", nil, "not-the-password", "auth_535", false},
		{"recipient unknown", map[string]string{"RCPT": "550 5.1.1 <asha@tenant-a.example> unknown"}, pass, "rcpt_550", true},
		{"recipient deferred", map[string]string{"RCPT": "451 4.3.0 try later"}, pass, "rcpt_451", false},
		{"message refused", map[string]string{"DATA": "554 5.7.1 rejected as spam"}, pass, "data_554", true},
		{"sender refused", map[string]string{"MAIL": "553 5.7.1 sender not allowed"}, pass, "mail_553", false},
	} {
		t.Run(c.name, func(t *testing.T) {
			s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass, Replies: c.replies})
			cfg := config(s, smtp.StartTLS)
			cfg.Password = c.password
			_, err := sender(t, cfg).Send(context.Background(), notification("outbox:err-1"))
			if err == nil || email.ReasonOf(err) != c.reason || errors.Is(err, email.ErrPermanent) != c.permanent || email.IsRetryable(err) == c.permanent {
				t.Fatalf("%v: reason %q permanent %v", err, email.ReasonOf(err), errors.Is(err, email.ErrPermanent))
			}
			for _, secret := range []string{pass, c.password, user, "asha@", "spam", "unknown"} {
				if strings.Contains(err.Error(), secret) || strings.Contains(fmt.Sprintf("%+v %#v", err, err), secret) {
					t.Fatalf("the error holds %q: %v", secret, err)
				}
			}
			if len(s.Messages()) != 0 {
				t.Fatal("a refused message was recorded")
			}
		})
	}
}

// Each send has a deadline: a server that stops answering is given up on, to be retried.
func TestASlowServerTimesOut(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass, Delay: 3 * time.Second})
	cfg := config(s, smtp.StartTLS)
	cfg.Timeout = 300 * time.Millisecond
	start := time.Now()
	_, err := sender(t, cfg).Send(context.Background(), notification("outbox:slow-1"))
	if !email.IsRetryable(err) || email.ReasonOf(err) != "timeout" {
		t.Fatalf("slow server: %v (%s)", err, email.ReasonOf(err))
	}
	if d := time.Since(start); d > 2*time.Second {
		t.Fatalf("took %v", d)
	}
}

// Header injection: a line break in a recipient name, a sender name or a reply-to address is
// refused before any connection; one in the subject's data is folded to a space, never a header.
func TestHeaderInjectionIsRefused(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	snd := sender(t, config(s, smtp.StartTLS))
	for name, mutate := range map[string]func(*email.Message){
		"recipient name": func(m *email.Message) { m.To.Name = "Asha\r\nBcc: victim@elsewhere.example" },
		"sender name":    func(m *email.Message) { m.From.Name = "HR\r\nBcc: victim@elsewhere.example" },
		"sender address": func(m *email.Message) { m.From.Email = "hr@acube.example\r\nBcc: victim@elsewhere.example" },
		"reply-to":       func(m *email.Message) { m.ReplyTo = "hr@acube.example\nBcc: victim@elsewhere.example" },
	} {
		m := notification("outbox:inject-1")
		mutate(&m)
		if _, err := snd.Send(context.Background(), m); !errors.Is(err, email.ErrInvalidMessage) {
			t.Fatalf("%s: %v", name, err)
		}
	}
	if len(s.Commands()) != 0 {
		t.Fatalf("a refused message opened a connection: %v", s.Commands())
	}
	m := notification("outbox:inject-2")
	m.Data["subject"] = "Ready\r\nBcc: victim@elsewhere.example"
	if _, err := snd.Send(context.Background(), m); err != nil {
		t.Fatal(err)
	}
	data := s.Messages()[0].Data
	if strings.Contains(data, "\r\nBcc:") || !strings.Contains(data, "Subject: Ready Bcc: victim@elsewhere.example\r\n") {
		t.Fatalf("subject:\n%s", data)
	}
}

// The company's sender settings: its From name always; its From address only at a verified domain
// (otherwise the deployment's); its reply-to; names in any script are encoded.
func TestCompanySender(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	cfg := config(s, smtp.StartTLS)
	cfg.FromDomains = []string{"mail.acube.example", "tidewater.example"}
	snd := sender(t, cfg)
	m := notification("outbox:sender-1")
	m.From = email.Address{Name: "Tidewater HR", Email: "people@tidewater.example"}
	m.ReplyTo = "hr-desk@tidewater.example"
	if _, err := snd.Send(context.Background(), m); err != nil {
		t.Fatal(err)
	}
	m = notification("outbox:sender-2")
	m.From = email.Address{Name: "ஆஷா HR", Email: "ceo@bank.example"}
	m.Data["subject"] = "உங்கள் payslip"
	if _, err := snd.Send(context.Background(), m); err != nil {
		t.Fatal(err)
	}
	msgs := s.Messages()
	if d := msgs[0].Data; !strings.Contains(d, "From: \"Tidewater HR\" <people@tidewater.example>\r\n") || !strings.Contains(d, "Reply-To: <hr-desk@tidewater.example>\r\n") {
		t.Fatalf("company sender:\n%s", d)
	}
	if msgs[0].From != "hr-portal@mail.acube.example" {
		t.Fatalf("the envelope sender is always the deployment's: %s", msgs[0].From)
	}
	d := msgs[1].Data
	if strings.Contains(d, "ceo@bank.example") || !strings.Contains(d, "<hr-portal@mail.acube.example>\r\n") ||
		!strings.Contains(d, "From: =?utf-8?") || !strings.Contains(d, "Subject: =?utf-8?") {
		t.Fatalf("an address outside the verified domains is replaced, and names are encoded:\n%s", d)
	}
}

// A kind with no screen to use it is final and sent nowhere.
func TestAnUnsupportedKindIsNotSent(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	m := notification("outbox:unsupported-1")
	m.Template, m.Data = "email_confirmation", map[string]string{"token": strings.Repeat("a", 64)}
	_, err := sender(t, config(s, smtp.StartTLS)).Send(context.Background(), m)
	if !errors.Is(err, email.ErrPermanent) || email.ReasonOf(err) != "unsupported_kind" || len(s.Commands()) != 0 {
		t.Fatalf("%v %s %v", err, email.ReasonOf(err), s.Commands())
	}
}

// The credentials never print, and a configuration without TLS or with half the credentials is
// refused.
func TestConfig(t *testing.T) {
	cfg := smtp.Config{Host: "smtp.acube.example", Port: 587, Mode: smtp.StartTLS, Username: user, Password: pass,
		EnvelopeFrom: "hr-portal@mail.acube.example", Origin: "https://hrms.acube.example"}
	for _, out := range []string{fmt.Sprint(cfg), fmt.Sprintf("%+v", cfg), fmt.Sprintf("%#v", cfg)} {
		if strings.Contains(out, pass) || strings.Contains(out, user) {
			t.Fatalf("printed %s", out)
		}
	}
	if _, err := smtp.New(cfg); err != nil {
		t.Fatal(err)
	}
	for name, mutate := range map[string]func(*smtp.Config){
		"plain text": func(c *smtp.Config) { c.Mode = "plain" },
		"no mode":    func(c *smtp.Config) { c.Mode = "" },
		"half auth":  func(c *smtp.Config) { c.Password = "" },
		"bad sender": func(c *smtp.Config) { c.EnvelopeFrom = "not an address" },
		"no host":    func(c *smtp.Config) { c.Host = "" },
		"bad port":   func(c *smtp.Config) { c.Port = 0 },
		"no origin":  func(c *smtp.Config) { c.Origin = "" },
	} {
		c := cfg
		mutate(&c)
		if _, err := smtp.New(c); err == nil {
			t.Fatalf("%s accepted", name)
		} else if strings.Contains(err.Error(), pass) {
			t.Fatalf("%s: the error holds the password", name)
		}
	}
}

// Z-92a2 (owner decision D-40, ADR-014): a scheduled report's file goes as a MIME attachment of
// the report_file email, with the text part first; the file's bytes arrive unchanged.
func TestAReportFileIsAttached(t *testing.T) {
	s := sink(t, smtptest.Options{Mode: smtptest.StartTLS, Username: user, Password: pass})
	snd := sender(t, config(s, smtp.StartTLS))
	m := notification("outbox:0193a1b2-0000-7000-8000-00000000d002")
	m.Template = "report_file"
	m.Data = map[string]string{"subject": "Your scheduled report: Headcount", "intro": "Hi Asha, your scheduled report is ready.",
		"title": "Headcount, on 24 Dec 2026", "link": "/reports/saved/0193a1b2-0000-7000-8000-00000000e001"}
	file := []byte("Branch,People\r\nHead office,12\r\n")
	m.Attachments = []email.Attachment{{Name: "Headcount 2026-12-24.csv", ContentType: "text/csv", Data: file}}
	if _, err := snd.Send(context.Background(), m); err != nil {
		t.Fatal(err)
	}
	raw := s.Messages()[0].Data
	for _, want := range []string{
		"Content-Type: multipart/mixed; boundary=",
		"Content-Type: text/plain; charset=utf-8",
		"Content-Disposition: attachment; filename=\"Headcount 2026-12-24.csv\"",
		"Content-Type: text/csv",
		"Content-Transfer-Encoding: base64",
		"The report is attached: Headcount 2026-12-24.csv.",
	} {
		if !strings.Contains(raw, want) {
			t.Fatalf("message lacks %q:\n%s", want, raw)
		}
	}
	msg, err := mail.ReadMessage(strings.NewReader(raw))
	if err != nil {
		t.Fatal(err)
	}
	_, params, err := mime.ParseMediaType(msg.Header.Get("Content-Type"))
	if err != nil {
		t.Fatal(err)
	}
	r := multipart.NewReader(msg.Body, params["boundary"])
	if p, err := r.NextPart(); err != nil || !strings.HasPrefix(p.Header.Get("Content-Type"), "text/plain") {
		t.Fatalf("first part %v %v", p, err)
	}
	p, err := r.NextPart()
	if err != nil {
		t.Fatal(err)
	}
	got, err := io.ReadAll(base64.NewDecoder(base64.StdEncoding, p))
	if err != nil || !bytes.Equal(got, file) {
		t.Fatalf("attachment %q %v", got, err)
	}
}
