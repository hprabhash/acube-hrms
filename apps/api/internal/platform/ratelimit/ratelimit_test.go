package ratelimit

import (
	"bytes"
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"net/netip"
	"strings"
	"sync"
	"testing"
	"time"
)

func prefixes(s ...string) []netip.Prefix {
	var out []netip.Prefix
	for _, p := range s {
		out = append(out, netip.MustParsePrefix(p))
	}
	return out
}

func TestClientAddressTrustsOnlyConfiguredProxies(t *testing.T) {
	proxies := prefixes("10.0.0.0/8", "fd00::/8")
	for _, c := range []struct {
		name, remote string
		xff          []string
		trusted      []netip.Prefix
		want         string
	}{
		{"no proxies configured: headers ignored", "203.0.113.9:4000", []string{"198.51.100.1"}, nil, "203.0.113.9"},
		{"untrusted peer: headers ignored", "203.0.113.9:4000", []string{"198.51.100.1"}, proxies, "203.0.113.9"},
		{"trusted proxy: the client it saw", "10.1.1.1:4000", []string{"198.51.100.7"}, proxies, "198.51.100.7"},
		{"spoofed left entries are skipped", "10.1.1.1:4000", []string{"1.2.3.4, 198.51.100.7"}, proxies, "198.51.100.7"},
		{"a chain of trusted proxies", "10.1.1.1:4000", []string{"198.51.100.7, 10.2.2.2"}, proxies, "198.51.100.7"},
		{"several header lines in order", "10.1.1.1:4000", []string{"1.2.3.4", "198.51.100.7, 10.2.2.2"}, proxies, "198.51.100.7"},
		{"all hops trusted: the leftmost", "10.1.1.1:4000", []string{"10.3.3.3, 10.2.2.2"}, proxies, "10.3.3.3"},
		{"trusted proxy without the header", "10.1.1.1:4000", nil, proxies, "10.1.1.1"},
		{"garbage stops the walk at the last trusted hop", "10.1.1.1:4000", []string{"198.51.100.7, not-an-ip"}, proxies, "10.1.1.1"},
		{"empty entry stops the walk", "10.1.1.1:4000", []string{"198.51.100.7, "}, proxies, "10.1.1.1"},
		{"IPv6 peer and client", "[fd00::1]:4000", []string{"2001:db8::5"}, proxies, "2001:db8::5"},
		{"IPv4-mapped peer is unmapped", "[::ffff:10.1.1.1]:4000", []string{"198.51.100.7"}, proxies, "198.51.100.7"},
		{"IPv4-mapped client is unmapped", "10.1.1.1:4000", []string{"::ffff:198.51.100.7"}, proxies, "198.51.100.7"},
		{"a port in the header is accepted", "10.1.1.1:4000", []string{"198.51.100.7:5555"}, proxies, "198.51.100.7"},
	} {
		got := ClientAddr(c.remote, c.xff, c.trusted)
		if got.String() != c.want {
			t.Errorf("%s: got %s, want %s", c.name, got, c.want)
		}
	}
	if got := ClientAddr("garbage", nil, proxies); got.IsValid() {
		t.Errorf("an unparsable peer gave %s", got)
	}
}

type fakeCounter struct {
	mu      sync.Mutex
	hits    map[[32]byte]int
	calls   int
	refunds int
	err     error
}

func (f *fakeCounter) Hit(_ context.Context, key [32]byte, window time.Duration) (int, time.Time, error) {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.calls++
	if f.err != nil {
		return 0, time.Time{}, f.err
	}
	if f.hits == nil {
		f.hits = map[[32]byte]int{}
	}
	f.hits[key]++
	return f.hits[key], time.Unix(1000, 0).Add(window), nil
}

