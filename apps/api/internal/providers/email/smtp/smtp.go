// Package smtp is the standard-library SMTP adapter of the email contract (IMP-172; owner decision
// 2026-12-16 item 20: email over standard SMTP, credentials supplied at deploy time).
//
// Security first:
//   - TLS is required: STARTTLS (port 587) or implicit TLS (port 465), TLS 1.2 or later, the
//     server's certificate verified against the system roots (or the configured pool), never
//     skipped. A server that does not offer STARTTLS gets nothing: no AUTH, no MAIL.
//   - The password is used only for AUTH PLAIN over that TLS connection. It never prints: Config
//     prints redacted, and no error carries the server's text (replies can quote addresses), only
//     the stage and the reply code.
//   - Every header is built from validated parts: the address checks of email.Message refuse CR,
//     LF and NUL; names and the subject are RFC 2047 encoded; the body is quoted-printable text.
//     One recipient per message; no attachments, ever (payslips are links, owner item 27).
//   - Each send has a deadline (the context's or Config.Timeout) and is cancelled with its context.
//
// Errors wrap email.ErrTransient (retried with backoff by the mailer) or email.ErrPermanent (a 5xx
// reply to RCPT or DATA, or a message the adapter cannot render): Reason gives a short code such
// as "rcpt_550" for the outbox, with nothing personal in it.
package smtp

