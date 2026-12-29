//go:build integration

package attendance

import (
	"context"
	"fmt"
	"reflect"
	"sync"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// MonthComparison is what one comparison found: the round trips of each path, and how the
// batched month differs from the per-employee one ("" when they are the same).
type MonthComparison struct {
	Employee, Month       string
	Alone, Batched, Fetch int
	Days                  int
	Wants                 map[string]string
	Diff                  string
}

var (
	comparedMu sync.Mutex
	compared   []MonthComparison
)

// CompareMonths turns the comparison on (for the test's process) and gives what it found so far.
func CompareMonths() func() []MonthComparison {
	monthsCompared = compareMonth
	return func() []MonthComparison {
		comparedMu.Lock()
		defer comparedMu.Unlock()
		return append([]MonthComparison(nil), compared...)
	}
}

// countingTx counts the statements sent through it.
type countingTx struct {
	db.Tx
	n int
}

func (c *countingTx) Exec(ctx context.Context, sql string, args ...any) (pgconn.CommandTag, error) {
	c.n++
	return c.Tx.Exec(ctx, sql, args...)
}

func (c *countingTx) Query(ctx context.Context, sql string, args ...any) (pgx.Rows, error) {
	c.n++
	return c.Tx.Query(ctx, sql, args...)
}

func (c *countingTx) QueryRow(ctx context.Context, sql string, args ...any) pgx.Row {
	c.n++
	return c.Tx.QueryRow(ctx, sql, args...)
}

func compareMonth(ctx context.Context, tx db.Tx, emp openapi_types.UUID, first time.Time) error {
	r := MonthComparison{Employee: emp.String(), Month: first.Format("2006-01")}
	alone := &countingTx{Tx: tx}
	a, aw, err := monthDays(ctx, alone, emp, first, true)
	if err != nil {
		return err
	}
	last := first.AddDate(0, 1, -1)
	sunday := first.AddDate(0, 0, (7-int(first.Weekday()))%7)
	capsFrom := sunday.AddDate(0, 0, -6)
	capsAlone := map[string]int{}
	rows, err := tx.Query(ctx, `SELECT work_date, daily_cap_minutes FROM app.employee_shift_days($1, $2, $3)`, emp, capsFrom, last)
	if err != nil {
		return err
	}
	for rows.Next() {
		var d time.Time
		var c int
		if err := rows.Scan(&d, &c); err != nil {
			rows.Close()
			return err
		}
		capsAlone[d.Format(time.DateOnly)] = c
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}

	bctx := withMemo(ctx)
	fetch := &countingTx{Tx: tx}
	months := overtimeMonths(first)
	if len(months) == 0 || !months[len(months)-1].Equal(first) {
		months = []time.Time{first}
	}
	if err := prefetch(bctx, fetch, []openapi_types.UUID{emp}, months, false, time.Time{}, time.Time{}); err != nil {
		return err
	}
	if !batchOf(bctx).has(emp, first, last) {
		r.Diff = "no batch was read"
	}
	batched := &countingTx{Tx: tx}
	b, bw, err := monthDays(bctx, batched, emp, first, true)
	if err != nil {
		return err
	}
	r.Alone, r.Batched, r.Fetch, r.Days = alone.n, batched.n, fetch.n, len(a.Data)
	r.Wants = map[string]string{}
	for k, w := range aw {
		r.Wants[k] = fmt.Sprintf("%s/%d", w.kind, w.worked)
	}
	switch {
	case r.Diff != "":
	case !reflect.DeepEqual(a, b):
		r.Diff = fmt.Sprintf("month:\nalone   %+v\nbatched %+v", a, b)
	case !reflect.DeepEqual(aw, bw):
		r.Diff = fmt.Sprintf("flags:\nalone   %+v\nbatched %+v", aw, bw)
	case len(months) > 1 || capsFrom.Month() == first.Month():
		if caps, ok := shiftCaps(bctx, emp, capsFrom, last); !ok || !reflect.DeepEqual(caps, capsAlone) {
			r.Diff = fmt.Sprintf("caps (%v):\nalone   %v\nbatched %v", ok, capsAlone, caps)
		}
	}
	comparedMu.Lock()
	compared = append(compared, r)
	comparedMu.Unlock()
	return nil
}
