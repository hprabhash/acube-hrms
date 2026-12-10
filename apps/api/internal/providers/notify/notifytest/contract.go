// Package notifytest is the contract every notify.Channel must pass.
package notifytest

import (
	"context"
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/notify"
)

// Factory builds a fresh channel.
type Factory func(t *testing.T) notify.Channel

func valid() notify.Notification {
	return notify.Notification{
		ID:       "0193a1b2-0000-7000-8000-0000000000a1",
		TenantID: "0193a1b2-0000-7000-8000-000000000001",
		UserID:   "0193a1b2-0000-7000-8000-0000000000b1",
		Template: "leave_request_submitted",
		Locale:   "en",
		Data:     map[string]string{"request_id": "0193a1b2-0000-7000-8000-0000000000c1"},
	}
}

// Run runs the contract.
func Run(t *testing.T, newChannel Factory) {
	ctx := context.Background()

	t.Run("an invalid notification is refused", func(t *testing.T) {
		c := newChannel(t)
		n := valid()
		n.TenantID = ""
		if _, err := c.Deliver(ctx, n); !errors.Is(err, notify.ErrInvalid) {
			t.Fatalf("Deliver = %v, want ErrInvalid", err)
		}
	})

	t.Run("delivery is idempotent per notification", func(t *testing.T) {
		c := newChannel(t)
		a, err := c.Deliver(ctx, valid())
		if err != nil {
			t.Fatal(err)
		}
		b, err := c.Deliver(ctx, valid())
		if err != nil {
			t.Fatal(err)
		}
		if a.Reference == "" || a != b {
			t.Fatalf("receipts %+v and %+v: a retry must not deliver twice", a, b)
		}
	})

	t.Run("a cancelled delivery is retryable, never a success", func(t *testing.T) {
		c := newChannel(t)
		cctx, cancel := context.WithCancel(ctx)
		cancel()
		n := valid()
		n.ID = "0193a1b2-0000-7000-8000-0000000000a2"
		if _, err := c.Deliver(cctx, n); err == nil || !notify.IsRetryable(err) {
			t.Fatalf("Deliver = %v, want a retryable error", err)
		}
	})
}
