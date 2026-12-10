// Package inapp is the in-app channel. In production the stored notification row
// is the delivery (Prompt 09 adds the PostgreSQL-backed store); Memory is the
// test double, which records what was delivered.
package inapp

import (
	"context"
	"fmt"
	"sync"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/notify"
)

// Memory is an in-memory in-app channel for tests.
type Memory struct {
	mu        sync.Mutex
	delivered map[string]notify.Receipt
}

// NewMemory returns an empty channel.
func NewMemory() *Memory { return &Memory{delivered: map[string]notify.Receipt{}} }

// Name implements notify.Channel.
func (*Memory) Name() string { return "in_app" }

// Deliver implements notify.Channel.
func (m *Memory) Deliver(ctx context.Context, n notify.Notification) (notify.Receipt, error) {
	if err := n.Validate(); err != nil {
		return notify.Receipt{}, err
	}
	if err := ctx.Err(); err != nil {
		return notify.Receipt{}, fmt.Errorf("%w: %v", notify.ErrTransient, err)
	}
	m.mu.Lock()
	defer m.mu.Unlock()
	if r, ok := m.delivered[n.ID]; ok {
		return r, nil
	}
	r := notify.Receipt{Channel: "in_app", Reference: n.ID}
	m.delivered[n.ID] = r
	return r, nil
}

// Delivered reports how many distinct notifications were delivered.
func (m *Memory) Delivered() int {
	m.mu.Lock()
	defer m.mu.Unlock()
	return len(m.delivered)
}
