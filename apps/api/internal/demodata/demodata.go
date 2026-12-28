// Package demodata fills a demo company with fictional data (owner decision D-86; IMP-415).
//
// The data goes through the API's own operations, in this process, as the company's demo users: one
// a standard role, all with the password the platform administrator typed. So every record obeys the
// product's rules, approvals and audit, and every figure comes from its engines; nothing is written
// to the tables behind them. The platform's functions (migration 00291) only start the load, make
// the users and keep its progress and answers.
//
// A load that failed, or that the server's restart interrupted, is started again the same way: the
// calls already answered are not sent twice (client.go), so it goes on where it stopped.
package demodata

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"log/slog"
	"net/http"
	"runtime/debug"
	"sync"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// Store is the load's part of the platform's functions; *db.Platform implements it.
type Store interface {
	DemoDataUser(ctx context.Context, run, email, name, roleKey, passwordHash string) (string, error)
	DemoDataLink(ctx context.Context, run, userID, employeeID string) error
	DemoDataProgress(ctx context.Context, run string, done int) error
	DemoDataAlive(ctx context.Context, run string) error
	DemoDataRemember(ctx context.Context, run, key string, answer json.RawMessage) error
	DemoDataAnswers(ctx context.Context, run string) (map[string]json.RawMessage, error)
	DemoDataFinish(ctx context.Context, run, problem string) error
}

// Step is one part of the load, as the platform's progress view names it.
type Step struct{ Key, Title string }

// step is its parts in order; each may use what the ones before it made.
type step struct {
	Step
	parts []func(*run)
}

var steps = []step{
	{Step{"company", "Company, roles and settings"}, []func(*run){branches, roles, companySettings, holidays, leaveRules, payRules, otherRules}},
	{Step{"people", "People and their records"}, []func(*run){people, peopleRecords, documents, ownRecords}},
	{Step{"attendance", "Shifts and attendance"}, []func(*run){shifts, devicePunches, attendanceRequests}},
	{Step{"projects", "Clients, projects and timesheets"}, []func(*run){projects, timesheets}},
	{Step{"leave", "Leave, work from home and comp off"}, []func(*run){leave, leaveYear}},
	{Step{"payroll", "Salaries, claims, loans and payroll"}, []func(*run){salaries, declarations, claimsAndLoans, payrollRuns, payrollAfter}},
	{Step{"assets", "Assets, licences and accessories"}, []func(*run){assets, accessories, assetRequests}},
	{Step{"helpdesk", "Help desk"}, []func(*run){tickets}},
	{Step{"communication", "Announcements and policies"}, []func(*run){announcements, policies}},
	{Step{"performance", "Appraisals, recruitment and joiners"}, []func(*run){appraisals, joiners}},
	{Step{"exits", "Exits and settlements"}, []func(*run){exits, settlement}},
	{Step{"reports", "Reports, exports and administration"}, []func(*run){reports, administration}},
}

// Steps are the load's steps in order.
func Steps() []Step {
	out := make([]Step, len(steps))
	for i, s := range steps {
		out[i] = s.Step
	}
	return out
}

// User is a demo user: one a standard role.
type User struct {
	Email, DisplayName, RoleKey, RoleName string
	SetsUpTwoStep                         bool
}

// Users are the demo users of the company with that address name.
func Users(slug string) []User {
	out := make([]User, len(cast))
	for i, c := range cast {
		out[i] = User{Email: c.email(slug), DisplayName: c.first + " " + c.last, RoleKey: c.role, RoleName: c.roleName, SetsUpTwoStep: c.twoStep}
	}
	return out
}

// aliveEvery is how often a load shows a sign of life; after two minutes without one it counts as
// interrupted (00291).
var aliveEvery = 20 * time.Second

// Loader runs loads in the background.
type Loader struct {
	// H is the whole API, storage and device paths included, without the per-session rate limits,
	// which guard against outside callers.
	H      http.Handler
	Origin string // the public origin the API requires
	Store  Store
	Log    *slog.Logger

	mu     sync.Mutex
	closed bool
	cancel []context.CancelFunc
	wg     sync.WaitGroup
}

