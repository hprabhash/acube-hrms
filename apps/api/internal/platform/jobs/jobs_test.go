package jobs

import (
	"bytes"
	"context"
	"errors"
	"log/slog"
	"strings"
	"testing"
	"time"

	"github.com/riverqueue/river"
	"github.com/riverqueue/river/rivertype"

	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
)

// D-5: at most 5 attempts. A job asking for more is refused before anything is stored.
func TestMoreThanTheApprovedAttemptsIsRefused(t *testing.T) {
	j := queue.Job{Kind: "contract.echo", Platform: true, Args: []byte(`{}`), MaxAttempts: 6}
	if err := validate(j); !errors.Is(err, queue.ErrInvalidJob) {
		t.Fatalf("validate = %v, want ErrInvalidJob", err)
	}
	j.MaxAttempts = 5
	if err := validate(j); err != nil {
		t.Fatalf("validate = %v", err)
	}
}

// The unique-state bitmask covers exactly River's unfinished states (River's
// river_job_state_in_bitmask bit order: available is bit 7, scheduled bit 0).
func TestUniqueStatesAreTheUnfinishedStates(t *testing.T) {
	want := map[rivertype.JobState]bool{
		rivertype.JobStateAvailable: true, rivertype.JobStatePending: true, rivertype.JobStateRetryable: true,
		rivertype.JobStateRunning: true, rivertype.JobStateScheduled: true,
		rivertype.JobStateCancelled: false, rivertype.JobStateCompleted: false, rivertype.JobStateDiscarded: false,
	}
	bit := map[rivertype.JobState]uint{
		rivertype.JobStateAvailable: 7, rivertype.JobStateCancelled: 6, rivertype.JobStateCompleted: 5, rivertype.JobStateDiscarded: 4,
		rivertype.JobStatePending: 3, rivertype.JobStateRetryable: 2, rivertype.JobStateRunning: 1, rivertype.JobStateScheduled: 0,
	}
	for s, on := range want {
		// get_bit(bitmask, n) reads bit n from the left of the 8-bit string.
		got := uniqueStates&(1<<(7-bit[s])) != 0
		if got != on {
			t.Errorf("state %s in unique states = %v, want %v", s, got, on)
		}
	}
}

// D-6: logs carry the job kind and ID, never arguments or metadata (a job token may be there).
func TestTheWorkerLogNeverCarriesArguments(t *testing.T) {
	var buf bytes.Buffer
	log := SafeLogger(slog.New(slog.NewJSONHandler(&buf, nil)))
	log.Info("job failed", "job_id", 7, "kind", "contract.echo", "args", `{"token":"s3cret"}`, "encoded_args", "s3cret",
		"metadata", "s3cret", slog.Group("job", "args", "s3cret", "id", 7))
	log.With("args", "s3cret").Info("again")
	log.Info("each filtered key", "unique_token", "s3cret", "Token", "s3cret", "err", "s3cret", "error", "s3cret", "Metadata", "s3cret")
	out := buf.String()
	if strings.Contains(out, "s3cret") {
		t.Fatalf("a secret reached the log: %s", out)
	}
	if !strings.Contains(out, `"job_id":7`) || !strings.Contains(out, `"kind":"contract.echo"`) {
		t.Fatalf("the kind and ID are missing: %s", out)
	}
}

// The error handler records kind, ID and attempt only: an error text could quote data.
func TestTheErrorHandlerLogsNoErrorText(t *testing.T) {
	var buf bytes.Buffer
	h := errorHandler{log: slog.New(slog.NewJSONHandler(&buf, nil))}
	job := &rivertype.JobRow{ID: 9, Kind: "contract.echo", Attempt: 2, EncodedArgs: []byte(`{"token":"s3cret"}`)}
	h.HandleError(context.Background(), job, errors.New("failed for s3cret@example.com"))
	h.HandlePanic(context.Background(), job, "panic with s3cret", "trace s3cret")
	if out := buf.String(); strings.Contains(out, "s3cret") || !strings.Contains(out, `"job_id":9`) {
		t.Fatalf("log = %s", out)
	}
}

// The shared River settings (D-5, D-6, D-2).
func TestTheRiverSettingsAreTheApprovedOnes(t *testing.T) {
	c := BaseConfig(slog.New(slog.DiscardHandler))
	if c.Schema != "river" || c.MaxAttempts != 5 || c.JobTimeout != time.Minute {
		t.Fatalf("schema %q, attempts %d, timeout %s", c.Schema, c.MaxAttempts, c.JobTimeout)
	}
	if c.ReindexerIndexNames == nil || len(c.ReindexerIndexNames) != 0 {
		t.Fatal("the reindexer must be disabled: acube_worker owns no index")
	}
	if c.ErrorHandler == nil {
		t.Fatal("no error handler")
	}
	var _ river.ErrorHandler = errorHandler{}
}

// A permanent handler error cancels the job (no retry); any other error is retried.
func TestPermanentErrorsCancel(t *testing.T) {
	w := &handlerWorker{h: stub{err: queue.Permanent(errors.New("bad"))}}
	err := w.Work(context.Background(), &river.Job[rawArgs]{JobRow: &rivertype.JobRow{ID: 1, Kind: "k", EncodedArgs: []byte(`{}`), Metadata: []byte(`{"acube_platform":true}`)}})
	var cancel *rivertype.JobCancelError
	if !errors.As(err, &cancel) {
		t.Fatalf("Work = %v, want a JobCancelError", err)
	}
	w = &handlerWorker{h: stub{err: errors.New("temporary")}}
	err = w.Work(context.Background(), &river.Job[rawArgs]{JobRow: &rivertype.JobRow{ID: 1, Kind: "k", EncodedArgs: []byte(`{}`), Metadata: []byte(`{"acube_platform":true}`)}})
	if err == nil || errors.As(err, &cancel) {
		t.Fatalf("Work = %v, want a retryable error", err)
	}
}

// A delivery takes its company or platform scope from the metadata the adapter wrote.
func TestDeliveryScope(t *testing.T) {
	d, err := deliveryFrom(&rivertype.JobRow{ID: 3, Kind: "k", Attempt: 1, EncodedArgs: []byte(`{"n": 1}`),
		Metadata: []byte(`{"acube_tenant_id":"0193a1b2-0000-7000-8000-000000000001"}`)})
	if err != nil || d.TenantID != "0193a1b2-0000-7000-8000-000000000001" || d.Platform || string(d.Args) != `{"n":1}` || d.ID != "3" {
		t.Fatalf("delivery %+v, %v", d, err)
	}
	if _, err := deliveryFrom(&rivertype.JobRow{ID: 3, Kind: "k", EncodedArgs: []byte(`{}`), Metadata: []byte(`{}`)}); err == nil {
		t.Fatal("a job with neither a company nor the platform mark was accepted")
	}
	if _, err := deliveryFrom(&rivertype.JobRow{ID: 3, Kind: "k", EncodedArgs: []byte(`{}`),
		Metadata: []byte(`{"acube_platform":true,"acube_tenant_id":"0193a1b2-0000-7000-8000-000000000001"}`)}); err == nil {
		t.Fatal("a job with both scopes was accepted")
	}
}

type stub struct{ err error }

func (stub) Kind() string                                   { return "k" }
func (s stub) Handle(context.Context, queue.Delivery) error { return s.err }
