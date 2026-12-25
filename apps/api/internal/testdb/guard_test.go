package testdb

import (
	"context"
	"errors"
	"testing"
)

func TestCheckNameAcceptsOnlyGoTestDatabases(t *testing.T) {
	for _, tc := range []struct {
		name string
		ok   bool
	}{
		{"acube_test_go_0a1b2c3d4e5f6a7b", true},
		{"acube_test_go_template", true},
		{"acube_test", false},            // owned by db/scripts/test.sh
		{"acube_test_run", false},        // owned by db/scripts/test.sh
		{"acube_attack_baseline", false}, // owned by the attack baseline
		{"acube_hrms", false},            // a development database
		{"postgres", false},              // the maintenance database
		{"acube_test_go_", false},        // empty suffix
		{"acube_test_go_ABC", false},     // upper case
		{"acube_test_go_x; DROP", false}, // injection attempt
		{"xacube_test_go_abc", false},    // anchored
		{"acube_test_go_abc\n", false},   // trailing newline
	} {
		err := CheckName(tc.name)
		if (err == nil) != tc.ok {
			t.Errorf("CheckName(%q) = %v, want ok=%v", tc.name, err, tc.ok)
		}
		if err != nil && !errors.Is(err, ErrRefused) {
			t.Errorf("CheckName(%q) error %v is not ErrRefused", tc.name, err)
		}
	}
}

func TestCheckEndpointAcceptsOnlyTheLocalDevelopmentPort(t *testing.T) {
	for _, tc := range []struct {
		host string
		port uint16
		ok   bool
	}{
		{"localhost", 54329, true},
		{"127.0.0.1", 54329, true},
		{"::1", 54329, true},
		{"localhost", 5432, false},
		{"db.example.com", 54329, false},
		{"10.0.0.5", 54329, false},
		{"", 54329, false},
		{"/tmp", 54329, false}, // a Unix socket directory cannot be checked as loopback
	} {
		if err := CheckEndpoint(tc.host, tc.port); (err == nil) != tc.ok {
			t.Errorf("CheckEndpoint(%q, %d) = %v, want ok=%v", tc.host, tc.port, err, tc.ok)
		}
	}
}

func TestCheckServerFailsClosed(t *testing.T) {
	const want = `C:\Users\dev\AppData\Local\acube-hrms\pgdata19`
	good := Server{Addr: "127.0.0.1", VersionNum: 190000, DataDir: `c:/users/dev/appdata/local/acube-hrms/pgdata19/`}
	if err := CheckServer(good, want); err != nil {
		t.Fatalf("CheckServer(good) = %v", err)
	}
	for name, s := range map[string]Server{
		"remote address":  {Addr: "10.1.2.3", VersionNum: 190000, DataDir: want},
		"no address":      {Addr: "", VersionNum: 190000, DataDir: want},
		"old server":      {Addr: "::1", VersionNum: 180007, DataDir: want},
		"other data dir":  {Addr: "::1", VersionNum: 190000, DataDir: `D:\prod\pgdata`},
		"empty data dir":  {Addr: "::1", VersionNum: 190000, DataDir: ""},
		"prefix data dir": {Addr: "::1", VersionNum: 190000, DataDir: want + "-copy"},
	} {
		if err := CheckServer(s, want); !errors.Is(err, ErrRefused) {
			t.Errorf("%s: CheckServer = %v, want ErrRefused", name, err)
		}
	}
	if err := CheckServer(good, ""); !errors.Is(err, ErrRefused) {
		t.Errorf("unknown expected directory: CheckServer = %v, want ErrRefused", err)
	}
}

func TestExpectedDataDirIsFixedUnderLocalAppData(t *testing.T) {
	t.Setenv("LOCALAPPDATA", `C:\Users\dev\AppData\Local`)
	t.Setenv("ACUBE_PG_DATA", `D:\elsewhere`) // must be ignored, as in test-db-guard.sh
	if got, want := ExpectedDataDir(), `C:\Users\dev\AppData\Local/acube-hrms/pgdata19`; got != want {
		t.Fatalf("ExpectedDataDir() = %q, want %q", got, want)
	}
	// Neither a developer machine nor a GitHub-hosted runner: clear the runner
	// variables too, so the case holds on CI as well (first CI run, 2026-12-25).
	t.Setenv("LOCALAPPDATA", "")
	t.Setenv("GITHUB_ACTIONS", "")
	if got := ExpectedDataDir(); got != "" {
		t.Fatalf("ExpectedDataDir() without LOCALAPPDATA = %q, want empty", got)
	}
}

