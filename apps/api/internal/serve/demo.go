package serve

import (
	"context"
	"net/http"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/demodata"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/server"
)

// NewDemoLoader builds the loader of demo data (D-86) over an API of its own in this process: the
// same handlers, contract checks, sign-in, two-step, permissions and audit. Only the request-rate
// limits do not count, as they guard against callers outside; no network request can reach this API.
func NewDemoLoader(a *authn.Handlers, p Providers, spec *contract.Contract, storage http.Handler, origin string) *demodata.Loader {
	inner := *a
	inner.Limiter = ratelimit.New(make([]byte, 32), uncounted{}) // no counter is kept, so the key guards nothing
	inner.Log = a.Log.With("demo_data", true)
	p.Demo = nil
	return &demodata.Loader{Origin: origin, Store: p.Platform, Log: inner.Log, H: server.Handler(server.Options{PublicOrigin: origin, Log: inner.Log,
		API: api.Routes(New(&inner, p), spec, inner.Log), Storage: storage, Devices: devices.Handler(inner.Auth, inner.Log)})}
}

// uncounted is a rate-limit counter that never reaches a limit.
type uncounted struct{}

func (uncounted) Hit(_ context.Context, _ [32]byte, window time.Duration) (int, time.Time, error) {
	return 1, time.Now().Add(window), nil
}

func (uncounted) Refund(context.Context, [32]byte, time.Time) error { return nil }
