// Package notify is ACUBE's contract for notification channels.
//
// Intent is separate from delivery (ADR-009, docs/architecture/NOTIFICATIONS.md):
// the application first stores the notification in PostgreSQL, in the same
// transaction as the change that caused it, and enqueues one delivery job per
// channel. A Channel only delivers. A channel failure never loses the stored
// notification; the job retries or ends in the dead set.
//
// The first release has two channels: in-app (the stored row itself, with
// read/unread state) and email (through the outbox). SMS, WhatsApp and push are
// future optional channels, not first-release dependencies.
package notify

import (
	"context"
	"errors"
	"fmt"
	"regexp"
)

// Errors. Only ErrTransient is retried.
var (
	ErrInvalid   = errors.New("notify: invalid notification")
	ErrTransient = errors.New("notify: transient channel failure")
	ErrPermanent = errors.New("notify: permanent channel failure")
)

// Notification is a stored notification as a channel sees it. Data holds
// identifiers for the template, not personal data.
type Notification struct {
	ID       string
	TenantID string
	UserID   string
	Template string
	Locale   string
	Data     map[string]string
}

// Receipt is the channel's record of a delivery.
type Receipt struct {
	Channel   string
	Reference string
}

// Channel delivers a stored notification. Deliver is idempotent per
// notification ID: a retry returns the first receipt.
type Channel interface {
	Name() string
	Deliver(ctx context.Context, n Notification) (Receipt, error)
}

var (
	uuidRE     = regexp.MustCompile(`^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$`)
	templateRE = regexp.MustCompile(`^[a-z][a-z0-9_]{0,63}$`)
	localeRE   = regexp.MustCompile(`^[a-z]{2}(-[A-Z]{2})?$`)
	dataKeyRE  = regexp.MustCompile(`^[a-z][a-z0-9_]{0,31}$`)
)

// Validate checks a notification before delivery.
func (n Notification) Validate() error {
	fail := func(why string) error { return fmt.Errorf("%w: %s", ErrInvalid, why) }
	switch {
	case !uuidRE.MatchString(n.ID):
		return fail("ID")
	case !uuidRE.MatchString(n.TenantID):
		return fail("company ID")
	case !uuidRE.MatchString(n.UserID):
		return fail("user ID")
	case !templateRE.MatchString(n.Template):
		return fail("template")
	case !localeRE.MatchString(n.Locale):
		return fail("locale")
	}
	for k := range n.Data {
		if !dataKeyRE.MatchString(k) {
			return fail("data key")
		}
	}
	return nil
}

// IsRetryable reports whether a delivery may be retried later.
func IsRetryable(err error) bool { return errors.Is(err, ErrTransient) }
