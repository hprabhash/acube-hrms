package demodata

import (
	"context"
	"encoding/json"
	"io"
	"log/slog"
	"net/http"
	"strings"
	"sync/atomic"
	"testing"
	"time"

	"github.com/jackc/pgx/v5/pgconn"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// taken is the store of a load whose place another one took: its credential is refused.
type taken struct{ from atomic.Bool }

func (s *taken) refuse() error {
	if s.from.Load() {
		return &pgconn.PgError{Code: db.StateNotPermitted}
	}
	return nil
}
func (s *taken) DemoDataUser(context.Context, string, string, string, string, string) (string, error) {
	return "id", s.refuse()
}
func (s *taken) DemoDataLink(context.Context, string, string, string) error { return s.refuse() }
func (s *taken) DemoDataProgress(context.Context, string, int) error        { return s.refuse() }
func (s *taken) DemoDataAlive(context.Context, string) error                { return s.refuse() }
func (s *taken) DemoDataFinish(context.Context, string, string) error       { return s.refuse() }
func (s *taken) DemoDataRemember(context.Context, string, string, json.RawMessage) error {
	return s.refuse()
}
func (s *taken) DemoDataAnswers(context.Context, string) (map[string]json.RawMessage, error) {
	return nil, s.refuse()
}

// A load another one took over does not sign in again when its sessions are ended: it would take the
// other's authenticator.
func TestTakenOverLoadDoesNotSignInAgain(t *testing.T) {
	store := &taken{}
	store.from.Store(true)
	var signIns atomic.Int64
	l := &Loader{Store: store, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), H: http.HandlerFunc(func(w http.ResponseWriter, req *http.Request) {
		if strings.HasSuffix(req.URL.Path, "/auth/sign-in") {
			signIns.Add(1)
		}
		w.WriteHeader(http.StatusUnauthorized)
	})}
	r := &run{ctx: t.Context(), l: l, answers: map[string]json.RawMessage{}, asked: map[string]int{}}
	u := &user{r: r, token: "ended"}
	func() {
		defer func() {
			if recover() == nil {
				t.Error("the load went on")
			}
		}()
		u.get("/me")
	}()
	if n := signIns.Load(); n != 0 {
		t.Errorf("%d sign-ins, want none", n)
	}
}

// A load whose sign of life is refused stops, whatever it is doing.
func TestTakenOverLoadStops(t *testing.T) {
	defer func(d time.Duration) { aliveEvery = d }(aliveEvery)
	aliveEvery = 20 * time.Millisecond
	store := &taken{}
	stopped := make(chan struct{})
	l := &Loader{Store: store, Log: slog.New(slog.NewTextHandler(io.Discard, nil)), H: http.HandlerFunc(func(_ http.ResponseWriter, req *http.Request) {
		store.from.Store(true)
		select {
		case <-req.Context().Done():
			close(stopped)
		case <-time.After(3 * time.Second):
		}
	})}
	if err := l.Start(db.DemoDataStart{Run: "run", Slug: "demo", Anchor: time.Now()}, "pw", "hash"); err != nil {
		t.Fatal(err)
	}
	select {
	case <-stopped:
	case <-time.After(2 * time.Second):
		t.Error("the load went on")
	}
	l.Close()
}