func (f *fakeCounter) Refund(_ context.Context, key [32]byte, resetAt time.Time) error {
	f.mu.Lock()
	defer f.mu.Unlock()
	f.refunds++
	if f.err != nil {
		return f.err
	}
	if !resetAt.Equal(time.Unix(1000, 0).Add(15*time.Minute)) && !resetAt.Equal(time.Unix(1000, 0).Add(time.Minute)) {
		return errors.New("a refund must name the window of its hit")
	}
	if f.hits[key] > 0 {
		f.hits[key]--
	}
	return nil
}

func limiter(c Counter) *Limiter {
	l := New(bytes.Repeat([]byte{7}, 32), c)
	l.now = func() time.Time { return time.Unix(1000, 0).Add(200 * time.Millisecond) }
	return l
}

func TestAPolicyWithoutAnApprovedLimitIsNeverEnforced(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	d, err := l.Check(context.Background(), Policy{Name: "unapproved"}, "x")
	if err != nil || !d.Allowed || d.Enforced {
		t.Fatalf("%+v %v", d, err)
	}
	if c.calls != 0 {
		t.Fatal("an unenforced policy touched the shared counters")
	}
}

// D7 P4 and the password-change rule, approved by the owner on 2026-12-10 (IMP-045).
func TestTheApprovedOrdinaryLimitsAreExact(t *testing.T) {
	m, h := time.Minute, time.Hour
	for _, w := range []struct {
		p            Policy
		name, rule   string
		limit        int
		window       time.Duration
		failuresOnly bool
	}{
		{StandardRead, "standard-read", "per-session", 300, m, false},
		{StandardWrite, "standard-write", "per-session", 60, m, false},
		{Upload, "upload", "per-session", 30, h, false},
		{Export, "export", "per-session", 10, h, false},
		{PasswordChangeFailedPerSession, "credential-recovery", "password-change-failed-per-session", 5, 15 * m, true},
	} {
		p := w.p
		if p.Name != w.name || p.Rule != w.rule || p.Limit != w.limit || p.Window != w.window || (p.Counting == FailuresOnly) != w.failuresOnly {
			t.Errorf("%s/%s = %+v", w.name, w.rule, p)
		}
	}
}

func TestEnforcedPolicyCountsPerScope(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	p := Policy{Name: "sign-in", Limit: 2, Window: 60 * time.Second}
	for i, want := range []bool{true, true, false, false} {
		d, err := l.Check(context.Background(), p, "user@example.com", "198.51.100.7")
		if err != nil || d.Allowed != want || !d.Enforced {
			t.Fatalf("hit %d: %+v %v", i+1, d, err)
		}
		if i == 0 && d.Remaining != 1 || i >= 2 && d.Remaining != 0 {
			t.Fatalf("hit %d remaining %d", i+1, d.Remaining)
		}
		if d.RetryAfter != 60 { // 59.8 s left, rounded up
			t.Fatalf("hit %d retry after %d, want 60", i+1, d.RetryAfter)
		}
	}
	if d, _ := l.Check(context.Background(), p, "other@example.com", "198.51.100.7"); !d.Allowed {
		t.Fatal("scopes must not share a counter")
	}
	// Scope parts are length-prefixed: ("ab","c") and ("a","bc") are different keys.
	q := Policy{Name: "q", Limit: 1, Window: time.Minute}
	l.Check(context.Background(), q, "ab", "c")
	if d, _ := l.Check(context.Background(), q, "a", "bc"); !d.Allowed {
		t.Fatal("ambiguous key encoding")
	}
	// Policies never share counters.
	r := Policy{Name: "r", Limit: 1, Window: time.Minute}
	if d, _ := l.Check(context.Background(), r, "ab", "c"); !d.Allowed {
		t.Fatal("policies share a counter")
	}
}

func TestKeysRevealNoScopeValue(t *testing.T) {
	k := limiter(&fakeCounter{}).key(SignInPerIdentifier, []string{"user@example.com"})
	if bytes.Contains(k[:], []byte("user")) || k == limiterWithKey(8).key(SignInPerIdentifier, []string{"user@example.com"}) {
		t.Fatal("keys must be keyed hashes")
	}
}

