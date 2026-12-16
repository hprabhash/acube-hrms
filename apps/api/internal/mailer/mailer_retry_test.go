package mailer

import (
	"context"
	"errors"
	"fmt"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailfake"
)

// failingStore records failures under the lease, as app.mailer_mark_failed does (IMP-173).
type failingStore struct {
	fakeStore
	failed []string
}

func (s *failingStore) MarkFailed(_ context.Context, id, lease, reason string, permanent bool) (bool, error) {
	s.failed = append(s.failed, fmt.Sprintf("%s/%s %s %t", id, lease, reason, permanent))
	return true, nil
}

const row = "0193a1b2-0000-7000-8000-00000000d001/0193a1b2-0000-7000-8000-00000000e001"

type reasoned struct{ kind error }

func (r reasoned) Error() string  { return "smtp: rcpt refused (550)" }
func (r reasoned) Unwrap() error  { return r.kind }
func (r reasoned) Reason() string { return "rcpt_550" }

// IMP-173: a retryable failure waits with backoff, a permanent one is dead-lettered, each with its
// reason code and under the lease; the log has the code, never the token or the address.
func TestFailuresAreRecordedWithTheirReason(t *testing.T) {
	for _, c := range []struct {
		name string
		err  error
		want string
	}{
		{"transient", email.ErrTransient, row + " transient false"},
		{"permanent", email.ErrPermanent, row + " permanent true"},
		{"suppressed", email.ErrSuppressed, row + " suppressed true"},
		{"recipient refused", reasoned{email.ErrPermanent}, row + " rcpt_550 true"},
	} {
		st := &failingStore{fakeStore: fakeStore{queue: []Claim{claim("password_reset", secretToken)}}}
		s := emailfake.New()
		s.FailNext(c.err)
		m, logs := newMailer(st, plain{}, s)
		if worked, err := m.RunOnce(context.Background()); !worked || err != nil {
			t.Fatalf("%s: %v %v", c.name, worked, err)
		}
		if len(st.failed) != 1 || st.failed[0] != c.want || len(st.marked) != 0 {
			t.Fatalf("%s: failed %v, marked %v", c.name, st.failed, st.marked)
		}
		if out := logs.String(); strings.Contains(out, secretToken) || strings.Contains(out, "asha@") || !strings.Contains(out, `"reason"`) {
			t.Fatalf("%s: log %s", c.name, out)
		}
	}
}

func TestAnUndecryptablePayloadIsDeadLettered(t *testing.T) {
	st := &failingStore{fakeStore: fakeStore{queue: []Claim{claim("password_reset", secretToken)}}}
	m, _ := newMailer(st, plain{err: errors.New("bad key")}, emailfake.New())
	if _, err := m.RunOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(st.failed) != 1 || st.failed[0] != row+" undecryptable true" {
		t.Fatalf("failed %v", st.failed)
	}
}

// IMP-172: a company's sending switch stops its notification emails, even one queued before it was
// turned off; account emails still go. The company's sender name, address and reply-to are used.
func TestTheCompanySenderSettings(t *testing.T) {
	off := &Sender{SendingEnabled: false, FromName: "Tenant A Pvt Ltd"}
	note := claim("notification", `{"subject":"S","intro":"Hi.","title":"T","link":"/leave"}`)
	note.Sender = off
	reset := claim("password_reset", secretToken)
	reset.ID = "0193a1b2-0000-7000-8000-00000000d002"
	reset.Sender = off
	st := &failingStore{fakeStore: fakeStore{queue: []Claim{note, reset}}}
	s := emailfake.New()
	m, _ := newMailer(st, plain{}, s)
	for range 2 {
		if _, err := m.RunOnce(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if len(st.failed) != 1 || st.failed[0] != row+" sending_off true" {
		t.Fatalf("failed %v", st.failed)
	}
	if sent := s.Sent(); len(sent) != 1 || sent[0].Template != "password_reset" {
		t.Fatalf("sent %+v", sent)
	}

	on := claim("notification", `{"subject":"S","intro":"Hi.","title":"T","link":"/leave"}`)
	on.ID = "0193a1b2-0000-7000-8000-00000000d003"
	on.Sender = &Sender{SendingEnabled: true, FromName: "Tenant A HR", FromAddress: "hr@mail.acube.example", ReplyTo: "people@tenant-a.example"}
	st2 := &failingStore{fakeStore: fakeStore{queue: []Claim{on}}}
	s2 := emailfake.New()
	m2, _ := newMailer(st2, plain{}, s2)
	if _, err := m2.RunOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if sent := s2.Sent(); len(sent) != 1 || sent[0].From.Name != "Tenant A HR" || sent[0].From.Email != "hr@mail.acube.example" ||
		sent[0].ReplyTo != "people@tenant-a.example" || sent[0].Data["link"] != "/leave" {
		t.Fatalf("sent %+v", sent)
	}
}

// The deployment's rate limit: sends are spaced by MinInterval.
func TestSendsAreSpaced(t *testing.T) {
	var q []Claim
	for i := range 3 {
		c := claim("password_reset", secretToken)
		c.ID = fmt.Sprintf("0193a1b2-0000-7000-8000-00000000d10%d", i)
		q = append(q, c)
	}
	st := &failingStore{fakeStore: fakeStore{queue: q}}
	s := emailfake.New()
	m, _ := newMailer(st, plain{}, s)
	m.MinInterval = 150 * time.Millisecond
	start := time.Now()
	for range 3 {
		if _, err := m.RunOnce(context.Background()); err != nil {
			t.Fatal(err)
		}
	}
	if d := time.Since(start); d < 300*time.Millisecond || len(s.Sent()) != 3 {
		t.Fatalf("3 sends in %v (%d sent)", d, len(s.Sent()))
	}
	// A stop while waiting sends nothing more.
	c := claim("password_reset", secretToken)
	c.ID = "0193a1b2-0000-7000-8000-00000000d199"
	st.queue = []Claim{c}
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	if _, err := m.RunOnce(ctx); err != nil {
		t.Fatal(err)
	}
	if len(s.Sent()) != 3 {
		t.Fatalf("sent while stopping: %d", len(s.Sent()))
	}
}
