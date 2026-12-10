package mailer

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/emailfake"
)

type fakeStore struct {
	queue  []Claim
	marked []string
	lost   bool
}

func (s *fakeStore) Claim(context.Context) (*Claim, error) {
	if len(s.queue) == 0 {
		return nil, nil
	}
	c := s.queue[0]
	s.queue = s.queue[1:]
	return &c, nil
}

func (s *fakeStore) MarkSent(_ context.Context, id, lease string) (bool, error) {
	if s.lost {
		return false, nil
	}
	s.marked = append(s.marked, id+"/"+lease)
	return true, nil
}

type plain struct{ err error }

func (p plain) Decrypt(b []byte) ([]byte, error) { return b, p.err }

func newMailer(st Store, d Decrypter, s email.Sender) (*Mailer, *bytes.Buffer) {
	var buf bytes.Buffer
	return &Mailer{Store: st, Decrypter: d, Sender: s, Log: slog.New(slog.NewJSONHandler(&buf, nil))}, &buf
}

const secretToken = "5ec7e7a1c0ffee5ec7e7a1c0ffee5ec7e7a1c0ffee5ec7e7a1c0ffee5ec7e7a1"

func claim(kind string, payload string) Claim {
	return Claim{ID: "0193a1b2-0000-7000-8000-00000000d001", Lease: "0193a1b2-0000-7000-8000-00000000e001", Kind: kind,
		Recipient: "asha@tenant-a.example", Payload: []byte(payload), Attempt: 1}
}

// D-7 and U-1: a message accepted by the provider is marked sent under the claim's lease.
func TestAnAcceptedMessageIsMarkedSent(t *testing.T) {
	st := &fakeStore{queue: []Claim{claim("password_reset", secretToken)}}
	s := emailfake.New()
	m, logs := newMailer(st, plain{}, s)
	worked, err := m.RunOnce(context.Background())
	if err != nil || !worked {
		t.Fatalf("RunOnce = %v, %v", worked, err)
	}
	sent := s.Sent()
	if len(sent) != 1 || sent[0].To.Email != "asha@tenant-a.example" || sent[0].Template != "password_reset" ||
		sent[0].Data["token"] != secretToken || sent[0].IdempotencyKey != "outbox:0193a1b2-0000-7000-8000-00000000d001" {
		t.Fatalf("sent %+v", sent)
	}
	if len(st.marked) != 1 || st.marked[0] != "0193a1b2-0000-7000-8000-00000000d001/0193a1b2-0000-7000-8000-00000000e001" {
		t.Fatalf("marked %v", st.marked)
	}
	if out := logs.String(); strings.Contains(out, secretToken) || strings.Contains(out, "asha@") {
		t.Fatalf("the log holds the token or the address: %s", out)
	}
}

// An email change confirmation goes to the new address carried in the payload.
func TestAnEmailChangeGoesToTheNewAddress(t *testing.T) {
	st := &fakeStore{queue: []Claim{claim("email_change_confirmation", `{"token":"`+secretToken+`","email":"new@tenant-a.example"}`)}}
	s := emailfake.New()
	m, _ := newMailer(st, plain{}, s)
	if _, err := m.RunOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if sent := s.Sent(); len(sent) != 1 || sent[0].To.Email != "new@tenant-a.example" || sent[0].Data["token"] != secretToken || sent[0].Data["email"] != "" {
		t.Fatalf("sent %+v", sent)
	}
}

// Nothing is marked unless the provider accepted it: a failed send keeps the row for a
// later attempt (the lease expires; after 5 attempts the database marks it failed).
func TestAFailedSendIsNotMarked(t *testing.T) {
	for name, fail := range map[string]error{"transient": email.ErrTransient, "permanent": email.ErrPermanent} {
		st := &fakeStore{queue: []Claim{claim("password_reset", secretToken)}}
		s := emailfake.New()
		s.FailNext(fail)
		m, logs := newMailer(st, plain{}, s)
		worked, err := m.RunOnce(context.Background())
		if err != nil || !worked || len(st.marked) != 0 {
			t.Fatalf("%s: worked %v, err %v, marked %v", name, worked, err, st.marked)
		}
		if !strings.Contains(logs.String(), "send failed") {
			t.Fatalf("%s: no log line: %s", name, logs.String())
		}
	}
}

func TestAPayloadThatCannotBeDecryptedIsNotSent(t *testing.T) {
	st := &fakeStore{queue: []Claim{claim("password_reset", secretToken)}}
	s := emailfake.New()
	m, logs := newMailer(st, plain{err: errors.New("bad key " + secretToken)}, s)
	if _, err := m.RunOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(s.Sent()) != 0 || len(st.marked) != 0 || strings.Contains(logs.String(), secretToken) {
		t.Fatalf("sent %d, marked %v, log %s", len(s.Sent()), st.marked, logs.String())
	}
}

// A lost lease (the row was reclaimed meanwhile) is reported, never silently ignored.
func TestALostLeaseIsReported(t *testing.T) {
	st := &fakeStore{queue: []Claim{claim("password_reset", secretToken)}, lost: true}
	m, logs := newMailer(st, plain{}, emailfake.New())
	if _, err := m.RunOnce(context.Background()); err != nil {
		t.Fatal(err)
	}
	if !strings.Contains(logs.String(), "lease lost") {
		t.Fatalf("log %s", logs.String())
	}
}

func TestAnEmptyOutboxDoesNothing(t *testing.T) {
	m, _ := newMailer(&fakeStore{}, plain{}, emailfake.New())
	if worked, err := m.RunOnce(context.Background()); worked || err != nil {
		t.Fatalf("RunOnce = %v, %v", worked, err)
	}
}