// Start runs a started load in the background. The password stays in memory until it ends.
func (l *Loader) Start(s db.DemoDataStart, password, passwordHash string) error {
	l.mu.Lock()
	defer l.mu.Unlock()
	if l.closed {
		return errors.New("demodata: the server is stopping")
	}
	ctx, cancel := context.WithCancel(context.Background())
	l.cancel = append(l.cancel, cancel)
	l.wg.Add(1)
	go func() {
		defer l.wg.Done()
		defer cancel()
		l.load(ctx, s, password, passwordHash)
	}()
	return nil
}

// Close stops the running loads and waits for them; each may be started again.
func (l *Loader) Close() {
	l.mu.Lock()
	l.closed = true
	for _, c := range l.cancel {
		c()
	}
	l.mu.Unlock()
	l.wg.Wait()
}

func (l *Loader) load(ctx context.Context, s db.DemoDataStart, password, passwordHash string) {
	log := l.Log.With("demo_company", s.Slug)
	ctx, stopLoad := context.WithCancel(ctx)
	defer stopLoad()
	go func() {
		t := time.NewTicker(aliveEvery)
		defer t.Stop()
		for {
			select {
			case <-ctx.Done():
				return
			case <-t.C:
				err := l.Store.DemoDataAlive(ctx, s.Run)
				if db.SQLState(err) == db.StateNotPermitted {
					// Another start took over, or the company was suspended: this load must not go on.
					log.WarnContext(ctx, "demo data: the load is no longer this one's")
					stopLoad()
					return
				}
				if err != nil && ctx.Err() == nil {
					log.WarnContext(ctx, "demo data: sign of life not recorded", "error_type", fmt.Sprintf("%T", err))
				}
			}
		}
	}()
	began := time.Now()
	problem := l.steps(ctx, s, password, passwordHash, log)
	if ctx.Err() != nil {
		problem = "The load was stopped, by the server or because the company was suspended. Start it again to go on."
	}
	end, cancel := context.WithTimeout(context.WithoutCancel(ctx), 10*time.Second)
	defer cancel()
	if err := l.Store.DemoDataFinish(end, s.Run, problem); err != nil {
		log.ErrorContext(end, "demo data: end not recorded", "error_type", fmt.Sprintf("%T", err))
	}
	log.InfoContext(end, "demo data: ended", "loaded", problem == "", "seconds", int(time.Since(began).Seconds()))
}

// steps runs every step and says where it stopped, or "".
func (l *Loader) steps(ctx context.Context, s db.DemoDataStart, password, passwordHash string, log *slog.Logger) (problem string) {
	answers, err := l.Store.DemoDataAnswers(ctx, s.Run)
	if err != nil {
		log.ErrorContext(ctx, "demo data: answers not read", "error_type", fmt.Sprintf("%T", err))
		return "The load could not be started. Start it again."
	}
	r := &run{ctx: ctx, l: l, id: s.Run, slug: s.Slug, today: s.Anchor, password: password, answers: answers, asked: map[string]int{},
		users: map[string]*user{}, ids: map[string]string{}}
	at := "Users"
	defer func() {
		p := recover()
		if p == nil {
			return
		}
		var st stop
		if e, ok := p.(error); ok && errors.As(e, &st) {
			problem = at + ": " + st.Error()
			log.ErrorContext(ctx, "demo data: stopped", "problem", problem)
			return
		}
		log.ErrorContext(ctx, "demo data: panic", "error_type", fmt.Sprintf("%T", p), "stack", string(debug.Stack()))
		problem = at + ": an unexpected error"
	}()
	r.makeUsers(passwordHash)
	if _, ok := r.answers["keep "+enableAgain]; ok {
		r.enable("imran")
	}
	for i, st := range steps {
		at = st.Title
		t := time.Now()
		for _, part := range st.parts {
			part(r)
		}
		if err := l.Store.DemoDataProgress(ctx, s.Run, i+1); err != nil {
			panic(stop{"progress not recorded"})
		}
		log.InfoContext(ctx, "demo data: step done", "step", st.Key, "seconds", int(time.Since(t).Seconds()))
	}
	return ""
}
