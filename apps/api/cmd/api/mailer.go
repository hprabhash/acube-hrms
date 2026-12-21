package main

import (
	"context"
	"crypto/x509"
	"errors"
	"fmt"
	"log/slog"
	"net"
	"os"
	"strconv"
	"sync"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/mailer"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/config"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/email/smtp"
)

// mailerIdle is how long the mailer waits after an empty poll.
const mailerIdle = 5 * time.Second

// startMailer runs the outbox mailer in the API process (IMP-173) when the operator set up SMTP
// (ACUBE_EMAIL_PROVIDER=smtp). It connects as acube_mailer, decrypts with the mailer's private key
// and sends over TLS at the deployment's rate. Without SMTP it starts nothing and the deployment is
// empty, so nothing is sent. The returned stop ends the loop and waits for it, before the pools close.
func startMailer(ctx context.Context, cfg config.Config, log *slog.Logger, open func(string, config.Secret) (*pgxpool.Pool, error)) (*email.Deployment, func(), error) {
	s := cfg.SMTP
	if s == nil {
		return &email.Deployment{}, func() {}, nil
	}
	// The key is in a file, or in the environment from the secret store (Z-55b); config allows one.
	keyName, key := "ACUBE_MAILER_PRIVATE_KEY", []byte(s.PrivateKey.Reveal())
	if s.PrivateKeyFile != "" {
		keyName = "ACUBE_MAILER_PRIVATE_KEY_FILE"
		var err error
		if key, err = os.ReadFile(s.PrivateKeyFile); err != nil {
			return nil, nil, errors.New("ACUBE_MAILER_PRIVATE_KEY_FILE: cannot be read")
		}
	}
	dec, err := mailer.NewPGPDecrypter(key)
	if err != nil {
		return nil, nil, fmt.Errorf("%s: %w", keyName, err)
	}
	var roots *x509.CertPool
	if s.RootCAFile != "" {
		pem, err := os.ReadFile(s.RootCAFile)
		if err != nil {
			return nil, nil, errors.New("ACUBE_SMTP_ROOT_CA_FILE: cannot be read")
		}
		if roots, err = x509.SystemCertPool(); err != nil || roots == nil {
			roots = x509.NewCertPool()
		}
		if !roots.AppendCertsFromPEM(pem) {
			return nil, nil, errors.New("ACUBE_SMTP_ROOT_CA_FILE: no PEM certificate")
		}
	}
	snd, err := smtp.New(smtp.Config{Host: s.Host, Port: s.Port, Mode: smtp.Mode(s.Mode), Username: s.Username, Password: s.Password.Reveal(),
		EnvelopeFrom: s.From, DefaultFromName: s.FromName, FromDomains: s.FromDomains, Origin: cfg.PublicOrigin, RootCAs: roots})
	if err != nil {
		return nil, nil, err
	}
	pool, err := open("ACUBE_DB_MAILER_URL", s.DBMailerURL)
	if err != nil {
		return nil, nil, err
	}
	m := &mailer.Mailer{Store: mailer.NewPGStore(pool), Decrypter: dec, Sender: snd, Log: log.With("component", "mailer"),
		MinInterval: time.Minute / time.Duration(s.MaxPerMinute)}
	ctx, cancel := context.WithCancel(ctx)
	done := make(chan struct{})
	go func() {
		defer close(done)
		_ = m.RunExclusive(ctx, &pgMailerLock{pool: pool}, mailerIdle)
	}()
	server := net.JoinHostPort(s.Host, strconv.Itoa(s.Port))
	log.Info("mailer started", "smtp_server", server, "per_minute", s.MaxPerMinute)
	return &email.Deployment{Server: server, DefaultFrom: s.From, FromDomains: s.FromDomains}, func() { cancel(); <-done }, nil
}

// pgMailerLock is the deployment-wide mailer lock: a PostgreSQL session advisory lock held on one
// dedicated acube_mailer connection. If that connection ends the lock ends with it; the holder
// checks it before each send and every mailerIdle, and stops when it is gone; at most the one send
// already in flight can overlap with the next holder's.
type pgMailerLock struct {
	pool *pgxpool.Pool
	mu   sync.Mutex // one statement at a time on conn (Held runs from two goroutines)
	conn *pgxpool.Conn
}

// mailerLockKey names the lock by a fixed key.
const mailerLockKey = `hashtextextended('acube-mailer', 0)`

func (l *pgMailerLock) Acquire(ctx context.Context) (bool, error) {
	l.mu.Lock()
	defer l.mu.Unlock()
	conn, err := l.pool.Acquire(ctx)
	if err != nil {
		return false, err
	}
	var ok bool
	if err := conn.QueryRow(ctx, `SELECT pg_try_advisory_lock(`+mailerLockKey+`)`).Scan(&ok); err != nil || !ok {
		conn.Release()
		return false, err
	}
	l.conn = conn
	return true, nil
}

func (l *pgMailerLock) Held(ctx context.Context) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.conn == nil {
		return errors.New("mailer lock not held")
	}
	return l.conn.Ping(ctx)
}

func (l *pgMailerLock) Release() {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.conn == nil {
		return
	}
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	var ok bool
	if err := l.conn.QueryRow(ctx, `SELECT pg_advisory_unlock(`+mailerLockKey+`)`).Scan(&ok); err != nil || !ok {
		// Close the session rather than return a connection that may still hold the lock.
		_ = l.conn.Conn().Close(ctx)
	}
	l.conn.Release()
	l.conn = nil
}
