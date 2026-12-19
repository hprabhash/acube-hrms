//go:build integration

package apitest

import (
	"context"
	"log/slog"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// StartWorker runs the background jobs a person starts through the API (exports, Z-09a) as
// acube_worker, until the test ends. It runs no maintenance purge and no periodic job.
func (e *Env) StartWorker() {
	e.T.Helper()
	pool := e.D.Pool(e.T, testdb.Worker)
	log := slog.New(slog.NewJSONHandler(e, nil))
	client, err := jobs.NewHandlerClient(pool, log, exports.NewHandler(pool, e.Store, log))
	if err != nil {
		e.T.Fatal(err)
	}
	if err := client.Start(context.Background()); err != nil {
		e.T.Fatal(err)
	}
	e.T.Cleanup(func() {
		ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer cancel()
		_ = client.Stop(ctx)
	})
}
