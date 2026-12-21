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
	// Z-27e: the letters' wording, with the built-in wording for the form.
	out.DefaultRelievingLetter, out.DefaultServiceCertificate = DefaultRelievingLetter, DefaultServiceCertificate
	if out.RelievingLetter, out.ServiceCertificate, err = letterWording(ctx, tx); err != nil {
		return out, err
	}
	// Z-27f: how long a former employee's read-only access lasts.
	if out.FormerAccessMonths, err = formerAccessMonths(ctx, tx); err != nil {
		return out, err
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
		// Z-27e: a letter given replaces the wording ("" returns to the built-in one); absent keeps it.
		relieving, service, err := letterWording(ctx, tx)
		if err != nil {
			return err
		}
		for _, l := range []struct {
			pointer string
			in      *string
			to      **string
		}{{"/relievingLetter", in.RelievingLetter, &relieving}, {"/serviceCertificate", in.ServiceCertificate, &service}} {
			switch {
			case l.in == nil:
			case *l.in == "":
				*l.to = nil
			default:
				text, msg := normalizeLetter(*l.in)
				if msg != "" {
					return module.Invalid(l.pointer, "letter", msg)
				}
				*l.to = &text
			}
		}
		// Z-27f: the months of former-employee access; absent keeps the saved value (null: the default).
		var months *int
		if err := tx.QueryRow(ctx, `SELECT former_access_months FROM exit_settings`).Scan(&months); err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return err
		}
		if in.FormerAccessMonths != nil {
			if *in.FormerAccessMonths < 1 || *in.FormerAccessMonths > 24 {
				return module.Invalid("/formerAccessMonths", "range", "Choose from 1 to 24 months.")
			}
			months = in.FormerAccessMonths
		}
		if _, err := tx.Exec(ctx, `INSERT INTO exit_settings (tenant_id, notice_days_probation, notice_days_confirmed, notice_recovery_types,
			  relieving_letter, service_certificate, former_access_months)
			VALUES ($1, $2, $3, $4, $5, $6, $7)
			ON CONFLICT (tenant_id) DO UPDATE SET notice_days_probation = EXCLUDED.notice_days_probation,
			  notice_days_confirmed = EXCLUDED.notice_days_confirmed, notice_recovery_types = EXCLUDED.notice_recovery_types,
			  relieving_letter = EXCLUDED.relieving_letter, service_certificate = EXCLUDED.service_certificate,
			  former_access_months = EXCLUDED.former_access_months`,
			b.TenantID, in.NoticeDaysProbation, in.NoticeDaysConfirmed, types, relieving, service, months); err != nil {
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
