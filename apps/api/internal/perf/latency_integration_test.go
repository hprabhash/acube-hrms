//go:build integration

// Package perf_test measures backend processing time for the API's read endpoints (the
// owner's refinement brief of 2026-12-25, Phase 6: simple reads p95 under 75 ms).
//
// It is a measurement, not a gate: it runs only with ACUBE_PERF=1 and writes a report
// (ACUBE_PERF_OUT, default perf-latency.md in the package directory). Requests go through
// the real handler stack in process (httptest), against the demo seed on the local test
// cluster, so the numbers are backend processing plus database time with no network or
// browser; the report states the machine it ran on. The rate limiter stays on with its
// configured limits; this throwaway test database's counters are reset before each
// endpoint, so every endpoint starts with a fresh allowance. A 429 is counted, never retried.
package perf_test

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"regexp"
	"runtime"
	"slices"
	"sort"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// tracer counts the statements every pool runs and, while on, times each one by its SQL text.
type tracer struct {
	mu    sync.Mutex
	n     int
	on    bool
	stats map[string]*stmt
}

type stmt struct {
	n     int
	total time.Duration
}

type traceKey struct{}

type traceStart struct {
	sql string
	at  time.Time
}

func (tr *tracer) TraceQueryStart(ctx context.Context, _ *pgx.Conn, d pgx.TraceQueryStartData) context.Context {
	return context.WithValue(ctx, traceKey{}, traceStart{d.SQL, time.Now()})
}

func (tr *tracer) TraceQueryEnd(ctx context.Context, _ *pgx.Conn, _ pgx.TraceQueryEndData) {
	st, _ := ctx.Value(traceKey{}).(traceStart)
	d := time.Since(st.at)
	tr.mu.Lock()
	defer tr.mu.Unlock()
	tr.n++
	if !tr.on {
		return
	}
	k := strings.Join(strings.Fields(st.sql), " ")
	if len(k) > 160 {
		k = k[:160]
	}
	x := tr.stats[k]
	if x == nil {
		x = &stmt{}
		tr.stats[k] = x
	}
	x.n++
	x.total += d
}

func (tr *tracer) count() int { tr.mu.Lock(); defer tr.mu.Unlock(); return tr.n }

type result struct {
	path           string
	status         int
	n              int
	p50, p95, p99  time.Duration
	max            time.Duration
	bytes          int
	statusNote     string
	nonOK, limited int
	queries        float64
}

func pct(d []time.Duration, p float64) time.Duration {
	if len(d) == 0 {
		return 0
	}
	i := int(float64(len(d)-1) * p)
	return d[i]
}

func ms(d time.Duration) string { return fmt.Sprintf("%.1f", float64(d.Microseconds())/1000) }

// readPaths are the parameterless GET operations of the contract, minus downloads,
// the platform zone and the Google redirect endpoints.
func readPaths(t *testing.T) []string {
	raw, err := os.ReadFile("../contract/openapi.json")
	if err != nil {
		t.Fatal(err)
	}
	var doc struct {
		Paths map[string]map[string]json.RawMessage `json:"paths"`
	}
	if err := json.Unmarshal(raw, &doc); err != nil {
		t.Fatal(err)
	}
	var out []string
	for p, ops := range doc.Paths {
		if _, ok := ops["get"]; !ok || strings.Contains(p, "{") || strings.HasPrefix(p, "/platform") || strings.HasPrefix(p, "/auth/oidc") {
			continue
		}
		lp := strings.ToLower(p)
		if strings.Contains(lp, "export") || strings.Contains(lp, "download") || strings.HasSuffix(lp, "/statement") {
			continue
		}
		out = append(out, p)
	}
	sort.Strings(out)
	return out
}

// query gives the few endpoints that need a parameter a valid one.
var query = map[string]string{
	"/me/team-away":       "?from=2026-12-21&to=2026-12-27",
	"/me/leave/day-count": "",
}

