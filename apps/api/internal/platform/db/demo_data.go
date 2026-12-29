package db

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5"
)

// The demo data load of a demo company (D-86; migration 00291): the platform starts it with its
// session; the load itself holds a credential of its own (run), so it goes on after the request.

// DemoDataState is the load as the platform sees it.
type DemoDataState struct {
	Demo                  bool
	Slug, Status          string // none, running, interrupted, failed or loaded
	StepsDone, StepsTotal int
	Problem               *string
	StartedAt, FinishedAt *time.Time
}

// DemoData reads a company's load, or nil when there is no such company.
func (p *Platform) DemoData(ctx context.Context, token, tenantID string) (*DemoDataState, error) {
	var s DemoDataState
	err := p.pool.QueryRow(ctx, `SELECT demo, slug, status, steps_done, steps_total, problem, started_at, finished_at FROM app.platform_demo_data($1, $2::uuid)`, token, tenantID).
		Scan(&s.Demo, &s.Slug, &s.Status, &s.StepsDone, &s.StepsTotal, &s.Problem, &s.StartedAt, &s.FinishedAt)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, fmt.Errorf("db: platform demo data: %w", err)
	}
	return &s, nil
}

// DemoDataStart is a start's outcome: started with the credential, the company's address name and
// the day the load counts from; or not_demo, suspended, running or loaded.
type DemoDataStart struct {
	Outcome, Run, Slug string
	Anchor             time.Time
}

// StartDemoData starts, or starts again, a company's load; ACB04 when refused or absent.
func (p *Platform) StartDemoData(ctx context.Context, token, tenantID string, steps int) (DemoDataStart, error) {
	var (
		s         DemoDataStart
		run, slug *string
		anchor    *time.Time
	)
	err := p.pool.QueryRow(ctx, `SELECT outcome, run_token, slug, anchor_date FROM app.platform_start_demo_data($1, $2::uuid, $3)`, token, tenantID, steps).
		Scan(&s.Outcome, &run, &slug, &anchor)
	if err != nil {
		return s, fmt.Errorf("db: start demo data: %w", err)
	}
	if run != nil && slug != nil && anchor != nil {
		s.Run, s.Slug, s.Anchor = *run, *slug, *anchor
	}
	return s, nil
}

// DemoDataUser makes a demo user with a standard role, or sets the password of one it made.
func (p *Platform) DemoDataUser(ctx context.Context, run, email, name, roleKey, passwordHash string) (string, error) {
	var id string
	if err := p.pool.QueryRow(ctx, `SELECT app.demo_data_user($1, $2, $3, $4, $5)::text`, run, email, name, roleKey, passwordHash).Scan(&id); err != nil {
		return "", fmt.Errorf("db: demo data user: %w", err)
	}
	return id, nil
}

// DemoDataLink links a demo user to its employee record.
func (p *Platform) DemoDataLink(ctx context.Context, run, userID, employeeID string) error {
	return p.demoExec(ctx, "link", `SELECT app.demo_data_link($1, $2::uuid, $3::uuid)`, run, userID, employeeID)
}

// DemoDataProgress records the steps done.
func (p *Platform) DemoDataProgress(ctx context.Context, run string, done int) error {
	return p.demoExec(ctx, "progress", `SELECT app.demo_data_progress($1, $2)`, run, done)
}

// DemoDataAlive records a sign of life only.
func (p *Platform) DemoDataAlive(ctx context.Context, run string) error {
	return p.demoExec(ctx, "alive", `SELECT app.demo_data_progress($1, NULL)`, run)
}

// DemoDataRemember keeps an answer, so a load started again does not ask twice.
func (p *Platform) DemoDataRemember(ctx context.Context, run, key string, answer json.RawMessage) error {
	return p.demoExec(ctx, "remember", `SELECT app.demo_data_remember($1, $2, $3)`, run, key, answer)
}

// DemoDataFinish ends the load: loaded, or with its problem.
func (p *Platform) DemoDataFinish(ctx context.Context, run, problem string) error {
	return p.demoExec(ctx, "finish", `SELECT app.demo_data_finish($1, $2)`, run, problem)
}

// DemoDataAnswers reads the answers kept.
func (p *Platform) DemoDataAnswers(ctx context.Context, run string) (map[string]json.RawMessage, error) {
	rows, err := p.pool.Query(ctx, `SELECT call_key, answer FROM app.demo_data_answers($1)`, run)
	if err != nil {
		return nil, fmt.Errorf("db: demo data answers: %w", err)
	}
	out := map[string]json.RawMessage{}
	var (
		k string
		v json.RawMessage
	)
	if _, err := pgx.ForEachRow(rows, []any{&k, &v}, func() error {
		out[k] = append(json.RawMessage(nil), v...)
		return nil
	}); err != nil {
		return nil, fmt.Errorf("db: demo data answers: %w", err)
	}
	return out, nil
}

func (p *Platform) demoExec(ctx context.Context, what, sql string, args ...any) error {
	if _, err := p.pool.Exec(ctx, sql, args...); err != nil {
		return fmt.Errorf("db: demo data %s: %w", what, err)
	}
	return nil
}
