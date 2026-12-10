package emailfake_test

import (
	"context"
	"errors"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailfake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailtest"
)

func TestFakePassesTheContract(t *testing.T) {
	emailtest.Run(t, func(t *testing.T) email.Sender { return emailfake.New() })
}

func msg(key, to string) email.Message {
	return email.Message{IdempotencyKey: key, To: email.Address{Email: to}, Template: "invitation", Locale: "en"}
}

func TestFakeDeduplicatesByIdempotencyKey(t *testing.T) {
	f := emailfake.New()
	a, err := f.Send(context.Background(), msg("k1", "a@example.com"))
	if err != nil {
		t.Fatal(err)
	}
	b, err := f.Send(context.Background(), msg("k1", "a@example.com"))
	if err != nil {
		t.Fatal(err)
	}
	if a.ProviderMessageID != b.ProviderMessageID || len(f.Sent()) != 1 {
		t.Fatalf("a repeated key sent twice: %v %v, %d sent", a, b, len(f.Sent()))
	}
}

func TestFakeSuppressionAndFailures(t *testing.T) {
	f := emailfake.New()
	f.Suppress("blocked@example.com")
	if _, err := f.Send(context.Background(), msg("k2", "Blocked@Example.com")); !errors.Is(err, email.ErrSuppressed) {
		t.Fatalf("suppressed address: %v", err)
	}
	f.FailNext(email.ErrTransient)
	if _, err := f.Send(context.Background(), msg("k3", "a@example.com")); !email.IsRetryable(err) {
		t.Fatalf("FailNext(transient): %v", err)
	}
	if _, err := f.Send(context.Background(), msg("k3", "a@example.com")); err != nil {
		t.Fatalf("the retry after a transient failure: %v", err)
	}
	if len(f.Sent()) != 1 {
		t.Fatalf("%d sent, want 1", len(f.Sent()))
	}
}
