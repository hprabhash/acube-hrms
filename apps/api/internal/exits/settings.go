package exits

import (
	"context"
	"errors"
	"slices"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func readSettings(ctx context.Context, tx db.Tx) (api.ExitSettings, error) {
	rl, err := loadRules(ctx, tx)
	if err != nil {
		return api.ExitSettings{}, err
	}
	out := api.ExitSettings{NoticeDaysProbation: rl.probation, NoticeDaysConfirmed: rl.confirmed,
		NoticeRecoveryTypes: []api.ExitSeparationType{}, IsDefault: rl.version == 0, Source: rl.confirmedSrc, Version: etag(rl.version)}
	for _, t := range rl.recovery {
		out.NoticeRecoveryTypes = append(out.NoticeRecoveryTypes, api.ExitSeparationType(t))
	}
	return out, nil
}

// GetExitSettings answers exit managers of any branch.
func (h *Handlers) GetExitSettings(ctx context.Context, _ api.GetExitSettingsRequestObject) (api.GetExitSettingsResponseObject, error) {
	var out api.ExitSettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, codeManage); err != nil {
			return err
		}
		var err error
		out, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetExitSettings200JSONResponse{Body: out, Headers: api.GetExitSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// UpdateExitSettings is for all-branch exit managers.
func (h *Handlers) UpdateExitSettings(ctx context.Context, req api.UpdateExitSettingsRequestObject) (api.UpdateExitSettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("exits: no body")
	}
	in := *req.Body
	var out api.ExitSettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeManage).Scan(&all); err != nil {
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
		err = tx.QueryRow(ctx, `SELECT version FROM exit_settings FOR NO KEY UPDATE`).Scan(&version)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if version != want {
			return module.Refuse(httpx.StaleVersion())
		}
		if in.NoticeDaysProbation < 0 || in.NoticeDaysProbation > 365 {
			return module.Invalid("/noticeDaysProbation", "range", "Choose from 0 to 365 days.")
		}
		if in.NoticeDaysConfirmed < 0 || in.NoticeDaysConfirmed > 365 {
			return module.Invalid("/noticeDaysConfirmed", "range", "Choose from 0 to 365 days.")
		}
		types := []string{}
		for _, t := range in.NoticeRecoveryTypes {
			if !slices.Contains(separationTypes, string(t)) || slices.Contains(types, string(t)) {
				return module.Invalid("/noticeRecoveryTypes", "invalid", "Choose separation types, each once.")
			}
			types = append(types, string(t))
		}
		if _, err := tx.Exec(ctx, `INSERT INTO exit_settings (tenant_id, notice_days_probation, notice_days_confirmed, notice_recovery_types)
			VALUES ($1, $2, $3, $4)
			ON CONFLICT (tenant_id) DO UPDATE SET notice_days_probation = EXCLUDED.notice_days_probation,
			  notice_days_confirmed = EXCLUDED.notice_days_confirmed, notice_recovery_types = EXCLUDED.notice_recovery_types`,
			b.TenantID, in.NoticeDaysProbation, in.NoticeDaysConfirmed, types); err != nil {
			return err
		}
		if out, err = readSettings(ctx, tx); err != nil {
			return err
		}
		return db.RecordAudit(ctx, tx, b, "exit.settings_updated", "exit_settings", "", httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateExitSettings200JSONResponse{Body: out, Headers: api.UpdateExitSettings200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}