func TestReadLatency(t *testing.T) {
	if os.Getenv("ACUBE_PERF") != "1" {
		t.Skip("measurement only: set ACUBE_PERF=1")
	}
	iters := 40
	tr := &tracer{stats: map[string]*stmt{}}
	testdb.Tracer = tr
	t.Cleanup(func() { testdb.Tracer = nil })
	// ACUBE_PERF_TRACE names a file for each endpoint's statements on one request, by total time.
	traceOut := os.Getenv("ACUBE_PERF_TRACE")
	var trace strings.Builder
	e := apitest.New(t)
	apitest.SeedDemo(e)
	// ACUBE_PERF_ANALYZE=1 gathers planner statistics after seeding, as a running database has them.
	// Without it the fresh copy has none until autovacuum analyses a table (after 50 changes), which
	// can happen part-way through a run and change its plans (performance follow-up 3).
	analyzed := os.Getenv("ACUBE_PERF_ANALYZE") == "1"
	if analyzed {
		e.Exec(`ANALYZE`)
	}
	s := e.SignIn("asha@tenant-a.example")

	var rs []result
	only := regexp.MustCompile(os.Getenv("ACUBE_PERF_ONLY")) // empty matches every endpoint
	for _, p := range readPaths(t) {
		if !only.MatchString(p) {
			continue
		}
		url := "/api/v1" + p + query[p]
		e.Exec(`DELETE FROM app.rate_limit_counters`)
		// Warm up: the first request pays for connection setup and plan caching.
		w := e.Do(http.MethodGet, url, s, nil)
		r := result{path: p, status: w.Code, bytes: w.Body.Len()}
		if w.Code != 200 {
			r.statusNote = strings.TrimSpace(firstLine(w.Body.String()))
			rs = append(rs, r)
			continue
		}
		if traceOut != "" {
			tr.mu.Lock()
			tr.on, tr.stats = true, map[string]*stmt{}
			tr.mu.Unlock()
			e.Do(http.MethodGet, url, s, nil)
			tr.mu.Lock()
			tr.on = false
			type line struct {
				sql string
				*stmt
			}
			var ls []line
			var sum time.Duration
			calls := 0
			for k, v := range tr.stats {
				ls = append(ls, line{k, v})
				sum += v.total
				calls += v.n
			}
			tr.mu.Unlock()
			sort.Slice(ls, func(i, j int) bool { return ls[i].total > ls[j].total })
			fmt.Fprintf(&trace, "## %s: %d statements, %s ms in them\n\n", p, calls, ms(sum))
			for i, l := range ls {
				if i == 15 {
					break
				}
				fmt.Fprintf(&trace, "- %d x, %s ms: `%s`\n", l.n, ms(l.total), strings.ReplaceAll(l.sql, "`", "'"))
			}
			trace.WriteString("\n")
		}
		var ds []time.Duration
		q0 := tr.count()
		for range iters {
			start := time.Now()
			w := e.Do(http.MethodGet, url, s, nil)
			d := time.Since(start)
			switch {
			case w.Code == 429:
				r.limited++
			case w.Code != 200:
				r.nonOK++
			default:
				ds = append(ds, d)
			}
		}
		r.queries = float64(tr.count()-q0) / float64(iters)
		slices.Sort(ds)
		r.n = len(ds)
		r.p50, r.p95, r.p99 = pct(ds, .50), pct(ds, .95), pct(ds, .99)
		if len(ds) > 0 {
			r.max = ds[len(ds)-1]
		}
		rs = append(rs, r)
	}

	var ms0 runtime.MemStats
	runtime.ReadMemStats(&ms0)

	var b strings.Builder
	fmt.Fprintf(&b, "# Backend read latency (in process)\n\n")
	fmt.Fprintf(&b, "- Run: %s, %s/%s, Go %s, %d CPUs, GOMAXPROCS %d.\n", time.Now().Format("2006-01-02 15:04 MST"), runtime.GOOS, runtime.GOARCH, runtime.Version(), runtime.NumCPU(), runtime.GOMAXPROCS(0))
	fmt.Fprintf(&b, "- Data: the demo seed (apitest.SeedDemo); signed in as the demo administrator; planner statistics gathered after seeding: %v.\n", analyzed)
	fmt.Fprintf(&b, "- Method: one warm-up, then %d sequential requests per endpoint through the full handler stack (httptest; no network, no browser).\n", iters)
	fmt.Fprintf(&b, "- Go runtime at the end: %d goroutines, heap in use %.1f MB, %d GC cycles.\n\n", runtime.NumGoroutine(), float64(ms0.HeapInuse)/1e6, ms0.NumGC)

	ok := []result{}
	other := []result{}
	for _, r := range rs {
		if r.status == 200 && r.n > 0 {
			ok = append(ok, r)
		} else {
			other = append(other, r)
		}
	}
	sort.Slice(ok, func(i, j int) bool { return ok[i].p95 > ok[j].p95 })
	var all []time.Duration
	over := 0
	for _, r := range ok {
		all = append(all, r.p95)
		if r.p95 > 75*time.Millisecond {
			over++
		}
	}
	slices.Sort(all)
	fmt.Fprintf(&b, "**Summary:** %d endpoints measured; median of their p95s %s ms; %d over the 75 ms target.\n\n", len(ok), ms(pct(all, .5)), over)
	fmt.Fprintf(&b, "| Endpoint | p50 ms | p95 ms | p99 ms | max ms | bytes | 429s | other non-200 | statements per request |\n| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |\n")
	for _, r := range ok {
		fmt.Fprintf(&b, "| `%s` | %s | %s | %s | %s | %d | %d | %d | %.1f |\n", r.path, ms(r.p50), ms(r.p95), ms(r.p99), ms(r.max), r.bytes, r.limited, r.nonOK, r.queries)
	}
	fmt.Fprintf(&b, "\n## Not measured (no 200 on the warm-up request)\n\n| Endpoint | Status | Reason |\n| --- | ---: | --- |\n")
	for _, r := range other {
		fmt.Fprintf(&b, "| `%s` | %d | %s |\n", r.path, r.status, strings.ReplaceAll(r.statusNote, "|", "/"))
	}
	out := os.Getenv("ACUBE_PERF_OUT")
	if out == "" {
		out = "perf-latency.md"
	}
	if err := os.WriteFile(out, []byte(b.String()), 0o644); err != nil {
		t.Fatal(err)
	}
	if traceOut != "" {
		if err := os.WriteFile(traceOut, []byte(trace.String()), 0o644); err != nil {
			t.Fatal(err)
		}
	}
	t.Logf("wrote %s: %d measured, %d over 75 ms", out, len(ok), over)
}

func firstLine(s string) string {
	if i := strings.IndexByte(s, '\n'); i >= 0 {
		s = s[:i]
	}
	if len(s) > 140 {
		s = s[:140]
	}
	return s
}