func TestLoopbackOnlyRefusesANameThatResolvesElsewhere(t *testing.T) {
	ctx := context.Background()
	resolver := func(answer []string, err error) LookupFunc {
		return func(context.Context, string) ([]string, error) { return answer, err }
	}
	for _, tc := range []struct {
		name    string
		host    string
		resolve LookupFunc
		ok      bool
	}{
		{"localhost to IPv4 loopback", "localhost", resolver([]string{"127.0.0.1"}, nil), true},
		{"localhost to both loopbacks", "localhost", resolver([]string{"::1", "127.0.0.1"}, nil), true},
		{"hosts file points localhost away", "localhost", resolver([]string{"10.0.0.5"}, nil), false},
		{"one address of several is remote", "localhost", resolver([]string{"127.0.0.1", "192.0.2.7"}, nil), false},
		{"no addresses", "localhost", resolver(nil, nil), false},
		{"resolver error", "localhost", resolver(nil, errors.New("dns down")), false},
		{"garbage answer", "localhost", resolver([]string{"not-an-ip"}, nil), false},
		{"loopback literal is not resolved", "127.0.0.1", resolver([]string{"10.0.0.5"}, nil), true},
		{"remote literal", "10.0.0.5", resolver([]string{"127.0.0.1"}, nil), false},
	} {
		addrs, err := LoopbackOnly(tc.resolve)(ctx, tc.host)
		if (err == nil) != tc.ok {
			t.Errorf("%s: LoopbackOnly = %v, %v; want ok=%v", tc.name, addrs, err, tc.ok)
		}
		if err != nil && !errors.Is(err, ErrRefused) {
			t.Errorf("%s: error %v is not ErrRefused", tc.name, err)
		}
	}
}

func TestExpectedDataDirOnAGitHubRunner(t *testing.T) {
	runner := func(env map[string]string) string {
		for _, k := range []string{"LOCALAPPDATA", "GITHUB_ACTIONS", "RUNNER_ENVIRONMENT", "RUNNER_TEMP"} {
			t.Setenv(k, env[k])
		}
		t.Setenv("ACUBE_PG_DATA", "/somewhere/else") // always ignored
		return ExpectedDataDir()
	}
	hosted := map[string]string{"GITHUB_ACTIONS": "true", "RUNNER_ENVIRONMENT": "github-hosted", "RUNNER_TEMP": "/home/runner/work/_temp"}
	if got, want := runner(hosted), "/home/runner/work/_temp/acube-hrms/pgdata19"; got != want {
		t.Fatalf("ExpectedDataDir() on a hosted runner = %q, want %q", got, want)
	}
	for name, change := range map[string][2]string{
		// A developer machine that sets the runner variables must not choose the path.
		"caller-chosen RUNNER_TEMP": {"RUNNER_TEMP", "/var/lib/postgresql"},
		"trailing slash variant":    {"RUNNER_TEMP", "/home/runner/work/_temp/"},
		"self-hosted runner":        {"RUNNER_ENVIRONMENT", "self-hosted"},
		"no runner environment":     {"RUNNER_ENVIRONMENT", ""},
		"GITHUB_ACTIONS=1":          {"GITHUB_ACTIONS", "1"},
		"not on Actions":            {"GITHUB_ACTIONS", ""},
	} {
		env := map[string]string{}
		for k, v := range hosted {
			env[k] = v
		}
		env[change[0]] = change[1]
		if got := runner(env); got != "" {
			t.Errorf("%s: ExpectedDataDir() = %q, want empty (refuse)", name, got)
		}
	}
}

func TestLocalAppDataWinsOverRunnerVariables(t *testing.T) {
	t.Setenv("LOCALAPPDATA", `C:\Users\dev\AppData\Local`)
	t.Setenv("GITHUB_ACTIONS", "true")
	t.Setenv("RUNNER_TEMP", "/tmp/r")
	if got, want := ExpectedDataDir(), `C:\Users\dev\AppData\Local/acube-hrms/pgdata19`; got != want {
		t.Fatalf("ExpectedDataDir() = %q, want %q", got, want)
	}
}
