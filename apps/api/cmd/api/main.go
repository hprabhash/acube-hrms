// Command api runs the ACUBE HRMS API server.
//
// It validates the configuration before any network work, opens one pool per
// runtime role (never the owner), serves until SIGINT or SIGTERM, and then
// shuts down gracefully.
package main

import (
	"context"
	"errors"
	"fmt"
	"io"
	"log/slog"
	"net"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/config"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/server"
)

const shutdownGrace = 20 * time.Second

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	if err := run(ctx, os.LookupEnv, os.Stderr); err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

func run(ctx context.Context, getenv config.Lookup, stderr io.Writer) error {
	cfg, err := config.Load(getenv) // never echoes a value
	if err != nil {
		return err
	}
	log := slog.New(slog.NewJSONHandler(stderr, nil)).With("service", "api", "env", string(cfg.Env))
	// The contract validates every request body (r5 §C.2a); a schema that does
	// not compile stops the server before it listens.
	if _, err := contract.Load(); err != nil {
		return err
	}

	pools := make([]*pgxpool.Pool, 0, 3)
	defer func() {
		for _, p := range pools {
			p.Close()
		}
	}()
	open := func(name string, url config.Secret) (*pgxpool.Pool, error) {
		pc, err := pgxpool.ParseConfig(url.Reveal())
		if err != nil {
			return nil, fmt.Errorf("%s: invalid connection settings", name) // pgx errors can quote the URL
		}
		db.Configure(pc)
		p, err := pgxpool.NewWithConfig(ctx, pc)
		if err != nil {
			return nil, fmt.Errorf("%s: cannot create the pool", name)
		}
		pools = append(pools, p)
		return p, nil
	}
	app, err := open("ACUBE_DB_APP_URL", cfg.DBAppURL)
	if err != nil {
		return err
	}
	auth, err := open("ACUBE_DB_AUTH_URL", cfg.DBAuthURL)
	if err != nil {
		return err
	}
	platform, err := open("ACUBE_DB_PLATFORM_URL", cfg.DBPlatformURL)
	if err != nil {
		return err
	}

	ln, err := net.Listen("tcp", cfg.HTTPAddr)
	if err != nil {
		return fmt.Errorf("listen on %s: %w", cfg.HTTPAddr, err)
	}
	srv := server.New(cfg.HTTPAddr, server.Options{
		PublicOrigin: cfg.PublicOrigin,
		Log:          log,
		Headers:      httpx.HeaderOptions{HSTSMaxAge: cfg.HSTSMaxAge},
		Ready: func(ctx context.Context) error {
			return errors.Join(app.Ping(ctx), auth.Ping(ctx), platform.Ping(ctx))
		},
		// Modules mount their routes here as they are built (P07-F onward).
		API: nil,
	})
	log.Info("listening", "addr", ln.Addr().String())
	err = server.Run(ctx, srv, ln, shutdownGrace)
	log.Info("stopped", "clean", err == nil)
	return err
}
