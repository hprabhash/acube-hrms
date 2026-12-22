// Package server builds the API's HTTP server: bounded timeouts, the
// middleware chain, health endpoints and graceful shutdown (prompts/07).
//
// Health endpoints sit outside /api/v1 and are not in the contract: Next.js
// forwards only /api/* (ADR-007), so they are reachable only on the private
// network, by the platform's health checks.
package server

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"time"

	"github.com/go-chi/chi/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/session"
)

// Timeouts. Engineering defaults, not business rules; they bound slow clients
// and stuck handlers (SECURITY_CONTROLS §11).
const (
	readHeaderTimeout = 5 * time.Second
	readTimeout       = 15 * time.Second
	writeTimeout      = 30 * time.Second
	idleTimeout       = 60 * time.Second
	maxHeaderBytes    = 64 << 10
	readyTimeout      = 2 * time.Second
)

// Options configure the handler.
type Options struct {
	PublicOrigin string
	Log          *slog.Logger
	Headers      httpx.HeaderOptions
	// Ready reports whether dependencies are usable; nil means always ready.
	Ready func(context.Context) error
	// API mounts the /api/v1 routes.
	API func(chi.Router)
	// Storage serves the local storage adapter's pre-signed URLs at StoragePath (development and
	// tests; IMP-119). Outside /api/v1 and the contract: the signature in each URL is the
	// authorization, so it takes no session, origin check or CSRF token. nil mounts nothing.
	Storage http.Handler
	// Devices serves biometric devices' pushes at DevicePath (Z-33b, D-22). Outside /api/v1 and the
	// contract: the secret in the device's address is the authorization. nil mounts nothing.
	Devices http.Handler
}

// DevicePath is where biometric devices push (Z-33b); devices.Path.
const DevicePath = "/api/devices"

// StoragePath is where the local storage adapter's pre-signed URLs point. It sits under /api so
// the web app's proxy forwards it (ADR-007).
const StoragePath = "/api/storage/local"

// Handler is the complete HTTP handler.
func Handler(o Options) http.Handler {
	r := chi.NewRouter()
	// Order matters: the request ID first, so every later layer and every
	// problem response carries it; Recover inside AccessLog, so a panic is
	// logged as a 500; headers before any handler writes.
	r.Use(httpx.RequestID, httpx.AccessLog(o.Log), httpx.Recover(o.Log), httpx.APIHeaders(o.Headers))
	notFound := func(w http.ResponseWriter, r *http.Request) { httpx.WriteProblem(w, r, httpx.NotFound()) }
	// The contract has no 405: a wrong method is a route that does not exist.
	r.NotFound(notFound)
	r.MethodNotAllowed(notFound)

	r.Get("/healthz/live", func(w http.ResponseWriter, r *http.Request) { writeOK(w) })
	r.Get("/healthz/ready", func(w http.ResponseWriter, r *http.Request) {
		if o.Ready != nil {
			ctx, cancel := context.WithTimeout(r.Context(), readyTimeout)
			defer cancel()
			if err := o.Ready(ctx); err != nil {
				o.Log.WarnContext(r.Context(), "not ready", "request_id", httpx.RequestIDFrom(r.Context()), "error_type", errType(err))
				httpx.WriteProblem(w, r, httpx.Unavailable())
				return
			}
		}
		writeOK(w)
	})

	if o.Storage != nil {
		r.Handle(StoragePath, o.Storage)
	}
	if o.Devices != nil {
		r.Mount(DevicePath, o.Devices)
	}

	r.Route("/api/v1", func(api chi.Router) {
		api.Use(session.RequireOrigin(o.PublicOrigin), settleLimits(o.Log))
		// Chi sub-routers inherit the NotFound and MethodNotAllowed handlers.
		if o.API != nil {
			o.API(api)
		}
	})
	return r
}

// settleLimits gives each API request a rate-limit ledger and, when the request ends (even
// by a panic), refunds the attempts it reserved under failure-only limits and did not keep as
// failures (KL-35, KL-50, KL-54). A refund that fails leaves the attempt counted: logged only.
func settleLimits(log *slog.Logger) func(http.Handler) http.Handler {
	return func(next http.Handler) http.Handler {
		return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
			ctx, settle := ratelimit.WithLedger(r.Context())
			defer func() {
				if err := settle(context.WithoutCancel(ctx)); err != nil {
					log.WarnContext(ctx, "rate-limit refund failed", "request_id", httpx.RequestIDFrom(ctx), "error_type", errType(err))
				}
			}()
			next.ServeHTTP(w, r.WithContext(ctx))
		})
	}
}

func writeOK(w http.ResponseWriter) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusOK)
	_ = json.NewEncoder(w).Encode(map[string]string{"status": "ok"})
}

// errType names an error's type without its text, which can hold addresses or role names.
func errType(err error) string {
	var ne net.Error
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "deadline"
	case errors.As(err, &ne):
		return "network"
	}
	return "other"
}

// New returns a server with bounded timeouts.
func New(addr string, o Options) *http.Server {
	return &http.Server{
		Addr:              addr,
		Handler:           Handler(o),
		ReadHeaderTimeout: readHeaderTimeout,
		ReadTimeout:       readTimeout,
		WriteTimeout:      writeTimeout,
		IdleTimeout:       idleTimeout,
		MaxHeaderBytes:    maxHeaderBytes,
		ErrorLog:          slog.NewLogLogger(o.Log.Handler(), slog.LevelWarn),
	}
}

// Run serves on ln until ctx ends, then stops accepting connections and waits
// up to grace for in-flight requests. It returns nil after a clean shutdown,
// or context.DeadlineExceeded when requests outlast the grace period.
func Run(ctx context.Context, srv *http.Server, ln net.Listener, grace time.Duration) error {
	errc := make(chan error, 1)
	go func() { errc <- srv.Serve(ln) }()
	select {
	case err := <-errc:
		return err
	case <-ctx.Done():
	}
	sctx, cancel := context.WithTimeout(context.Background(), grace)
	defer cancel()
	if err := srv.Shutdown(sctx); err != nil {
		_ = srv.Close()
		return err
	}
	if err := <-errc; !errors.Is(err, http.ErrServerClosed) {
		return err
	}
	return nil
}
