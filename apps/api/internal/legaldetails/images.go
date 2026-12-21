package legaldetails

// The letterhead images (Z-27e; owner decision D-14 (4)): the company logo and the signatory's
// signature, read from storage for a letter or a statement. A missing or unreadable image is logged and
// left out (the document is still issued, as before the images existed); only a database error fails.

import (
	"context"
	"io"
	"log/slog"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// maxImageBytes is the letterhead_image upload limit (files.Policies).
const maxImageBytes = 1 << 20

// Image reads a letterhead image by its file id; nil when none is set or it cannot be drawn.
func Image(ctx context.Context, tx db.Tx, store storage.Storage, id *string) (*pdf.Image, error) {
	if id == nil || store == nil {
		return nil, nil
	}
	var raw *string
	// The key of an image that is, or was in a recorded version, the company's (migration 00151).
	if err := tx.QueryRow(ctx, `SELECT app.letterhead_image_key($1::uuid)`, *id).Scan(&raw); err != nil {
		return nil, err
	}
	if raw == nil {
		return nil, nil
	}
	key, err := storage.ParseKey(*raw)
	if err != nil {
		slog.WarnContext(ctx, "letterhead image key", "err", err)
		return nil, nil
	}
	r, err := store.Open(ctx, key)
	if err != nil {
		slog.WarnContext(ctx, "letterhead image unreadable", "err", err)
		return nil, nil
	}
	defer func() { _ = r.Close() }()
	b, err := io.ReadAll(io.LimitReader(r, maxImageBytes+1))
	if err != nil || len(b) > maxImageBytes {
		slog.WarnContext(ctx, "letterhead image unreadable", "err", err, "bytes", len(b))
		return nil, nil
	}
	img, err := pdf.DecodeImage(b)
	if err != nil {
		slog.WarnContext(ctx, "letterhead image not drawable", "err", err)
		return nil, nil
	}
	return img, nil
}
