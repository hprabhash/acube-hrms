package jobs

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"strings"
	"testing"

	"github.com/riverqueue/river/rivertype"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
)

const rid = "01MAJ902DGW1XX4RGAKT48PYGJ"

// NFR-009: a job carries the ID of the request that queued it, so a failure in the worker can be
// traced to that request; the handler gets it back in its context and the failure log names it.
// Only a well-formed request ID travels; anything else is dropped, never logged.
func TestARequestIDTravelsWithItsJob(t *testing.T) {
	ctx := httpx.WithRequestID(context.Background(), rid)
	meta, err := metadataFor(ctx, queue.Job{TenantID: "0193a1b2-0000-7000-8000-000000000001"})
	if err != nil {
		t.Fatal(err)
	}
	var m map[string]any
	if err := json.Unmarshal(meta, &m); err != nil || m["acube_request_id"] != rid {
		t.Fatalf("metadata %s %v", meta, err)
	}
	if meta, _ := metadataFor(context.Background(), queue.Job{Platform: true}); strings.Contains(string(meta), "request") {
		t.Fatalf("no request, no ID: %s", meta)
	}

	meta, _ = metadataFor(ctx, queue.Job{TenantID: "0193a1b2-0000-7000-8000-000000000001"})
	row := &rivertype.JobRow{ID: 4, Kind: "k", Attempt: 1, EncodedArgs: []byte(`{}`), Metadata: meta}
	d, err := deliveryFrom(row)
	if err != nil || d.RequestID != rid {
		t.Fatalf("delivery %+v %v", d, err)
	}
	bad := &rivertype.JobRow{ID: 5, Kind: "k", EncodedArgs: []byte(`{}`),
		Metadata: []byte(`{"acube_tenant_id":"0193a1b2-0000-7000-8000-000000000001","acube_request_id":"asha@example.com"}`)}
	if d, err := deliveryFrom(bad); err != nil || d.RequestID != "" {
		t.Fatalf("a malformed ID travelled: %+v %v", d, err)
	}

	var got string
	w := &handlerWorker{h: funcHandler(func(ctx context.Context, _ queue.Delivery) error { got = httpx.RequestIDFrom(ctx); return nil })}
	if err := w.handle(context.Background(), d); err != nil || got != rid {
		t.Fatalf("the handler's request ID %q %v", got, err)
	}

	var buf bytes.Buffer
	h := errorHandler{log: slog.New(slog.NewJSONHandler(&buf, nil))}
	h.HandleError(context.Background(), row, errors.New("x"))
	h.HandleError(context.Background(), bad, errors.New("x"))
	if out := buf.String(); !strings.Contains(out, `"request_id":"`+rid+`"`) || strings.Contains(out, "asha@") {
		t.Fatalf("log = %s", out)
	}
}

type funcHandler func(context.Context, queue.Delivery) error

func (funcHandler) Kind() string                                         { return "k" }
func (f funcHandler) Handle(ctx context.Context, d queue.Delivery) error { return f(ctx, d) }