func limiterWithKey(b byte) *Limiter { return New(bytes.Repeat([]byte{b}, 32), &fakeCounter{}) }

func TestCounterFailureFailsClosed(t *testing.T) {
	l := limiter(&fakeCounter{err: errors.New("db down")})
	d, err := l.Check(context.Background(), Policy{Name: "sign-in", Limit: 5, Window: time.Minute}, "x")
	if err == nil || d.Allowed {
		t.Fatalf("a counter failure must refuse: %+v %v", d, err)
	}
}

func TestRefusalUsesTheContractHeaders(t *testing.T) {
	d := Decision{Policy: Policy{Name: "sign-in", Limit: 5, Window: 900 * time.Second}, Enforced: true, Allowed: false, Remaining: 0, RetryAfter: 12}
	w := httptest.NewRecorder()
	WriteRefusal(w, httptest.NewRequest(http.MethodPost, "/api/v1/auth/sign-in", nil), d)
	if w.Code != 429 || !strings.Contains(w.Body.String(), `"code":"rate_limited"`) {
		t.Fatalf("%d %s", w.Code, w.Body)
	}
	for h, want := range map[string]string{
		"Retry-After":      "12",
		"RateLimit":        `"sign-in";r=0;t=12`,
		"RateLimit-Policy": `"sign-in";q=5;w=900`,
	} {
		if got := w.Header().Get(h); got != want {
			t.Errorf("%s = %q, want %q", h, got, want)
		}
	}
	w = httptest.NewRecorder()
	SetHeaders(w, Decision{Policy: Policy{Name: "sign-in"}, Enforced: false, Allowed: true})
	if w.Header().Get("RateLimit") != "" || w.Header().Get("RateLimit-Policy") != "" {
		t.Fatal("an unenforced policy must not advertise a limit")
	}
}

func TestNewRefusesAShortKey(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("New accepted a short key")
		}
	}()
	New(make([]byte, 16), &fakeCounter{})
}

// D7 P3, approved by the owner on 2026-12-10 (decisions package §3.3; IMP-041).
func TestTheApprovedIdentityLimitsAreExact(t *testing.T) {
	m, h := time.Minute, time.Hour
	want := []struct {
		p            Policy
		name, rule   string
		limit        int
		window       time.Duration
		failuresOnly bool
	}{
		{SignInFailedPerAddress, "sign-in", "failed-per-address", 30, 15 * m, true},
		{SignInPerIdentifier, "sign-in", "per-identifier", 10, 15 * m, false},
		{GoogleSignInPerAddress, "sign-in", "google-per-address", 30, 15 * m, false},
		{TwoStepFailedPerAddress, "two-step", "failed-per-address", 30, 15 * m, true},
		{TwoStepEnrolmentPerSession, "two-step", "enrolment-per-session", 10, h, false},
		{ResetRequestPerIdentifierAddress, "credential-recovery", "reset-request-per-identifier-address", 3, h, false},
		{ResetRequestPerIdentifier, "credential-recovery", "reset-request-per-identifier-cap", 10, h, false},
		{ResetRequestPerAddress, "credential-recovery", "reset-request-per-address", 10, h, false},
		{RecoveryFailedPerAddress, "credential-recovery", "failed-per-address", 10, 15 * m, true},
	}
	for _, w := range want {
		p := w.p
		if p.Name != w.name || p.Rule != w.rule || p.Limit != w.limit || p.Window != w.window || (p.Counting == FailuresOnly) != w.failuresOnly {
			t.Errorf("%s/%s = %+v", w.name, w.rule, p)
		}
	}
}

