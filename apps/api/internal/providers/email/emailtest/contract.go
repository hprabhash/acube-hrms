// Package emailtest is the contract every email.Sender adapter must pass.
// Adapters run it against the provider's sandbox; the fake runs it in CI.
package emailtest

import (
	"context"
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// Factory builds a fresh sender.
type Factory func(t *testing.T) email.Sender

// Run runs the contract.
func Run(t *testing.T, newSender Factory) {
	msg := email.Message{
		IdempotencyKey: "contract-1",
		To:             email.Address{Email: "success@simulator.example", Name: "Test"},
		Template:       "contract_test",
		Locale:         "en",
		Data:           map[string]string{"code": "000000"},
	}

	t.Run("an invalid message is refused before sending", func(t *testing.T) {
		s := newSender(t)
		bad := msg
		bad.To.Email = "no-at-sign"
		if _, err := s.Send(context.Background(), bad); !errors.Is(err, email.ErrInvalidMessage) {
			t.Fatalf("Send = %v, want ErrInvalidMessage", err)
		}
	})

	t.Run("a valid message is accepted, not delivered", func(t *testing.T) {
		s := newSender(t)
		r, err := s.Send(context.Background(), msg)
		if err != nil {
			t.Fatal(err)
		}
		if r.ProviderMessageID == "" {
			t.Fatal("no provider message ID")
		}
		if r.Status != email.StatusAccepted {
			t.Fatalf("Status = %q: acceptance by the provider is never delivery", r.Status)
		}
	})

	t.Run("a cancelled context never reports success", func(t *testing.T) {
		s := newSender(t)
		ctx, cancel := context.WithCancel(context.Background())
		cancel()
		m := msg
		m.IdempotencyKey = "contract-cancelled"
		if _, err := s.Send(ctx, m); err == nil {
			t.Fatal("Send succeeded with a cancelled context")
		} else if !email.IsRetryable(err) && !errors.Is(err, context.Canceled) {
			t.Fatalf("Send = %v, want a retryable error or context.Canceled", err)
		}
	})
}
