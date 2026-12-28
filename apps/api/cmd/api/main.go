// Command api runs the ACUBE HRMS API server, or with the argument "worker" the background
// worker (ADR-001: one binary; P09 D-6).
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
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/contract"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/config"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/fieldcrypt"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs/exports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/server"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/identity/google"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/queue"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/clamav"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/scan/scanfake"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage/storagelocal"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage/storages3"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reports"
	"github.com/hprabhash/acube-hrms/apps/api/internal/serve"
)

const (
	shutdownGrace = 20 * time.Second
	// workerGrace lets running jobs finish before River cancels them (D-6).
	workerGrace   = 30 * time.Second
	statsInterval = time.Minute
)

func main() {
	ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
	defer stop()
	cmd, err := command(os.Args[1:])
	if err == nil {
		if cmd == "worker" {
			err = runWorker(ctx, os.LookupEnv, os.Stderr)
		} else {
			err = run(ctx, os.LookupEnv, os.Stderr)
		}
	}
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
}

// command picks the process kind: no argument runs the API, "worker" the background worker.
func command(args []string) (string, error) {
	switch {
	case len(args) == 0:
		return "api", nil
	case len(args) == 1 && args[0] == "worker":
		return "worker", nil
	}
	return "", errors.New("usage: api [worker]")
}

// runWorker runs River as acube_worker until SIGINT or SIGTERM, then stops: no new jobs,
// running jobs get workerGrace to finish, then they are cancelled.
func runWorker(ctx context.Context, getenv config.Lookup, stderr io.Writer) error {
	cfg, err := config.LoadWorker(getenv) // never echoes a value
	if err != nil {
		return err
	}
	log := slog.New(slog.NewJSONHandler(stderr, nil)).With("service", "worker", "env", string(cfg.Env))
	pc, err := pgxpool.ParseConfig(cfg.DBWorkerURL.Reveal())
	if err != nil {
		return errors.New("ACUBE_DB_WORKER_URL: invalid connection settings")
	}
	db.Configure(pc)
	pool, err := pgxpool.NewWithConfig(ctx, pc)
	if err != nil {
		return errors.New("ACUBE_DB_WORKER_URL: cannot create the pool")
	}
	defer pool.Close()
	opts, err := workerOptions(cfg)
	if err != nil {
		return err
	}
	// Z-92a2 (D-40, ADR-014): scheduled report files, built under each recipient's own access.
	if cfg.DBAppURL.Reveal() != "" {
		ac, err := pgxpool.ParseConfig(cfg.DBAppURL.Reveal())
		if err != nil {
			return errors.New("ACUBE_DB_APP_URL: invalid connection settings")
		}
		db.Configure(ac)
		ac.MaxConns = 2
		app, err := pgxpool.NewWithConfig(ctx, ac)
		if err != nil {
			return errors.New("ACUBE_DB_APP_URL: cannot create the pool")
		}
		defer app.Close()
		opts.Deliver = &jobs.ReportDelivery{App: db.NewTenant(app), File: reports.ScheduledFile}
	} else {
		log.Info("no ACUBE_DB_APP_URL: scheduled reports go as links only")
	}
	// Exports (Z-09a, D-08) write their files to storage: without storage their jobs wait and the
	// maintenance purge closes them as failed after two job-token lifetimes.
	var handlers []queue.Handler
	if opts.Storage != nil {
		handlers = append(handlers, exports.NewHandler(pool, opts.Storage, log))
	}
	client, err := jobs.NewWorkerClientWith(pool, log, opts, handlers...)
	if err != nil {
		return fmt.Errorf("worker: %w", err)
	}
	if err := client.Start(ctx); err != nil {
		return fmt.Errorf("worker: cannot start: %w", err)
	}
	log.Info("worker started")
	tick := time.NewTicker(statsInterval)
	defer tick.Stop()
	for done := false; !done; {
		select {
		case <-ctx.Done():
			done = true
		case <-tick.C:
			if st, err := jobs.ReadStats(ctx, pool); err != nil {
				log.Warn("queue stats unavailable")
			} else {
				jobs.LogStats(log, st)
			}
		}
	}
	stopCtx, cancel := context.WithTimeout(context.Background(), workerGrace)
	defer cancel()
	err = client.Stop(stopCtx)
	if err != nil {
		hard, cancelHard := context.WithTimeout(context.Background(), 5*time.Second)
		defer cancelHard()
		err = errors.Join(err, client.StopAndCancel(hard))
	}
	log.Info("worker stopped", "clean", err == nil)
	return err
}