// KL-35, KL-50, KL-54 (Z-04): a failure-only rule reserves the attempt atomically before the work;
// a failure keeps it, and anything else is refunded when the request ends. A refused attempt is
// refunded at once, so the count stays at the limit.
func TestFailureOnlyRulesReserveAndRefund(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	p := Policy{Name: "sign-in", Rule: "failed-per-address", Limit: 2, Window: 15 * time.Minute, Counting: FailuresOnly}
	key := l.key(p, []string{"198.51.100.7"})
	for i := range 5 { // successes never count
		ctx, settle := WithLedger(context.Background())
		if d, err := l.Blocked(ctx, p, "198.51.100.7"); err != nil || !d.Allowed || !d.Enforced {
			t.Fatalf("check %d: %+v %v", i, d, err)
		}
		if c.hits[key] != 1 {
			t.Fatalf("the attempt is not reserved: %d", c.hits[key])
		}
		if err := settle(ctx); err != nil || c.hits[key] != 0 {
			t.Fatalf("a success is not refunded: %d %v", c.hits[key], err)
		}
	}
	for range 2 {
		ctx, settle := WithLedger(context.Background())
		l.Blocked(ctx, p, "198.51.100.7")
		if err := l.Fail(ctx, p, "198.51.100.7"); err != nil {
			t.Fatal(err)
		}
		if err := settle(ctx); err != nil {
			t.Fatal(err)
		}
	}
	if c.hits[key] != 2 {
		t.Fatalf("each failure counts once: %d", c.hits[key])
	}
	ctx, settle := WithLedger(context.Background())
	d, err := l.Blocked(ctx, p, "198.51.100.7")
	if err != nil || d.Allowed || d.Remaining != 0 || d.RetryAfter != 900 {
		t.Fatalf("at the limit: %+v %v", d, err)
	}
	if c.hits[key] != 2 {
		t.Fatalf("a refused attempt is refunded at once: %d", c.hits[key])
	}
	_ = settle(ctx)
	if c.hits[key] != 2 {
		t.Fatalf("a refused attempt is refunded only once: %d", c.hits[key])
	}
	ctx, _ = WithLedger(context.Background())
	if d, _ := l.Blocked(ctx, p, "198.51.100.8"); !d.Allowed {
		t.Fatal("addresses must not share a counter")
	}
	ctx, _ = WithLedger(context.Background())
	one, _ := l.Blocked(ctx, Policy{Name: "sign-in", Rule: "failed-per-address", Limit: 3, Window: 15 * time.Minute, Counting: FailuresOnly}, "198.51.100.7")
	if !one.Allowed || one.Remaining != 0 {
		t.Fatalf("the last place under the limit: %+v", one)
	}
}

// KL-50: parallel attempts for one key never pass the limit, however many are in flight.
func TestParallelAttemptsNeverPassAFailureOnlyLimit(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	p := Policy{Name: "two-step", Rule: "failed-per-address", Limit: 3, Window: 15 * time.Minute, Counting: FailuresOnly}
	var wg sync.WaitGroup
	var mu sync.Mutex
	allowed := 0
	for range 20 {
		wg.Add(1)
		go func() {
			defer wg.Done()
			ctx, _ := WithLedger(context.Background()) // in flight: not settled yet
			if d, err := l.Blocked(ctx, p, "198.51.100.9"); err == nil && d.Allowed {
				mu.Lock()
				allowed++
				mu.Unlock()
			}
		}()
	}
	wg.Wait()
	if allowed != 3 {
		t.Fatalf("%d attempts passed a limit of 3", allowed)
	}
}

// A failure with no reservation in the request (a rule checked elsewhere) still counts.
func TestAFailureWithoutAReservationCounts(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	p := Policy{Name: "credential-recovery", Rule: "f", Limit: 5, Window: 15 * time.Minute, Counting: FailuresOnly}
	ctx, settle := WithLedger(context.Background())
	if err := l.Fail(ctx, p, "s"); err != nil {
		t.Fatal(err)
	}
	_ = settle(ctx)
	if c.hits[l.key(p, []string{"s"})] != 1 {
		t.Fatal("not counted")
	}
}

// A check outside a request that can settle it is a programming error, and refuses.
func TestBlockedNeedsALedger(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	p := Policy{Name: "sign-in", Rule: "f", Limit: 5, Window: time.Minute, Counting: FailuresOnly}
	if d, err := l.Blocked(context.Background(), p, "x"); err == nil || d.Allowed || c.calls != 0 {
		t.Fatalf("%+v %v", d, err)
	}
}

