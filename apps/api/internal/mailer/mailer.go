// Package mailer delivers the encrypted email outbox (v16 section 11.6; U-1, owner answer
// A16 of 2026-12-10; P09 D-7).
//
// One step: claim the oldest claimable row as acube_mailer (a 300-second lease, the attempt
// counted), decrypt its payload with the mailer's private key, send it through the email
// provider, and mark it sent only after the provider accepted it, under the same lease. A
// failure leaves the row: its lease expires and it is claimed again, and after 5 attempts the
// database marks it failed. Logs carry the outbox ID, kind and attempt, never the token, the
// payload or the recipient.
package mailer

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// Claim is one claimed outbox row.
type Claim struct {
	ID, Lease, Kind, Recipient string
	Payload                    []byte // encrypted to the mailer's public key
	Attempt                    int
}

// Store is the outbox, through app.mailer_claim_next and app.mailer_mark_sent.
type Store interface {
	// Claim returns nil when nothing is claimable.
	Claim(ctx context.Context) (*Claim, error)
	// MarkSent reports false when the lease was lost (expired and reclaimed).
	MarkSent(ctx context.Context, id, lease string) (bool, error)
}

// Decrypter opens a payload with the mailer's private key.
type Decrypter interface {
	Decrypt(ciphertext []byte) ([]byte, error)
}

// Locale is the only locale until the owner approves others (a DEFAULT, IMP-046).
const Locale = "en"

// Mailer moves outbox rows to the email provider.
type Mailer struct {
	Store     Store
	Decrypter Decrypter
	Sender    email.Sender
	Log       *slog.Logger
}

// RunOnce handles at most one row and reports whether there was one. It returns an error
// only when the outbox itself cannot be reached.
func (m *Mailer) RunOnce(ctx context.Context) (bool, error) {
	c, err := m.Store.Claim(ctx)
	if err != nil {
		return false, err
	}
	if c == nil {
		return false, nil
	}
	log := m.Log.With("outbox_id", c.ID, "kind", c.Kind, "attempt", c.Attempt)
	plain, err := m.Decrypter.Decrypt(c.Payload)
	if err != nil {
		log.Error("payload cannot be decrypted")
		return true, nil
	}
	msg := message(c, plain)
	if _, err := m.Sender.Send(ctx, msg); err != nil {
		log.Warn("send failed", "retryable", email.IsRetryable(err))
		return true, nil
	}
	ok, err := m.Store.MarkSent(ctx, c.ID, c.Lease)
	switch {
	case err != nil:
		log.Error("accepted by the provider but not marked sent")
		return true, err
	case !ok:
		// The lease ended before the mark: the row may be sent again under a new lease. The
		// idempotency key (the outbox ID) lets a provider that supports it drop the repeat.
		log.Warn("lease lost before the row was marked sent")
	default:
		log.Info("sent")
	}
	return true, nil
}

// Run works the outbox until ctx ends, waiting idle between empty polls.
func (m *Mailer) Run(ctx context.Context, idle time.Duration) error {
	for {
		worked, err := m.RunOnce(ctx)
		if err != nil && !errors.Is(err, context.Canceled) {
			m.Log.Error("outbox unavailable")
		}
		if worked && err == nil {
			continue
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(idle):
		}
	}
}

// message builds the provider message. A JSON object payload supplies its string fields as
// template data; an "email" field is the recipient (an email change is confirmed at the new
// address) and is not repeated in the data. Any other payload is the token itself.
func message(c *Claim, plain []byte) email.Message {
	to := c.Recipient
	data := map[string]string{}
	var obj map[string]any
	if json.Unmarshal(plain, &obj) == nil && obj != nil {
		for k, v := range obj {
			if s, ok := v.(string); ok {
				data[k] = s
			}
		}
		if e := data["email"]; e != "" {
			to = e
			delete(data, "email")
		}
	} else {
		data["token"] = string(plain)
	}
	return email.Message{
		IdempotencyKey: "outbox:" + c.ID,
		To:             email.Address{Email: to},
		Template:       email.TemplateID(c.Kind),
		Locale:         Locale,
		Data:           data,
		Correlation:    map[string]string{"outbox_id": c.ID},
	}
}
