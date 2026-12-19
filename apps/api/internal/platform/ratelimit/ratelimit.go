// Package ratelimit is the D7 rate-limit mechanism (SECURITY_CONTROLS §8).
//
// Approved rules only: counters are shared by every API server (A4), through
// the Counter interface backed by PostgreSQL (app.rate_limit_hit). There is no
// in-process counter. Client addresses come from forwarding headers only when
// the peer is a configured trusted proxy (A5). The sign-in, two-step and
// credential-recovery limits (D7 P3; IMP-041), the four ordinary policies (D7
// P4) and the password-change rule (IMP-045) were approved by the owner on
// 2026-12-10. A Policy with Limit 0 is never enforced.
package ratelimit

import (
	"context"
	"crypto/hmac"
	"crypto/sha256"
	"errors"
	"fmt"
	"math"
	"net"
	"net/http"
	"net/netip"
	"reflect"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// ClientAddr returns the client's address. Forwarding headers are read only
// when the peer is a trusted proxy; the X-Forwarded-For chain is walked from the
// right, skipping trusted hops, and the first untrusted address is the client.
// An unparsable entry stops the walk at the last trusted hop, so a client can
// never choose its own address. Forwarded and X-Real-IP are never read.
func ClientAddr(remoteAddr string, xff []string, trusted []netip.Prefix) netip.Addr {
	peer, ok := parseAddr(remoteAddr)
	if !ok {
		return netip.Addr{}
	}
	if !isTrusted(peer, trusted) {
		return peer
	}
	var hops []string
	for _, line := range xff {
		hops = append(hops, strings.Split(line, ",")...)
	}
	client := peer
	for i := len(hops) - 1; i >= 0; i-- {
		a, ok := parseAddr(strings.TrimSpace(hops[i]))
		if !ok {
			return client
		}
		client = a
		if !isTrusted(a, trusted) {
			return a
		}
	}
	return client
}

func parseAddr(s string) (netip.Addr, bool) {
	if s == "" {
		return netip.Addr{}, false
	}
	if host, _, err := net.SplitHostPort(s); err == nil {
		s = host
	}
	a, err := netip.ParseAddr(s)
	if err != nil || a.Zone() != "" {
		return netip.Addr{}, false
	}
	return a.Unmap(), true
}

func isTrusted(a netip.Addr, trusted []netip.Prefix) bool {
	for _, p := range trusted {
		if p.Contains(a) {
			return true
		}
	}
	return false
}

// Counting says which requests a rule counts.
type Counting int

const (
	// EveryRequest rules count each request (Limiter.Check).
	EveryRequest Counting = iota
	// FailuresOnly rules reserve the attempt atomically before the work
	// (Limiter.Blocked), so parallel attempts never pass the limit; a failure keeps
	// it (Limiter.Fail) and anything else is refunded when the request ends (the
	// ledger, WithLedger). A refused request does no work (KL-35, KL-50, KL-54).
	FailuresOnly
)

// Policy is one limit rule of a contract policy (x-acube-rate-limit). Limit 0
// means no approved value: never enforced.
type Policy struct {
	Name     string // the contract policy
	Rule     string // the rule within it; part of the counter key
	Limit    int
	Window   time.Duration
	Counting Counting
}

// The approved D7 P3 rules (owner, 2026-12-10). Each counter key is the rule
// plus its scope: the client address, the identifier or the session.
var (
	SignInFailedPerAddress     = Policy{Name: "sign-in", Rule: "failed-per-address", Limit: 30, Window: 15 * time.Minute, Counting: FailuresOnly}
	SignInPerIdentifier        = Policy{Name: "sign-in", Rule: "per-identifier", Limit: 10, Window: 15 * time.Minute}
	GoogleSignInPerAddress     = Policy{Name: "sign-in", Rule: "google-per-address", Limit: 30, Window: 15 * time.Minute}
	TwoStepFailedPerAddress    = Policy{Name: "two-step", Rule: "failed-per-address", Limit: 30, Window: 15 * time.Minute, Counting: FailuresOnly}
	TwoStepEnrolmentPerSession = Policy{Name: "two-step", Rule: "enrolment-per-session", Limit: 10, Window: time.Hour}
	// D-39 (owner, 2026-12-20; KL-55) replaces the 3-per-identifier rule: 3 an hour per identifier
	// from one address, and a cap of 10 an hour per identifier from all addresses together, so a
	// stranger cannot use up the account owner's allowance.
	ResetRequestPerIdentifierAddress = Policy{Name: "credential-recovery", Rule: "reset-request-per-identifier-address", Limit: 3, Window: time.Hour}
	ResetRequestPerIdentifier        = Policy{Name: "credential-recovery", Rule: "reset-request-per-identifier-cap", Limit: 10, Window: time.Hour}
	ResetRequestPerAddress           = Policy{Name: "credential-recovery", Rule: "reset-request-per-address", Limit: 10, Window: time.Hour}
	RecoveryFailedPerAddress         = Policy{Name: "credential-recovery", Rule: "failed-per-address", Limit: 10, Window: 15 * time.Minute, Counting: FailuresOnly}
)

// The D7 P4 policies and the password-change rule, approved by the owner on
// 2026-12-10 (IMP-045). Each counts per session.
var (
	StandardRead                   = Policy{Name: "standard-read", Rule: "per-session", Limit: 300, Window: time.Minute}
	StandardWrite                  = Policy{Name: "standard-write", Rule: "per-session", Limit: 60, Window: time.Minute}
	Upload                         = Policy{Name: "upload", Rule: "per-session", Limit: 30, Window: time.Hour}
	Export                         = Policy{Name: "export", Rule: "per-session", Limit: 10, Window: time.Hour}
	PasswordChangeFailedPerSession = Policy{Name: "credential-recovery", Rule: "password-change-failed-per-session", Limit: 5, Window: 15 * time.Minute, Counting: FailuresOnly}
)

// TemplateTestPerUser is IMP-150's limit on test emails of a notification template: 5 an hour per
// user (spec default, recorded under IMP-150), on top of the standard-write limit.
var TemplateTestPerUser = Policy{Name: "standard-write", Rule: "template-test-per-user", Limit: 5, Window: time.Hour}

// EmailTestPerUser is IMP-172's limit on SMTP test emails: 5 an hour per user (as the template
// test, recorded under IMP-172), on top of the standard-write limit.
var EmailTestPerUser = Policy{Name: "standard-write", Rule: "email-test-per-user", Limit: 5, Window: time.Hour}

// Counter counts hits on a key in a fixed window shared by every server.
type Counter interface {
	Hit(ctx context.Context, key [32]byte, window time.Duration) (count int, resetAt time.Time, err error)
	// Refund takes back one hit, only in the window that ends at resetAt (the hit's
	// own window); in a later window it does nothing.
	Refund(ctx context.Context, key [32]byte, resetAt time.Time) error
}

// reservation is one attempt counted ahead by Blocked.
type reservation struct {
	l       *Limiter
	key     [32]byte
	resetAt time.Time
	kept    bool
}

// ledger holds a request's reservations until the request ends.
type ledger struct {
	mu   sync.Mutex
	held []*reservation
}

type ledgerKey struct{}

// WithLedger starts a request's reservations. The returned settle refunds every
// reservation the request did not keep as a failure; call it once, when the request
// has ended, with a context that is not cancelled. Its error is for the log only: an
// attempt that could not be refunded stays counted, which fails safe.
func WithLedger(ctx context.Context) (context.Context, func(context.Context) error) {
	lg := &ledger{}
	return context.WithValue(ctx, ledgerKey{}, lg), func(ctx context.Context) error {
		lg.mu.Lock()
		held := lg.held
		lg.held = nil
		lg.mu.Unlock()
		var errs []error
		for _, r := range held {
			if !r.kept {
				if err := r.l.counter.Refund(ctx, r.key, r.resetAt); err != nil {
					errs = append(errs, err)
				}
			}
		}
		return errors.Join(errs...)
	}
}

func ledgerFrom(ctx context.Context) *ledger {
	lg, _ := ctx.Value(ledgerKey{}).(*ledger)
	return lg
}

// Decision is the outcome of one check.
type Decision struct {
	Policy     Policy
	Enforced   bool
	Allowed    bool
	Remaining  int
	RetryAfter int // seconds, rounded up
}

// Limiter checks policies against the shared counters.
type Limiter struct {
	hkey    []byte
	counter Counter
	now     func() time.Time
}

// New returns a limiter. The key (at least 32 bytes) makes counter keys keyed
// hashes, so the database never holds an identifier or an address.
func New(key []byte, c Counter) *Limiter {
	if len(key) < 32 {
		panic("ratelimit: key shorter than 32 bytes")
	}
	if c == nil || reflect.ValueOf(c).Kind() == reflect.Pointer && reflect.ValueOf(c).IsNil() {
		panic("ratelimit: nil counter") // a start-up error; never a request-time panic
	}
	return &Limiter{hkey: append([]byte(nil), key...), counter: c, now: time.Now}
}

func (l *Limiter) key(p Policy, scope []string) [32]byte {
	m := hmac.New(sha256.New, l.hkey)
	m.Write([]byte("acube-ratelimit-v1\x00"))
	for _, part := range append([]string{p.Name, p.Rule}, scope...) {
		fmt.Fprintf(m, "%d:%s", len(part), part) // length-prefixed: unambiguous
	}
	var k [32]byte
	copy(k[:], m.Sum(nil))
	return k
}

func approved(p Policy) bool { return p.Limit > 0 && p.Window > 0 }

func misuse(p Policy, want string) error {
	return fmt.Errorf("ratelimit: %s/%s is not an %s rule", p.Name, p.Rule, want)
}

// Check counts one hit for an every-request rule and scope. A counter failure
// refuses the request (fails closed) and returns the error for the caller to log.
func (l *Limiter) Check(ctx context.Context, p Policy, scope ...string) (Decision, error) {
	d := Decision{Policy: p, Allowed: true}
	if p.Counting != EveryRequest {
		d.Allowed = false
		return d, misuse(p, "every-request")
	}
	if !approved(p) {
		return d, nil
	}
	d.Enforced = true
	n, reset, err := l.counter.Hit(ctx, l.key(p, scope), p.Window)
	if err != nil {
		d.Allowed = false
		return d, fmt.Errorf("ratelimit: %s/%s: %w", p.Name, p.Rule, err)
	}
	d.Allowed = n <= p.Limit
	d.Remaining = max(0, p.Limit-n)
	d.RetryAfter = l.retryAfter(reset)
	return d, nil
}

// Blocked reserves one attempt under a failure-only rule before the work, in one
// atomic count: parallel attempts never pass the limit. Over the limit the attempt
// is refunded at once and refused. An allowed attempt stays reserved until the
// request ends: Fail keeps it, and the ledger refunds it otherwise. It needs the
// request's ledger (WithLedger); without one, or on a counter failure, it refuses
// (fails closed).
func (l *Limiter) Blocked(ctx context.Context, p Policy, scope ...string) (Decision, error) {
	d := Decision{Policy: p, Allowed: true}
	if p.Counting != FailuresOnly {
		d.Allowed = false
		return d, misuse(p, "failure-only")
	}
	if !approved(p) {
		return d, nil
	}
	d.Enforced = true
	lg := ledgerFrom(ctx)
	if lg == nil {
		d.Allowed = false
		return d, fmt.Errorf("ratelimit: %s/%s: no request ledger", p.Name, p.Rule)
	}
	key := l.key(p, scope)
	n, reset, err := l.counter.Hit(ctx, key, p.Window)
	if err != nil {
		d.Allowed = false
		return d, fmt.Errorf("ratelimit: %s/%s: %w", p.Name, p.Rule, err)
	}
	d.Remaining = max(0, p.Limit-n)
	if n > p.Limit {
		d.Allowed = false
		d.RetryAfter = l.retryAfter(reset)
		if err := l.counter.Refund(ctx, key, reset); err != nil {
			return d, fmt.Errorf("ratelimit: %s/%s: %w", p.Name, p.Rule, err)
		}
		return d, nil
	}
	lg.mu.Lock()
	lg.held = append(lg.held, &reservation{l: l, key: key, resetAt: reset})
	lg.mu.Unlock()
	return d, nil
}

// Fail counts one failed attempt for a failure-only rule: it keeps the request's
// reservation for the same rule and scope, or counts one hit when there is none.
func (l *Limiter) Fail(ctx context.Context, p Policy, scope ...string) error {
	if p.Counting != FailuresOnly {
		return misuse(p, "failure-only")
	}
	if !approved(p) {
		return nil
	}
	key := l.key(p, scope)
	if lg := ledgerFrom(ctx); lg != nil {
		lg.mu.Lock()
		for _, r := range lg.held {
			if r.key == key && !r.kept {
				r.kept = true
				lg.mu.Unlock()
				return nil
			}
		}
		lg.mu.Unlock()
	}
	if _, _, err := l.counter.Hit(ctx, key, p.Window); err != nil {
		return fmt.Errorf("ratelimit: %s/%s: %w", p.Name, p.Rule, err)
	}
	return nil
}

func (l *Limiter) retryAfter(reset time.Time) int {
	return max(1, int(math.Ceil(reset.Sub(l.now()).Seconds())))
}

// SetHeaders adds the IETF RateLimit headers for an enforced policy.
func SetHeaders(w http.ResponseWriter, d Decision) {
	if !d.Enforced {
		return
	}
	name := strconv.Quote(d.Policy.Name)
	w.Header().Set("RateLimit-Policy", name+";q="+strconv.Itoa(d.Policy.Limit)+";w="+strconv.Itoa(int(d.Policy.Window/time.Second)))
	w.Header().Set("RateLimit", name+";r="+strconv.Itoa(d.Remaining)+";t="+strconv.Itoa(d.RetryAfter))
}

// WriteRefusal writes the contract's 429 response.
func WriteRefusal(w http.ResponseWriter, r *http.Request, d Decision) {
	SetHeaders(w, d)
	w.Header().Set("Retry-After", strconv.Itoa(max(1, d.RetryAfter)))
	httpx.WriteProblem(w, r, httpx.RateLimited())
}
