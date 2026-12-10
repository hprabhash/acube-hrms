// Package emailfake is an in-memory email.Sender for tests. It records messages,
// deduplicates by idempotency key, models suppression, and can fail on demand.
package emailfake

import (
	"context"
	"fmt"
	"strings"
	"sync"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
)

// Sender is the fake.
type Sender struct {
	mu         sync.Mutex
	sent       []email.Message
	byKey      map[string]email.Result
	suppressed map[string]bool
	failNext   error
	seq        int
}

// New returns an empty fake.
func New() *Sender {
	return &Sender{byKey: map[string]email.Result{}, suppressed: map[string]bool{}}
}

// Send implements email.Sender.
func (s *Sender) Send(ctx context.Context, m email.Message) (email.Result, error) {
	if err := m.Validate(); err != nil {
		return email.Result{}, err
	}
	if err := ctx.Err(); err != nil {
		return email.Result{}, fmt.Errorf("%w: %v", email.ErrTransient, err)
	}
	s.mu.Lock()
	defer s.mu.Unlock()
	if r, ok := s.byKey[m.IdempotencyKey]; ok {
		return r, nil
	}
	if s.failNext != nil {
		err := s.failNext
		s.failNext = nil
		return email.Result{}, err
	}
	if s.suppressed[strings.ToLower(m.To.Email)] {
		return email.Result{}, email.ErrSuppressed
	}
	s.seq++
	r := email.Result{ProviderMessageID: fmt.Sprintf("fake-%06d", s.seq), Status: email.StatusAccepted}
	s.byKey[m.IdempotencyKey] = r
	s.sent = append(s.sent, m)
	return r, nil
}

// Sent returns a copy of the accepted messages.
func (s *Sender) Sent() []email.Message {
	s.mu.Lock()
	defer s.mu.Unlock()
	return append([]email.Message(nil), s.sent...)
}

// Suppress adds an address to the suppression list.
func (s *Sender) Suppress(address string) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.suppressed[strings.ToLower(address)] = true
}

// FailNext makes the next new send fail with err.
func (s *Sender) FailNext(err error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	s.failNext = err
}
