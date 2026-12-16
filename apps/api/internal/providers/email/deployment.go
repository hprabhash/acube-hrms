package email

import (
	"errors"
	"strings"
)

// ValidAddress reports whether a is an address the contract accepts (see validAddress).
func ValidAddress(a string) bool { return validAddress(a) }

// ReasonOf is the short, non-personal code of a send failure for the outbox and the logs: the
// adapter's own (an SMTP stage and reply code such as "rcpt_550"), or the contract error's.
func ReasonOf(err error) string {
	var r interface{ Reason() string }
	switch {
	case err == nil:
		return ""
	case errors.As(err, &r):
		return r.Reason()
	case errors.Is(err, ErrInvalidMessage):
		return "invalid_message"
	case errors.Is(err, ErrSuppressed):
		return "suppressed"
	case errors.Is(err, ErrPermanent):
		return "permanent"
	}
	return "transient"
}

// Deployment is what the operator set up for outgoing email (IMP-172), without any credential: the
// API reads it to show the Integrations card and to check a company's From address. A nil or empty
// Deployment means no SMTP server is set up, and nothing is sent.
type Deployment struct {
	// Server is the SMTP server as host:port; empty when none is set up.
	Server string
	// DefaultFrom is the envelope sender and the From address when a company names none.
	DefaultFrom string
	// FromDomains are the domains a company's From address may use.
	FromDomains []string
}

// Configured reports whether an SMTP server is set up.
func (d *Deployment) Configured() bool { return d != nil && d.Server != "" }

// FromAllowed reports whether a company may send from addr.
func (d *Deployment) FromAllowed(addr string) bool {
	if !d.Configured() || !validAddress(addr) {
		return false
	}
	_, dom, _ := strings.Cut(addr, "@")
	for _, f := range d.FromDomains {
		if strings.EqualFold(f, dom) {
			return true
		}
	}
	return false
}