func run(ctx context.Context, getenv config.Lookup, stderr io.Writer) error {
	cfg, err := config.Load(getenv) // never echoes a value
	if err != nil {
		return err
	}
	log := slog.New(slog.NewJSONHandler(stderr, nil)).With("service", "api", "env", string(cfg.Env))
	// The contract validates every request body (r5 §C.2a); a schema that does
	// not compile stops the server before it listens.
	spec, err := contract.Load()
	if err != nil {
		return err
	}
	// assertion_max_seconds is the owner-approved 60 (A6); the database refuses longer ones.
	signer, err := identity.New(cfg.AssertionKeyID, cfg.AssertionKey.Reveal(), 60*time.Second)
	if err != nil {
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

	// D4: development KEK from the environment; production key management is blocked
	// (BR-INFRA-001).
	kek, err := fieldcrypt.NewLocal(cfg.FieldKEKID, cfg.FieldKEK.Reveal())
	if err != nil {
		return err
	}
	handlers := &authn.Handlers{
		Auth:           db.NewAuth(auth),
		Tenant:         db.NewTenant(app),
		Signer:         signer,
		Limiter:        ratelimit.New(cfg.RateLimitKey.Reveal(), db.NewRateLimitCounter(auth)),
		CSRFKey:        cfg.CSRFKey.Reveal(),
		Fields:         fieldcrypt.New(kek),
		TrustedProxies: cfg.TrustedProxies,
		PasswordParams: password.Default, // provisional, owner-accepted (IMP-047, KL-45)
		RefusalFloor:   authn.DefaultRefusalFloor,
		Log:            log,
	}
	// IMP-148: Google sign-in only with the operator's client (KL-28); otherwise it stays off.
	if g := cfg.Google; g != nil {
		p, err := google.New(google.Config{ClientID: g.ClientID, ClientSecret: g.ClientSecret.Reveal(),
			RedirectURIs: []string{g.RedirectURL}, DiscoveryIssuer: g.IssuerOverride})
		if err != nil {
			return err
		}
		handlers.Google = &authn.Google{Provider: p, RedirectURI: g.RedirectURL}
	}

	providers, storageHandler, err := uploadProviders(cfg)
	if err != nil {
		return err
	}
	providers.Platform = db.NewPlatform(platform) // the platform zone (ADR-008, IMP-129)
	// IMP-172, IMP-173: the outbox mailer over the operator's SMTP server, only when it is set up;
	// it stops before the pools close (deferred last, run first).
	dep, stopMailer, err := startMailer(ctx, cfg, log, open)
	if err != nil {
		return err
	}
	defer stopMailer()
	providers.Email = dep
	// D-86: demo data for demo companies, loaded in this process; a running load stops with it.
	demo := serve.NewDemoLoader(handlers, providers, spec, storageHandler, cfg.PublicOrigin)
	defer demo.Close()
	providers.Demo = demo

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
		// Modules mount their routes here as they are built; unserved operations answer 404.
		API:     api.Routes(serve.New(handlers, providers), spec, log),
		Storage: storageHandler,
		// Z-33b (D-22): biometric device pushes, refused while a company has devices switched off.
		Devices: devices.Handler(handlers.Auth, log),
	})
	log.Info("listening", "addr", ln.Addr().String())
	err = server.Run(ctx, srv, ln, shutdownGrace)
	log.Info("stopped", "clean", err == nil)
	return err
}

// workerOptions gives the worker the file storage its object sweeper removes from (IMP-185), when
// one is configured. Without storage the sweeper is not run and the queued objects wait (shown on
// Settings › Data retention). The worker never presigns, so the local adapter's base URL is a
// placeholder.
func workerOptions(cfg config.WorkerConfig) (jobs.WorkerOptions, error) {
	switch cfg.StorageProvider {
	case "":
		return jobs.WorkerOptions{}, nil
	case "local":
		store, err := storagelocal.New(cfg.StorageLocalRoot, "http://worker.invalid"+server.StoragePath, cfg.StorageLocalSigningKey.Reveal(), time.Now)
		if err != nil {
			return jobs.WorkerOptions{}, err
		}
		return jobs.WorkerOptions{Storage: store}, nil
	case "s3":
		store, err := s3Store(cfg.S3)
		if err != nil {
			return jobs.WorkerOptions{}, err
		}
		return jobs.WorkerOptions{Storage: store}, nil
	default:
		return jobs.WorkerOptions{}, fmt.Errorf("worker: unknown storage adapter %q", cfg.StorageProvider)
	}
}

// s3Store is the S3 adapter (Z-55b, KL-28) with credentials from the environment: the ECS task
// role in AWS, or AWS_ACCESS_KEY_ID and AWS_SECRET_ACCESS_KEY elsewhere.
func s3Store(c config.S3) (*storages3.Store, error) {
	creds, err := storages3.FromEnvironment()
	if err != nil {
		return nil, fmt.Errorf("s3: %w", err)
	}
	return storages3.New(storages3.Config{Bucket: c.S3Bucket, Region: c.S3Region, Endpoint: c.S3Endpoint, Credentials: creds})
}

// uploadProviders builds private storage and the malware scanner for uploads (IMP-119). Production
// uses S3 and ClamAV (D-35; Z-55b); the browser uploads to and downloads from the bucket directly,
// so S3 has no handler here. Development may use the local adapter, which serves its own signed
// URLs, and without ACUBE_CLAMAV_ADDR the EICAR-only test scanner.
func uploadProviders(cfg config.Config) (serve.Providers, http.Handler, error) {
	var scanner scan.Scanner
	switch {
	case cfg.ClamAVAddr != "":
		scanner = clamav.New(cfg.ClamAVAddr, 2*time.Minute)
	case cfg.Env == config.Production:
		return serve.Providers{}, nil, errors.New("uploads: production needs the ClamAV scanner (ACUBE_CLAMAV_ADDR, D-35)")
	default:
		scanner = scanfake.New()
	}
	switch cfg.StorageProvider {
	case "s3":
		store, err := s3Store(cfg.S3)
		if err != nil {
			return serve.Providers{}, nil, err
		}
		return serve.Providers{Storage: store, Scanner: scanner}, nil, nil
	case "local":
		store, err := storagelocal.New(cfg.StorageLocalRoot, cfg.PublicOrigin+server.StoragePath, cfg.StorageLocalSigningKey.Reveal(), time.Now)
		if err != nil {
			return serve.Providers{}, nil, err
		}
		return serve.Providers{Storage: store, Scanner: scanner}, store.Handler(), nil
	default:
		return serve.Providers{}, nil, fmt.Errorf("uploads: unknown storage adapter %q", cfg.StorageProvider)
	}
}
