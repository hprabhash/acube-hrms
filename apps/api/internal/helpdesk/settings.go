package helpdesk

import (
	"context"
	"errors"
	"strconv"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// defaultSource names where the defaults come from: provisional, until the owner decides. The
// values themselves are held once, in app.helpdesk_policy (urgent 4, high 8, normal 24 and low 72
// hours; reopen within 7 days; due soon at 85%).
const defaultSource = "Provisional default (BR-HELP-001, owner directive 2026-12-13)"

const codeSettings = "organization.settings.manage"

func readSettings(ctx context.Context, tx db.Tx, b db.Binding) (api.HelpdeskSettings, error) {
	var out api.HelpdeskSettings
	p, err := loadPolicy(ctx, tx, b.TenantID)
	if err != nil {
		return out, err
	}
	out.Targets = api.HelpdeskTargets{Urgent: p.hours["urgent"], High: p.hours["high"], Normal: p.hours["normal"], Low: p.hours["low"]}
	out.ReopenDays, out.DueSoonPercent = p.reopenDays, p.dueSoon
	out.IsDefault = p.version == 0
	out.Source = "Company setting"
	if out.IsDefault {
		out.Source = defaultSource
	}
	out.Version = etag(p.version)
	return out, nil
}

// GetHelpdeskSettings answers holders of organization.settings.manage and the queues' handlers.
func (h *Handlers) GetHelpdeskSettings(ctx context.Context, _ api.GetHelpdeskSettingsRequestObject) (api.GetHelpdeskSettingsResponseObject, error) {
	var out api.HelpdeskSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		ok, err := db.HasPermission(ctx, tx, codeSettings)
		if err != nil {
			return err
		}
		if !ok {
			qs, err := queues(ctx, tx)
			if err != nil {
				return err
			}
			if len(qs) == 0 {
				return module.Refuse(httpx.Forbidden())
			}
		}
		out, err = readSettings(ctx, tx, b)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetHelpdeskSettings200JSONResponse{Body: out, Headers: api.GetHelpdeskSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// checkSettings answers 422 on the first field in error.
func checkSettings(in api.HelpdeskSettingsInput) error {
	t := in.Targets
	for _, c := range []struct {
		pointer   string
		v, lo, hi int
	}{{"/targets/urgent", t.Urgent, 1, 720}, {"/targets/high", t.High, 1, 720}, {"/targets/normal", t.Normal, 1, 720},
		{"/targets/low", t.Low, 1, 720}, {"/reopenDays", in.ReopenDays, 1, 90}, {"/dueSoonPercent", in.DueSoonPercent, 1, 100}} {
		if c.v < c.lo || c.v > c.hi {
			return module.Invalid(c.pointer, "range", "Choose from "+strconv.Itoa(c.lo)+" to "+strconv.Itoa(c.hi)+".")
		}
	}
	return nil
}

// UpdateHelpdeskSettings is for all-branch holders of organization.settings.manage.
func (h *Handlers) UpdateHelpdeskSettings(ctx context.Context, req api.UpdateHelpdeskSettingsRequestObject) (api.UpdateHelpdeskSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("helpdesk: no body")
	}
	in := *req.Body
	var out api.HelpdeskSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeSettings).Scan(&all); err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		want, err := parseVersion(req.Params.IfMatch, true)
		if err != nil {
			return err
		}
		var version int
		err = tx.QueryRow(ctx, `SELECT version FROM helpdesk_settings FOR NO KEY UPDATE`).Scan(&version)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if version != want {
			return module.Refuse(httpx.StaleVersion())
		}
		if err := checkSettings(in); err != nil {
			return err
		}
		t := in.Targets
		if _, err := tx.Exec(ctx, `INSERT INTO helpdesk_settings (tenant_id, urgent_hours, high_hours, normal_hours, low_hours, reopen_days, due_soon_percent)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (tenant_id) DO UPDATE SET urgent_hours = EXCLUDED.urgent_hours, high_hours = EXCLUDED.high_hours, normal_hours = EXCLUDED.normal_hours,
			  low_hours = EXCLUDED.low_hours, reopen_days = EXCLUDED.reopen_days, due_soon_percent = EXCLUDED.due_soon_percent`,
			b.TenantID, t.Urgent, t.High, t.Normal, t.Low, in.ReopenDays, in.DueSoonPercent); err != nil {
			return err
		}
		if out, err = readSettings(ctx, tx, b); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "helpdesk.settings_updated", "helpdesk_settings", "", httpx.RequestIDFrom(ctx))
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateHelpdeskSettings200JSONResponse{Body: out, Headers: api.UpdateHelpdeskSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}
