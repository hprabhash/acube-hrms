// Package email is ACUBE's contract for sending transactional email.
//
// Email is asynchronous. The mailer worker (Prompt 09) claims a row from the
// encrypted outbox, renders the template, and calls Sender.Send. Send returning
// StatusAccepted means only that the provider accepted the message. Delivery,
// bounces and complaints arrive later as provider events, verified by signature,
// and are recorded against the outbox row (docs/architecture/EMAIL_PROVIDERS.md).
//
// Each message has exactly one recipient, so one person's address is never
// disclosed to another. Vendor types never leave the adapter.
package email

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strings"
)

// Errors. Only ErrTransient is retried; everything else is final for that message.
var (
	ErrInvalidMessage = errors.New("email: invalid message")
	ErrTransient      = errors.New("email: transient provider failure")
	ErrPermanent      = errors.New("email: permanent failure")
	ErrSuppressed     = errors.New("email: recipient is suppressed")
)

// Status is what the provider reported when it took the message.
type Status string

// StatusAccepted is the only status Send returns: never "delivered".
const StatusAccepted Status = "accepted"

// Address is one recipient.
type Address struct {
	Email string
	Name  string
}

// TemplateID names a template, for example "invitation" or "password_reset".
type TemplateID string

// Message is one transactional email.
type Message struct {
	// IdempotencyKey is stable across retries of the same outbox row; adapters
	// pass it to providers that support idempotency.
	IdempotencyKey string
	To             Address
	Template       TemplateID
	Locale         string
	// Data holds template values. They may contain tokens (an invitation link),
	// so they are never logged.
	Data map[string]string
	// Correlation holds non-personal identifiers (outbox ID, company ID) for
	// tracing and for matching provider events.
	Correlation map[string]string
	// From is the company's sender (IMP-172): its name, and an address the adapter uses only at a
	// domain the operator verified. Empty fields fall back to the deployment's sender.
	From Address
	// ReplyTo is the company's reply-to address, or empty.
	ReplyTo string
	// Attachments is a scheduled report's file (Z-92a2; owner decision D-40; ADR-014): at most
	// one, only on the report_file template, never on any other email (owner item 27: a payslip
	// email only says it is ready). Never logged.
	Attachments []Attachment
}

// Attachment is one file sent with a message.
type Attachment struct {
	Name, ContentType string
	Data              []byte
}

// MaxAttachmentBytes caps a scheduled report's file (ADR-014); a larger one goes as the link only.
const MaxAttachmentBytes = 5 << 20

// attachmentTypes are the files a report may attach (D-30 (2)), by extension.
var attachmentTypes = map[string]string{
	".csv":  "text/csv",
	".xlsx": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
	".pdf":  "application/pdf",
}

var attachmentName = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9 ._(),&-]{0,150}\.(csv|xlsx|pdf)$`)

func (a Attachment) valid() bool {
	if !attachmentName.MatchString(a.Name) || strings.Contains(a.Name, "..") || len(a.Data) == 0 || len(a.Data) > MaxAttachmentBytes {
		return false
	}
	return attachmentTypes[a.Name[strings.LastIndex(a.Name, "."):]] == a.ContentType
}

// Result is the provider's acceptance.
type Result struct {
	ProviderMessageID string
	Status            Status
}

// Sender sends one message.
type Sender interface {
	Send(ctx context.Context, m Message) (Result, error)
}

var (
	idemKey    = regexp.MustCompile(`^[A-Za-z0-9._:-]{1,128}$`)
	templateID = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)
	locale     = regexp.MustCompile(`^[a-z]{2}(-[A-Z]{2})?$`)
	corrKey    = regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)
	// Correlation must carry identifiers, not personal data.
	personalKeys = map[string]bool{"email": true, "name": true, "phone": true, "address": true, "to": true}
)

// Validate checks the message before any provider call.
func (m Message) Validate() error {
	fail := func(why string) error { return fmt.Errorf("%w: %s", ErrInvalidMessage, why) }
	switch {
	case !idemKey.MatchString(m.IdempotencyKey):
		return fail("idempotency key")
	case !validAddress(m.To.Email):
		return fail("recipient address")
	case strings.ContainsAny(m.To.Name, "\r\n\x00"):
		return fail("recipient name")
	case strings.ContainsAny(m.From.Name, "\r\n\x00"):
		return fail("sender name")
	case m.From.Email != "" && !validAddress(m.From.Email):
		return fail("sender address")
	case m.ReplyTo != "" && !validAddress(m.ReplyTo):
		return fail("reply-to address")
	case !templateID.MatchString(string(m.Template)):
		return fail("template")
	case !locale.MatchString(m.Locale):
		return fail("locale")
	case len(m.Attachments) > 0 && m.Template != "report_file":
		return fail("only a scheduled report's email carries a file")
	case len(m.Attachments) > 1:
		return fail("one attachment at most")
	case len(m.Attachments) == 1 && !m.Attachments[0].valid():
		return fail("attachment")
	}
	for k, v := range m.Correlation {
		if !corrKey.MatchString(k) || personalKeys[k] || strings.Contains(v, "@") {
			return fail("correlation must hold identifiers only")
		}
	}
	return nil
}

// String describes the message for logs without its data or address.
func (m Message) String() string {
	return fmt.Sprintf("email.Message{key=%s template=%s locale=%s}", m.IdempotencyKey, m.Template, m.Locale)
}

// IsRetryable reports whether a send may be retried later.
func IsRetryable(err error) bool { return errors.Is(err, ErrTransient) }

var (
	localRE = regexp.MustCompile("^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(\\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$")
	labelRE = regexp.MustCompile(`^[A-Za-z0-9]([A-Za-z0-9-]{0,61}[A-Za-z0-9])?$`)
)

// validAddress accepts a deliberately scoped form: a dot-atom local part (no
// quoted strings) and an ASCII domain (internationalized domains in their
// xn-- form) of at least two labels (CX-P17-M3).
func validAddress(a string) bool {
	if len(a) > 254 || strings.Count(a, "@") != 1 {
		return false
	}
	local, domain, _ := strings.Cut(a, "@")
	if len(local) == 0 || len(local) > 64 || !localRE.MatchString(local) || len(domain) > 253 {
		return false
	}
	labels := strings.Split(domain, ".")
	if len(labels) < 2 {
		return false
	}
	for _, l := range labels {
		if !labelRE.MatchString(l) {
			return false
		}
	}
	return true
}