func TestRulesOfOnePolicyNeverShareACounter(t *testing.T) {
	l := limiter(&fakeCounter{})
	a := Policy{Name: "sign-in", Rule: "per-identifier", Limit: 1, Window: time.Minute}
	b := Policy{Name: "sign-in", Rule: "google-per-address", Limit: 1, Window: time.Minute}
	l.Check(context.Background(), a, "x")
	if d, _ := l.Check(context.Background(), b, "x"); !d.Allowed {
		t.Fatal("rules share a counter")
	}
}

func TestEachRuleIsUsedOnlyInItsCountingMode(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	every := Policy{Name: "n", Rule: "r", Limit: 1, Window: time.Minute}
	failures := Policy{Name: "n", Rule: "f", Limit: 1, Window: time.Minute, Counting: FailuresOnly}
	if d, err := l.Check(context.Background(), failures, "x"); err == nil || d.Allowed {
		t.Fatalf("Check on a failure-only rule must refuse: %+v %v", d, err)
	}
	if d, err := l.Blocked(context.Background(), every, "x"); err == nil || d.Allowed {
		t.Fatalf("Blocked on an every-request rule must refuse: %+v %v", d, err)
	}
	if err := l.Fail(context.Background(), every, "x"); err == nil {
		t.Fatal("Fail on an every-request rule must refuse")
	}
	if c.calls != 0 {
		t.Fatal("misuse touched the counters")
	}
	// Unapproved policies stay unenforced in every mode.
	if d, err := l.Blocked(context.Background(), Policy{Name: "z", Counting: FailuresOnly}, "x"); err != nil || !d.Allowed || d.Enforced {
		t.Fatalf("%+v %v", d, err)
	}
	if err := l.Fail(context.Background(), Policy{Name: "z", Counting: FailuresOnly}, "x"); err != nil || c.calls != 0 {
		t.Fatal("an unapproved rule must not count")
	}
}

func TestReserveFailureFailsClosed(t *testing.T) {
	l := limiter(&fakeCounter{err: errors.New("db down")})
	p := Policy{Name: "sign-in", Rule: "f", Limit: 5, Window: time.Minute, Counting: FailuresOnly}
	ctx, settle := WithLedger(context.Background())
	if d, err := l.Blocked(ctx, p, "x"); err == nil || d.Allowed {
		t.Fatalf("a counter failure must refuse: %+v %v", d, err)
	}
	if err := l.Fail(ctx, p, "x"); err == nil {
		t.Fatal("a failed count must be reported")
	}
	if err := settle(ctx); err != nil {
		t.Fatalf("nothing reserved, nothing to refund: %v", err)
	}
}

// A refund that fails is reported for the log; the attempt then stays counted (fails safe).
func TestARefundFailureIsReported(t *testing.T) {
	c := &fakeCounter{}
	l := limiter(c)
	p := Policy{Name: "sign-in", Rule: "f", Limit: 5, Window: time.Minute, Counting: FailuresOnly}
	ctx, settle := WithLedger(context.Background())
	if d, err := l.Blocked(ctx, p, "x"); err != nil || !d.Allowed {
		t.Fatal(d, err)
	}
	c.err = errors.New("db down")
	if err := settle(ctx); err == nil {
		t.Fatal("a failed refund must be reported")
	}
}

func TestNewRefusesANilCounter(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("New must refuse a nil counter")
		}
	}()
	New(bytes.Repeat([]byte{7}, 32), nil)
}

// CX-IMP041-2: a nil pointer inside the Counter interface is refused too.
func TestNewRefusesATypedNilCounter(t *testing.T) {
	defer func() {
		if recover() == nil {
			t.Fatal("New must refuse a typed nil counter")
		}
	}()
	var c *fakeCounter
	New(bytes.Repeat([]byte{7}, 32), c)
}
