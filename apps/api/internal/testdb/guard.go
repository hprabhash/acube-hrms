// Package testdb gives Go integration tests a fresh, migrated PostgreSQL
// database on the local development cluster (docs/development/LOCAL_DATABASE.md;
// owner decision 2026-12-05: native PostgreSQL 19, no Docker).
//
// Every destructive step is behind the same checks as db/scripts/test-db-guard.sh:
// an approved Go test database name, a loopback host on port 54329, and a server
// that itself reports a loopback address, PostgreSQL 19 or later and the expected
// local data directory. Anything that cannot be verified fails closed.
package testdb

import (
	"context"
	"errors"
	"fmt"
	"net"
	"os"
	"regexp"
	"strings"
)

// ErrRefused is returned when a guard check does not pass.
var ErrRefused = errors.New("test database guard: refused")

// LocalPort is the local development cluster's port.
const LocalPort uint16 = 54329

// Go tests own the acube_test_go_ prefix; acube_test and acube_test_run belong to
// db/scripts/test.sh, so the two runners never drop each other's databases.
var nameRE = regexp.MustCompile(`\Aacube_test_go_[a-z0-9_]+\z`)

func refuse(format string, args ...any) error {
	return fmt.Errorf("%w: %s", ErrRefused, fmt.Sprintf(format, args...))
}

// CheckName accepts only Go test database names.
func CheckName(name string) error {
	if !nameRE.MatchString(name) {
		return refuse("database name %q is not an approved Go test name (acube_test_go_*)", name)
	}
	return nil
}

// CheckEndpoint accepts only a loopback host on the local development port.
func CheckEndpoint(host string, port uint16) error {
	switch host {
	case "localhost", "127.0.0.1", "::1":
	default:
		return refuse("host %q is not a loopback host", host)
	}
	if port != LocalPort {
		return refuse("port %d is not the local development port %d", port, LocalPort)
	}
	return nil
}

// Server is what the server reports about itself.
type Server struct {
	Addr       string // host(inet_server_addr())
	VersionNum int    // server_version_num
	DataDir    string // data_directory
}

// CheckServer accepts only a loopback PostgreSQL 19+ server running from the
// expected data directory.
func CheckServer(s Server, expectedDataDir string) error {
	switch s.Addr {
	case "127.0.0.1", "::1":
	default:
		return refuse("server reports address %q, not a loopback TCP address", s.Addr)
	}
	if s.VersionNum < 190000 {
		return refuse("server version %d is not PostgreSQL 19 or later", s.VersionNum)
	}
	if expectedDataDir == "" {
		return refuse("cannot determine the expected local data directory")
	}
	if s.DataDir == "" || normPath(s.DataDir) != normPath(expectedDataDir) {
		return refuse("server data directory %q is not the expected local directory %q", s.DataDir, expectedDataDir)
	}
	return nil
}

// hostedRunnerTemp is RUNNER_TEMP on GitHub-hosted Ubuntu runners. The runner
// rule accepts only this constant, so no environment variable chooses the path.
const hostedRunnerTemp = "/home/runner/work/_temp"

// ExpectedDataDir is the documented local data directory. Like the shell guard,
// it ignores ACUBE_PG_DATA: a caller-supplied path could name another server.
// On a developer machine it is %LOCALAPPDATA%/acube-hrms/pgdata19. On a
// GitHub-hosted runner (no LOCALAPPDATA; GITHUB_ACTIONS "true",
// RUNNER_ENVIRONMENT "github-hosted" and RUNNER_TEMP exactly the hosted path)
// it is the fixed directory the CI workflow initialises. Anything else: empty.
func ExpectedDataDir() string {
	if base := os.Getenv("LOCALAPPDATA"); base != "" {
		return base + "/acube-hrms/pgdata19"
	}
	if os.Getenv("GITHUB_ACTIONS") == "true" && os.Getenv("RUNNER_ENVIRONMENT") == "github-hosted" &&
		os.Getenv("RUNNER_TEMP") == hostedRunnerTemp {
		return hostedRunnerTemp + "/acube-hrms/pgdata19"
	}
	return ""
}

// normPath compares Windows paths case-insensitively with either separator.
func normPath(p string) string {
	return strings.TrimRight(strings.ToLower(strings.ReplaceAll(p, `\`, "/")), "/")
}

// LookupFunc resolves a host name to addresses (pgconn's LookupFunc shape).
type LookupFunc = func(ctx context.Context, host string) ([]string, error)

// LoopbackOnly wraps a resolver so a connection can only reach loopback
// addresses. CheckEndpoint judges the host's text; this pins what it resolves
// to at connection time, so a hosts file that points "localhost" elsewhere is
// refused rather than trusted. A literal address is checked, not resolved.
func LoopbackOnly(resolve LookupFunc) LookupFunc {
	return func(ctx context.Context, host string) ([]string, error) {
		addrs := []string{host}
		if net.ParseIP(host) == nil {
			var err error
			if addrs, err = resolve(ctx, host); err != nil {
				return nil, refuse("cannot resolve %q: %v", host, err)
			}
		}
		if len(addrs) == 0 {
			return nil, refuse("%q resolves to no address", host)
		}
		for _, a := range addrs {
			if ip := net.ParseIP(a); ip == nil || !ip.IsLoopback() {
				return nil, refuse("%q resolves to %q, which is not a loopback address", host, a)
			}
		}
		return addrs, nil
	}
}
