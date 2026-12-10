package email_test

import (
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

func TestDeliveryStateTransitions(t *testing.T) {
	ok := []struct{ from, to email.DeliveryState }{
		{email.Queued, email.Accepted},
		{email.Queued, email.Failed},
		{email.Queued, email.Suppressed},
		{email.Accepted, email.Delivered},
		{email.Accepted, email.Bounced},
		{email.Accepted, email.Failed},
		// A provider event can arrive before the send call records acceptance.
		{email.Queued, email.Delivered},
		{email.Queued, email.Bounced},
	}
	for _, c := range ok {
		if got, err := email.Advance(c.from, c.to); err != nil || got != c.to {
			t.Errorf("Advance(%s, %s) = %s, %v", c.from, c.to, got, err)
		}
	}
	// A repeated event is a no-op, not an error.
	for _, s := range []email.DeliveryState{email.Queued, email.Accepted, email.Delivered, email.Bounced, email.Failed, email.Suppressed} {
		if got, err := email.Advance(s, s); err != nil || got != s {
			t.Errorf("Advance(%s, %s) = %s, %v", s, s, got, err)
		}
	}
	bad := []struct{ from, to email.DeliveryState }{
		{email.Accepted, email.Queued},
		{email.Delivered, email.Accepted},
		{email.Delivered, email.Bounced},
		{email.Bounced, email.Delivered},
		{email.Failed, email.Accepted},
		{email.Suppressed, email.Accepted},
		{email.Accepted, email.Suppressed},
		{email.Queued, "sent"},
		{"", email.Accepted},
	}
	for _, c := range bad {
		if got, err := email.Advance(c.from, c.to); !errors.Is(err, email.ErrIllegalTransition) || got != c.from {
			t.Errorf("Advance(%s, %s) = %s, %v; want the old state and ErrIllegalTransition", c.from, c.to, got, err)
		}
	}
}

func TestFailedAfterAcceptanceNeedsAProviderEvent(t *testing.T) {
	if got, err := email.AdvanceFrom(email.Accepted, email.Failed, email.Internal); !errors.Is(err, email.ErrIllegalTransition) || got != email.Accepted {
		t.Fatalf("worker sets failed after acceptance: %s, %v", got, err)
	}
	if got, err := email.AdvanceFrom(email.Accepted, email.Failed, email.ProviderEvent); err != nil || got != email.Failed {
		t.Fatalf("provider failure event after acceptance: %s, %v", got, err)
	}
	if got, err := email.AdvanceFrom(email.Queued, email.Delivered, email.SendCall); !errors.Is(err, email.ErrIllegalTransition) || got != email.Queued {
		t.Fatalf("the send call claimed delivery: %s, %v", got, err)
	}
	if got, err := email.AdvanceFrom(email.Queued, email.Accepted, email.ProviderEvent); !errors.Is(err, email.ErrIllegalTransition) || got != email.Queued {
		t.Fatalf("a provider event set accepted: %s, %v", got, err)
	}
	if got, err := email.AdvanceFrom(email.Queued, email.Failed, email.Internal); err != nil || got != email.Failed {
		t.Fatalf("worker fails a queued message: %s, %v", got, err)
	}
}

func TestOnlyProviderEventsConfirmDelivery(t *testing.T) {
	if email.Delivered.ConfirmedBy() != email.ProviderEvent || email.Bounced.ConfirmedBy() != email.ProviderEvent {
		t.Fatal("delivered and bounced must be set only from a verified provider event")
	}
	if email.Accepted.ConfirmedBy() != email.SendCall {
		t.Fatal("accepted comes from the send call")
	}
}
