package db

import (
	"context"
	"fmt"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

var _ ratelimit.Counter = (*RateLimitCounter)(nil)

// rateLimitHitSQL is the RateLimitHit query in db/queries/identity.sql, with
// positional parameters; a test keeps the two identical until sqlc generates it.
const rateLimitHitSQL = `SELECT hit_count, reset_at FROM app.rate_limit_hit($1::bytea, $2::integer)`

// rateLimitRefundSQL is the RateLimitRefund query (migration 00107), kept identical
// to db/queries/identity.sql by a test.
const rateLimitRefundSQL = `SELECT app.rate_limit_refund($1::bytea, $2::timestamptz)`

// RateLimitCounter is the shared ratelimit.Counter (D7 A4), on the acube_auth pool.
type RateLimitCounter struct{ pool *pgxpool.Pool }

// NewRateLimitCounter wraps the acube_auth pool.
func NewRateLimitCounter(authPool *pgxpool.Pool) *RateLimitCounter {
	return &RateLimitCounter{pool: authPool}
}

// Hit counts one hit and returns the count in the window and when it ends.
func (c *RateLimitCounter) Hit(ctx context.Context, key [32]byte, window time.Duration) (int, time.Time, error) {
	secs := int(window / time.Second)
	if secs < 1 || window%time.Second != 0 {
		return 0, time.Time{}, fmt.Errorf("db: rate-limit window must be whole seconds, at least 1")
	}
	var n int32
	var reset time.Time
	if err := c.pool.QueryRow(ctx, rateLimitHitSQL, key[:], secs).Scan(&n, &reset); err != nil {
		return 0, time.Time{}, err
	}
	return int(n), reset, nil
}

// Refund takes back one hit in the window that ends at resetAt; in a later window
// it does nothing (KL-35, KL-50, KL-54).
func (c *RateLimitCounter) Refund(ctx context.Context, key [32]byte, resetAt time.Time) error {
	_, err := c.pool.Exec(ctx, rateLimitRefundSQL, key[:], resetAt)
	return err
}
