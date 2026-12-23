// Package mailer delivers the encrypted email outbox (v16 section 11.6; U-1, owner answer
// A16 of 2026-12-10; P09 D-7; IMP-173).
//
// One step: claim the oldest claimable row as acube_mailer (a 300-second lease, the attempt
// counted), decrypt its payload with the mailer's private key, send it through the email
// provider, and mark it sent only after the provider accepted it, under the same lease. A
// failure is recorded under the lease when the store can (IMP-173): a retryable one waits with
// backoff (1, 5, 30 and 120 minutes), a permanent one, or the fifth attempt, is dead-lettered
// (failed, with a short reason code). Otherwise the lease expires and the row is claimed again,
// and after 5 attempts the database marks it failed. Sends are spaced by MinInterval (the
// deployment's rate limit). Logs carry the outbox ID, kind, attempt and reason code, never the
// token, the payload or the recipient.
package mailer

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"log/slog"
	"sync"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// Claim is one claimed outbox row.
type Claim struct {
	ID, Lease, Kind, Recipient string
	Payload                    []byte // encrypted to the mailer's public key
	Attempt                    int
	// Sender is the company's sender settings (IMP-172); nil when the store does not read them.
	Sender *Sender
}

// Sender is a company's email sender settings, read under the claim's lease.
type Sender struct {
	// SendingEnabled is the company's switch for notification email (off by default).
	SendingEnabled bool
	// FromName is the company's From name (its own name when it set none).
	FromName string
	// FromAddress and ReplyTo are the company's, or empty.
	FromAddress, ReplyTo string
}

// Store is the outbox, through app.mailer_claim_next and app.mailer_mark_sent.
type Store interface {
	// Claim returns nil when nothing is claimable.
	Claim(ctx context.Context) (*Claim, error)
	// MarkSent reports false when the lease was lost (expired and reclaimed).
	MarkSent(ctx context.Context, id, lease string) (bool, error)
}

// Failer is a store that records a failed attempt under the lease (app.mailer_mark_failed): a
// permanent failure, or the last attempt, dead-letters the row; otherwise it waits with backoff.
// It reports false when the lease was lost.
type Failer interface {
	MarkFailed(ctx context.Context, id, lease, reason string, permanent bool) (bool, error)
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
	// MinInterval spaces sends (the deployment's rate limit, IMP-173); 0 means no spacing.
	MinInterval time.Duration
	last        time.Time
	// held, set while RunExclusive holds the deployment's lock, is checked before each send.
	held func(context.Context) error
}

// errLockLost stops the loop: the deployment's mailer lock ended before a send.
var errLockLost = errors.New("mailer: lock lost")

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
		return true, m.fail(ctx, log, c, "undecryptable", true)
	}
	// The company turned notification email off after this row was queued (IMP-172): dead-letter
	// it rather than send it. Account emails (invitations, resets) do not depend on the switch.
	if c.Kind == "notification" && c.Sender != nil && !c.Sender.SendingEnabled {
		log.Info("not sent: the company's email sending is off")
		return true, m.fail(ctx, log, c, "sending_off", true)
	}
	msg := message(c, plain)
	if err := m.wait(ctx); err != nil {
		return true, nil // stopping: the lease expires and the row is claimed again
	}
	if m.held != nil {
		if err := m.held(ctx); err != nil {
			// Another replica may hold the lock now: send nothing; the lease expires and the
			// holder claims the row again.
			log.Warn("not sent: the mailer lock was lost")
			return true, errLockLost
		}
	}
	_, err = m.Sender.Send(ctx, msg)
	m.last = time.Now()
	if err != nil {
		reason := email.ReasonOf(err)
		log.Warn("send failed", "retryable", email.IsRetryable(err), "reason", reason)
		return true, m.fail(ctx, log, c, reason, !email.IsRetryable(err))
	}
	ok, err := m.Store.MarkSent(ctx, c.ID, c.Lease)
	switch {
	case err != nil:
		log.Error("accepted by the provider but not marked sent")
		return true, err
	case !ok:
		// The lease ended before the mark: the row may be sent again under a new lease. The
		// idempotency key (the outbox ID) is the Message-ID, so the repeat is the same message.
		log.Warn("lease lost before the row was marked sent")
	default:
		log.Info("sent")
	}
	return true, nil
}

// fail records a failed attempt when the store can; otherwise the lease simply expires.
func (m *Mailer) fail(ctx context.Context, log *slog.Logger, c *Claim, reason string, permanent bool) error {
	f, ok := m.Store.(Failer)
	if !ok {
		return nil
	}
	held, err := f.MarkFailed(ctx, c.ID, c.Lease, reason, permanent)
	switch {
	case err != nil:
		log.Error("failure not recorded")
		return err
	case !held:
		log.Warn("lease lost before the failure was recorded")
	}
	return nil
}

