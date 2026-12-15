package db

import (
	"context"
	"fmt"
)

// IdempotencyOutcome is what app.idempotency_begin decided for a key (IMP-123).
type IdempotencyOutcome string

const (
	// IdempotencyNew: the key is reserved for this request; run it, then complete or release.
	IdempotencyNew IdempotencyOutcome = "new"
	// IdempotencyReplay: the key holds a stored answer for the same request.
	IdempotencyReplay IdempotencyOutcome = "replay"
	// IdempotencyMismatch: the key was used for another request.
	IdempotencyMismatch IdempotencyOutcome = "mismatch"
	// IdempotencyInProgress: the same request is still running.
	IdempotencyInProgress IdempotencyOutcome = "in_progress"
)

// IdempotencyBegin reserves or looks up the bound person's key for an operation. For a replay
// it returns the stored status and sealed answer.
func IdempotencyBegin(ctx context.Context, tx Tx, operation, key string, hash []byte) (IdempotencyOutcome, int, []byte, error) {
	var (
		outcome string
		status  *int16
		sealed  []byte
	)
	if err := tx.QueryRow(ctx, `SELECT outcome, response_status, response_sealed FROM app.idempotency_begin($1, $2, $3)`,
		operation, key, hash).Scan(&outcome, &status, &sealed); err != nil {
		return "", 0, nil, fmt.Errorf("db: idempotency begin: %w", err)
	}
	n := 0
	if status != nil {
		n = int(*status)
	}
	return IdempotencyOutcome(outcome), n, sealed, nil
}

// IdempotencyComplete stores a reserved key's 2xx answer. False means the reservation is gone.
func IdempotencyComplete(ctx context.Context, tx Tx, operation, key string, hash []byte, status int, sealed []byte) (bool, error) {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.idempotency_complete($1, $2, $3, $4::smallint, $5)`,
		operation, key, hash, status, sealed).Scan(&ok); err != nil {
		return false, fmt.Errorf("db: idempotency complete: %w", err)
	}
	return ok, nil
}

// IdempotencyRelease forgets a reserved key whose request failed.
func IdempotencyRelease(ctx context.Context, tx Tx, operation, key string, hash []byte) error {
	if _, err := tx.Exec(ctx, `SELECT app.idempotency_release($1, $2, $3)`, operation, key, hash); err != nil {
		return fmt.Errorf("db: idempotency release: %w", err)
	}
	return nil
}