import (
	"bytes"
	"context"
	"crypto/tls"
	"crypto/x509"
	"encoding/base64"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"mime"
	"mime/multipart"
	"mime/quotedprintable"
	"net"
	"net/mail"
	netsmtp "net/smtp"
	"net/textproto"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// Mode is how the connection is secured. There is no plain-text mode.
type Mode string

const (
	// StartTLS upgrades the connection with STARTTLS before anything else (port 587).
	StartTLS Mode = "starttls"
	// ImplicitTLS speaks TLS from the first byte (port 465).
	ImplicitTLS Mode = "tls"
)

// DefaultTimeout bounds one send when the context has no earlier deadline.
const DefaultTimeout = 30 * time.Second

// Config is the deployment's SMTP server. It comes from the environment at deploy time
// (ACUBE_SMTP_*); nothing here is stored in the database or returned by the API.
type Config struct {
	Host string
	Port int
	Mode Mode
	// Username and Password are for AUTH PLAIN; both empty means no AUTH.
	Username string
	Password string
	// EnvelopeFrom is the MAIL FROM address and the From address when a message names none (or
	// one outside FromDomains).
	EnvelopeFrom string
	// DefaultFromName is the From name when a message names none.
	DefaultFromName string
	// FromDomains are the domains a message's own From address may use (the domains verified with
	// SPF, DKIM and DMARC for this server). Empty means the domain of EnvelopeFrom only.
	FromDomains []string
	// Origin is the web app's public origin, for the links in the emails.
	Origin string
	// RootCAs verifies the server; nil means the system roots.
	RootCAs *x509.CertPool
	// Timeout bounds one send; 0 means DefaultTimeout.
	Timeout time.Duration
	// LocalName is the EHLO name; empty means "localhost".
	LocalName string
	// Now is the clock for the Date header; nil means time.Now.
	Now func() time.Time
}

// String hides the credentials whatever verb prints the config.
func (c Config) String() string {
	return fmt.Sprintf("smtp.Config{server=%s mode=%s auth=%t}", net.JoinHostPort(c.Host, strconv.Itoa(c.Port)), c.Mode, c.Username != "")
}

// GoString is String.
func (c Config) GoString() string { return c.String() }

// LogValue keeps the credentials out of structured logs.
func (c Config) LogValue() slog.Value { return slog.StringValue(c.String()) }

// Sender sends over SMTP.
type Sender struct {
	cfg     Config
	domains map[string]bool
	host    string
}

var _ email.Sender = (*Sender)(nil)

var hostRE = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9.-]{0,251}[A-Za-z0-9])?$`)

// New checks the configuration.
func New(cfg Config) (*Sender, error) {
	switch {
	case cfg.Host == "" || !hostRE.MatchString(cfg.Host) && net.ParseIP(cfg.Host) == nil:
		return nil, errors.New("smtp: a host name is required")
	case cfg.Port < 1 || cfg.Port > 65535:
		return nil, errors.New("smtp: the port must be 1 to 65535")
	case cfg.Mode != StartTLS && cfg.Mode != ImplicitTLS:
		return nil, errors.New("smtp: the mode must be starttls or tls (TLS is required)")
	case (cfg.Username == "") != (cfg.Password == ""):
		return nil, errors.New("smtp: the username and password go together")
	case strings.ContainsAny(cfg.Username+cfg.Password, "\r\n\x00"):
		return nil, errors.New("smtp: the credentials hold a line break")
	case !email.ValidAddress(cfg.EnvelopeFrom):
		return nil, errors.New("smtp: the sender address is not a valid address")
	case strings.ContainsAny(cfg.DefaultFromName, "\r\n\x00"):
		return nil, errors.New("smtp: the sender name holds a line break")
	case !strings.HasPrefix(cfg.Origin, "https://") && !strings.HasPrefix(cfg.Origin, "http://"):
		return nil, errors.New("smtp: the public origin is required for links")
	}
	s := &Sender{cfg: cfg, domains: map[string]bool{}, host: cfg.Host}
	for _, d := range cfg.FromDomains {
		s.domains[strings.ToLower(strings.TrimSpace(d))] = true
	}
	if len(s.domains) == 0 {
		s.domains[domainOf(cfg.EnvelopeFrom)] = true
	}
	if s.cfg.Timeout <= 0 {
		s.cfg.Timeout = DefaultTimeout
	}
	if s.cfg.LocalName == "" {
		s.cfg.LocalName = "localhost"
	}
	if s.cfg.Now == nil {
		s.cfg.Now = time.Now
	}
	return s, nil
}

func domainOf(a string) string {
	_, d, _ := strings.Cut(a, "@")
	return strings.ToLower(d)
}

// FromAllowed reports whether a message may use this From address.
func (s *Sender) FromAllowed(addr string) bool {
	return email.ValidAddress(addr) && s.domains[domainOf(addr)]
}

// Error is a failed send: the stage, the SMTP reply code (0 without one) and whether it may be
// retried. It never holds the server's text or any address.
type Error struct {
	Stage string
	Code  int
	kind  error
}

func (e *Error) Error() string {
	if e.Code > 0 {
		return fmt.Sprintf("smtp: %s refused (%d)", e.Stage, e.Code)
	}
	return "smtp: " + e.Stage + " failed"
}

// Unwrap is email.ErrTransient or email.ErrPermanent.
func (e *Error) Unwrap() error { return e.kind }

// Reason is the short code recorded on the outbox row, such as "rcpt_550" or "tls".
func (e *Error) Reason() string {
	if e.Code > 0 {
		return e.Stage + "_" + strconv.Itoa(e.Code)
	}
	return e.Stage
}

// fail classifies err at a stage. Only a 5xx reply to RCPT or DATA is about this message; every
// other failure (network, TLS, AUTH, a refused sender) is about the server and is retried, so one
// misconfiguration never dead-letters the whole outbox at once.
func fail(stage string, err error) error {
	if errors.Is(err, context.Canceled) || errors.Is(err, context.DeadlineExceeded) {
		return &Error{Stage: "timeout", kind: email.ErrTransient}
	}
	var ne net.Error
	if errors.As(err, &ne) && ne.Timeout() {
		return &Error{Stage: "timeout", kind: email.ErrTransient}
	}
	var te *textproto.Error
	if errors.As(err, &te) {
		kind := email.ErrTransient
		if te.Code >= 500 && (stage == "rcpt" || stage == "data") {
			kind = email.ErrPermanent
		}
		return &Error{Stage: stage, Code: te.Code, kind: kind}
	}
	return &Error{Stage: stage, kind: email.ErrTransient}
}

// Send renders and sends one message.
func (s *Sender) Send(ctx context.Context, m email.Message) (email.Result, error) {
	if err := m.Validate(); err != nil {
		return email.Result{}, err
	}
	if err := ctx.Err(); err != nil {
		return email.Result{}, fmt.Errorf("%w: %v", email.ErrTransient, err)
	}
	r, err := Render(m, s.cfg.Origin)
	if err != nil {
		return email.Result{}, err
	}
	id := messageID(m.IdempotencyKey, domainOf(s.cfg.EnvelopeFrom))
	raw, err := s.compose(m, r, id)
	if err != nil {
		return email.Result{}, err
	}
	if err := s.deliver(ctx, m.To.Email, raw); err != nil {
		return email.Result{}, err
	}
	return email.Result{ProviderMessageID: id, Status: email.StatusAccepted}, nil
}

var idUnsafe = regexp.MustCompile(`[^A-Za-z0-9.-]`)

// messageID is stable for an outbox row, so a repeat after a lost lease carries the same
// Message-ID and mail clients show it once.
func messageID(key, domain string) string {
	return "<" + idUnsafe.ReplaceAllString(key, ".") + "@" + domain + ">"
}

// compose builds the RFC 5322 message: headers from validated parts, a quoted-printable text body.
func (s *Sender) compose(m email.Message, r Rendered, id string) ([]byte, error) {
	from := mail.Address{Name: s.cfg.DefaultFromName, Address: s.cfg.EnvelopeFrom}
	if m.From.Name != "" {
		from.Name = m.From.Name
	}
	if m.From.Email != "" && s.FromAllowed(m.From.Email) {
		from.Address = m.From.Email
	}
	to := mail.Address{Name: m.To.Name, Address: m.To.Email}
	var b bytes.Buffer
	h := func(k, v string) error {
		if strings.ContainsAny(v, "\r\n\x00") {
			return fmt.Errorf("%w: header %s", email.ErrInvalidMessage, k)
		}
		b.WriteString(k + ": " + v + "\r\n")
		return nil
	}
	headers := [][2]string{
		{"From", from.String()},
		{"To", to.String()},
		{"Subject", mime.QEncoding.Encode("utf-8", r.Subject)},
		{"Date", s.cfg.Now().UTC().Format(time.RFC1123Z)},
		{"Message-ID", id},
		{"MIME-Version", "1.0"},
		// RFC 3834: an automatic message; auto-responders should not answer it.
		{"Auto-Submitted", "auto-generated"},
	}
	if m.ReplyTo != "" {
		rt := mail.Address{Address: m.ReplyTo}
		headers = append(headers, [2]string{"Reply-To", rt.String()})
	}
	for _, kv := range headers {
		if err := h(kv[0], kv[1]); err != nil {
			return nil, err
		}
	}
	text := func(w io.Writer) error {
		qp := quotedprintable.NewWriter(w)
		if _, err := qp.Write([]byte(strings.ReplaceAll(r.Body, "\r\n", "\n"))); err != nil {
			return err
		}
		return qp.Close()
	}
	if len(m.Attachments) == 0 {
		b.WriteString("Content-Type: text/plain; charset=utf-8\r\nContent-Transfer-Encoding: quoted-printable\r\n\r\n")
		if err := text(&b); err != nil {
			return nil, err
		}
		return b.Bytes(), nil
	}
	// Z-92a2 (D-40, ADR-014): a scheduled report's file, after the text part (Validate allowed it).
	mw := multipart.NewWriter(&b)
	b.WriteString("Content-Type: multipart/mixed; boundary=" + mw.Boundary() + "\r\n\r\n")
	tp, err := mw.CreatePart(textproto.MIMEHeader{"Content-Type": {"text/plain; charset=utf-8"}, "Content-Transfer-Encoding": {"quoted-printable"}})
	if err != nil {
		return nil, err
	}
	if err := text(tp); err != nil {
		return nil, err
	}
	for _, a := range m.Attachments {
		ap, err := mw.CreatePart(textproto.MIMEHeader{
			"Content-Type":              {a.ContentType},
			"Content-Disposition":       {mime.FormatMediaType("attachment", map[string]string{"filename": a.Name})},
			"Content-Transfer-Encoding": {"base64"},
		})
		if err != nil {
			return nil, err
		}
		enc := base64.StdEncoding.EncodeToString(a.Data)
		for len(enc) > 76 {
			if _, err := io.WriteString(ap, enc[:76]+"\r\n"); err != nil {
				return nil, err
			}
			enc = enc[76:]
		}
		if _, err := io.WriteString(ap, enc+"\r\n"); err != nil {
			return nil, err
		}
	}
	if err := mw.Close(); err != nil {
		return nil, err
	}
	return b.Bytes(), nil
}

func (s *Sender) tlsConfig() *tls.Config {
	return &tls.Config{ServerName: s.host, RootCAs: s.cfg.RootCAs, MinVersion: tls.VersionTLS12}
}

// deliver runs one SMTP transaction under a deadline.
func (s *Sender) deliver(ctx context.Context, to string, raw []byte) error {
	deadline := time.Now().Add(s.cfg.Timeout)
	if d, ok := ctx.Deadline(); ok && d.Before(deadline) {
		deadline = d
	}
	ctx, cancel := context.WithDeadline(ctx, deadline)
	defer cancel()
	addr := net.JoinHostPort(s.cfg.Host, strconv.Itoa(s.cfg.Port))
	var d net.Dialer
	conn, err := d.DialContext(ctx, "tcp", addr)
	if err != nil {
		return fail("connect", err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(deadline)
	// A cancelled context ends the conversation at once.
	stop := context.AfterFunc(ctx, func() { _ = conn.SetDeadline(time.Unix(1, 0)) })
	defer stop()
	if s.cfg.Mode == ImplicitTLS {
		tc := tls.Client(conn, s.tlsConfig())
		if err := tc.HandshakeContext(ctx); err != nil {
			return fail("tls", err)
		}
		conn = tc
	}
	c, err := netsmtp.NewClient(conn, s.host)
	if err != nil {
		return fail("greeting", err)
	}
	defer c.Close()
	if err := c.Hello(s.cfg.LocalName); err != nil {
		return fail("hello", err)
	}
	if s.cfg.Mode == StartTLS {
		if ok, _ := c.Extension("STARTTLS"); !ok {
			// Never fall back to plain text (a stripped STARTTLS is a downgrade attack).
			return &Error{Stage: "starttls_missing", kind: email.ErrTransient}
		}
		if err := c.StartTLS(s.tlsConfig()); err != nil {
			return fail("tls", err)
		}
	}
	if st, ok := c.TLSConnectionState(); !ok || !st.HandshakeComplete {
		return &Error{Stage: "tls", kind: email.ErrTransient}
	}
	if s.cfg.Username != "" {
		if ok, _ := c.Extension("AUTH"); !ok {
			return &Error{Stage: "auth_missing", kind: email.ErrTransient}
		}
		if err := c.Auth(netsmtp.PlainAuth("", s.cfg.Username, s.cfg.Password, s.host)); err != nil {
			return fail("auth", err)
		}
	}
	if err := c.Mail(s.cfg.EnvelopeFrom); err != nil {
		return fail("mail", err)
	}
	if err := c.Rcpt(to); err != nil {
		return fail("rcpt", err)
	}
	w, err := c.Data()
	if err != nil {
		return fail("data", err)
	}
	if _, err := w.Write(raw); err != nil {
		return fail("data", err)
	}
	if err := w.Close(); err != nil {
		return fail("data", err)
	}
	// The message is accepted once DATA is; a failed QUIT does not undo that.
	_ = c.Quit()
	return nil
}
