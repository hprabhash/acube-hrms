package email

import (
	"errors"
	"fmt"
)

// DeliveryState is an outbox row's delivery state. API acceptance is never
// delivery: Delivered and Bounced are set only from a provider event whose
// signature was verified (docs/architecture/EMAIL_PROVIDERS.md).
type DeliveryState string

const (
	Queued     DeliveryState = "queued"     // in the outbox, not yet accepted
	Accepted   DeliveryState = "accepted"   // the provider took it (send call)
	Delivered  DeliveryState = "delivered"  // the provider confirmed delivery (event)
	Bounced    DeliveryState = "bounced"    // the provider reported a bounce (event)
	Failed     DeliveryState = "failed"     // a permanent error, or retries exhausted
	Suppressed DeliveryState = "suppressed" // the recipient is on the suppression list
)

// Source says what may set a state.
type Source int

const (
	Internal Source = iota
	SendCall
	ProviderEvent
)

// ConfirmedBy returns what may set the state.
func (s DeliveryState) ConfirmedBy() Source {
	switch s {
	case Accepted:
		return SendCall
	case Delivered, Bounced:
		return ProviderEvent
	}
	return Internal
}

// ErrIllegalTransition is returned for a transition the model does not allow,
// such as a late event for a message already in a final state.
var ErrIllegalTransition = errors.New("email: illegal delivery state transition")

type edge struct{ from, to DeliveryState }

// transitions lists each allowed transition and the source that may make it.
// Delivered and Bounced are allowed from Queued because a provider event can
// arrive before the send call records acceptance. After acceptance, only a
// provider event can end the message: the worker no longer decides (CX-P17-M6).
var transitions = map[edge]Source{
	{Queued, Accepted}:    SendCall,
	{Queued, Failed}:      Internal,
	{Queued, Suppressed}:  Internal,
	{Queued, Delivered}:   ProviderEvent,
	{Queued, Bounced}:     ProviderEvent,
	{Accepted, Delivered}: ProviderEvent,
	{Accepted, Bounced}:   ProviderEvent,
	{Accepted, Failed}:    ProviderEvent,
}

var known = map[DeliveryState]bool{Queued: true, Accepted: true, Delivered: true, Bounced: true, Failed: true, Suppressed: true}

// AdvanceFrom returns the new state when src may make the transition, or the
// old state and ErrIllegalTransition. A repeated state (to == from) is a no-op.
// The mailer records every state change through AdvanceFrom.
func AdvanceFrom(from, to DeliveryState, src Source) (DeliveryState, error) {
	if !known[from] {
		return from, fmt.Errorf("%w: unknown state %q", ErrIllegalTransition, from)
	}
	if from == to {
		return from, nil
	}
	if want, ok := transitions[edge{from, to}]; ok && want == src {
		return to, nil
	}
	return from, fmt.Errorf("%w: %s to %s", ErrIllegalTransition, from, to)
}

// Advance checks only the shape of a transition, whatever its source. It is for
// reading history; record changes with AdvanceFrom.
func Advance(from, to DeliveryState) (DeliveryState, error) {
	if known[from] && from != to {
		if src, ok := transitions[edge{from, to}]; ok {
			return AdvanceFrom(from, to, src)
		}
	}
	return AdvanceFrom(from, to, -1)
}