// wait spaces sends by MinInterval.
func (m *Mailer) wait(ctx context.Context) error {
	if m.MinInterval <= 0 || m.last.IsZero() {
		return nil
	}
	d := time.Until(m.last.Add(m.MinInterval))
	if d <= 0 {
		return nil
	}
	select {
	case <-ctx.Done():
		return ctx.Err()
	case <-time.After(d):
		return nil
	}
}

// Run works the outbox until ctx ends, waiting idle between empty polls. Under RunExclusive it
// also ends when the lock is found lost before a send.
func (m *Mailer) Run(ctx context.Context, idle time.Duration) error {
	for {
		worked, err := m.RunOnce(ctx)
		if errors.Is(err, errLockLost) {
			return nil
		}
		if err != nil && !errors.Is(err, context.Canceled) {
			m.Log.Error("outbox unavailable")
		}
		if worked && err == nil {
			if ctx.Err() != nil {
				return nil
			}
			continue
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(idle):
		}
	}
}

// Lock is a deployment-wide lock (a PostgreSQL session advisory lock in the API). Only its
// holder works the outbox, so MinInterval spaces the deployment's sends however many API
// replicas run (IMP-173, Codex finding).
type Lock interface {
	// Acquire reports whether this process now holds the lock.
	Acquire(ctx context.Context) (bool, error)
	// Held reports an error once the lock is lost (its session ended).
	Held(ctx context.Context) error
	// Release gives the lock up.
	Release()
}

// RunExclusive works the outbox while this process holds lock, checking it before each send and
// every idle period; without it, it tries again every idle period. A lost lock stops the work:
// nothing more is sent. It returns when ctx ends, after releasing the lock. Held may be called
// from two goroutines; the Lock serialises it.
func (m *Mailer) RunExclusive(ctx context.Context, lock Lock, idle time.Duration) error {
	for {
		ok, err := lock.Acquire(ctx)
		if err != nil && ctx.Err() == nil {
			m.Log.Error("mailer lock unavailable")
		}
		if ok {
			m.Log.Info("mailer lock held: working the outbox")
			m.runHolding(ctx, lock, idle)
			lock.Release()
		}
		select {
		case <-ctx.Done():
			return nil
		case <-time.After(idle):
		}
	}
}

// runHolding runs the loop until ctx ends or the lock is lost.
func (m *Mailer) runHolding(ctx context.Context, lock Lock, idle time.Duration) {
	ctx, cancel := context.WithCancel(ctx)
	defer cancel()
	m.held = lock.Held
	defer func() { m.held = nil }()
	var wg sync.WaitGroup
	wg.Add(1)
	go func() {
		defer wg.Done()
		defer cancel() // the loop ended: the lock was found lost before a send
		_ = m.Run(ctx, idle)
	}()
	t := time.NewTicker(idle)
	defer t.Stop()
	for {
		select {
		case <-ctx.Done():
			wg.Wait()
			return
		case <-t.C:
			if err := lock.Held(ctx); err != nil && ctx.Err() == nil {
				m.Log.Warn("mailer lock lost: stopping")
				cancel()
			}
		}
	}
}

// message builds the provider message. A JSON object payload supplies its string fields as
// template data; an "email" field is the recipient (an email change is confirmed at the new
// address) and is not repeated in the data. Any other payload is the token itself. The company's
// sender settings name the sender and the reply-to address.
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
	// Z-92a2 (D-40, ADR-014): a scheduled report's file travels in its notification row's encrypted
	// payload (app.queue_report_file) and goes as the report_file email. An undecodable file leaves
	// the template's attachment check to refuse it.
	template := email.TemplateID(c.Kind)
	var files []email.Attachment
	if f, ok := data["file_base64"]; ok && c.Kind == "notification" {
		template = "report_file"
		if b, err := base64.StdEncoding.DecodeString(f); err == nil {
			files = []email.Attachment{{Name: data["file_name"], ContentType: data["file_type"], Data: b}}
		}
		delete(data, "file_name")
		delete(data, "file_type")
		delete(data, "file_base64")
	}
	msg := email.Message{
		IdempotencyKey: "outbox:" + c.ID,
		To:             email.Address{Email: to},
		Template:       template,
		Locale:         Locale,
		Data:           data,
		Correlation:    map[string]string{"outbox_id": c.ID},
		Attachments:    files,
	}
	if s := c.Sender; s != nil {
		msg.From = email.Address{Name: s.FromName, Email: s.FromAddress}
		msg.ReplyTo = s.ReplyTo
	}
	return msg
}
