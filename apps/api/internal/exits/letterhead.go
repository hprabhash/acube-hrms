package exits

import (
	"context"
	"errors"

	"github.com/jackc/pgx/v5"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// letterWording reads the company's relieving letter and service certificate wording; nil for the
// built-in one (Z-27e).
func letterWording(ctx context.Context, tx db.Tx) (relieving, service *string, err error) {
	err = tx.QueryRow(ctx, `SELECT relieving_letter, service_certificate FROM exit_settings`).Scan(&relieving, &service)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil, nil
	}
	return relieving, service, err
}

// letterhead is the company's wording for the letter and its letterhead images (Z-27e).
func (h *Handlers) letterhead(ctx context.Context, tx db.Tx, letter api.ExitLetter, legal legaldetails.Details) (letterhead, error) {
	var lh letterhead
	relieving, service, err := letterWording(ctx, tx)
	if err != nil {
		return lh, err
	}
	w := relieving
	if letter == api.ServiceCertificate {
		w = service
	}
	if w != nil {
		lh.wording = *w
	}
	if lh.logo, err = legaldetails.Image(ctx, tx, h.Store, legal.LogoFileID); err != nil {
		return lh, err
	}
	lh.signature, err = legaldetails.Image(ctx, tx, h.Store, legal.SignatureFileID)
	return lh, err
}
