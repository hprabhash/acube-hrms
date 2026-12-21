package leave

// Compensatory off credits (Z-30b; KL-91 part; owner decision D-20 (1)). An approved compensatory off
// request (comp_off_requests, decided in the attendance package, which reads the day's worked time) is
// a credit of a full or half day that expires unused on its expires_on. Leave of the company's one
// comp_off type takes the credits, the earliest to expire first, each covering leave that starts on or
// before its expiry. Pending leave holds its credit as approved leave does.

import (
	"context"
	"errors"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

type credit struct {
	expires time.Time
	left    int // half days
}

type use struct {
	start time.Time
	need  int
}

// allocate gives each use, in start order, the credits valid at its start, the earliest to expire
// first, and returns what is left of each credit. A use the credits cannot cover takes what there is.
func allocate(credits []credit, uses []use) []credit {
	for _, u := range uses {
		for i := range credits {
			if u.need == 0 {
				break
			}
			if credits[i].left == 0 || credits[i].expires.Before(u.start) {
				continue
			}
			n := min(credits[i].left, u.need)
			credits[i].left -= n
			u.need -= n
		}
	}
	return credits
}

// unused sums what is left of the credits that have not expired on day.
func unused(credits []credit, day time.Time) int {
	n := 0
	for _, c := range credits {
		if !c.expires.Before(day) {
			n += c.left
		}
	}
	return n
}

func compOffCredits(ctx context.Context, tx db.Tx, employee openapi_types.UUID) ([]credit, error) {
	var credits []credit
	rows, err := tx.Query(ctx, `SELECT expires_on, (days * 2)::int FROM comp_off_requests WHERE employee_id = $1 AND status = 'approved'
		ORDER BY expires_on, work_date, id`, employee)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var c credit
		if err := rows.Scan(&c.expires, &c.left); err != nil {
			rows.Close()
			return nil, err
		}
		credits = append(credits, c)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	var uses []use
	rows, err = tx.Query(ctx, `SELECT r.start_date, (r.days * 2)::int FROM leave_requests r JOIN leave_types t ON t.tenant_id = r.tenant_id AND t.id = r.leave_type_id
		WHERE r.employee_id = $1 AND t.kind = 'comp_off' AND r.status IN ('pending', 'approved') ORDER BY r.start_date, r.id`, employee)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var u use
		if err := rows.Scan(&u.start, &u.need); err != nil {
			rows.Close()
			return nil, err
		}
		uses = append(uses, u)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	return allocate(credits, uses), nil
}

// CompOffAvailable is the employee's compensatory off, in half days, not yet taken or asked for and
// not expired on day.
func CompOffAvailable(ctx context.Context, tx db.Tx, employee openapi_types.UUID, day time.Time) (int, error) {
	credits, err := compOffCredits(ctx, tx, employee)
	if err != nil {
		return 0, err
	}
	return unused(credits, day), nil
}

// compOffBalance is the balance line of the company's compensatory off type for a year, or nil
// without one: taken and pending in the year, available on asOf; the allowance is what the
// available, taken and pending days add up to, so the line reads as the other types' do.
func compOffBalance(ctx context.Context, tx db.Tx, employee openapi_types.UUID, year int, asOf time.Time) (*balance, error) {
	var x balance
	err := tx.QueryRow(ctx, `
		SELECT t.id, t.code, t.name, t.paid, t.status,
		       coalesce((SELECT sum(r.days * 2) FROM leave_requests r WHERE r.employee_id = $1 AND r.leave_type_id = t.id
		                 AND extract(year FROM r.start_date) = $2 AND r.status = 'approved'), 0)::int,
		       coalesce((SELECT sum(r.days * 2) FROM leave_requests r WHERE r.employee_id = $1 AND r.leave_type_id = t.id
		                 AND extract(year FROM r.start_date) = $2 AND r.status = 'pending'), 0)::int
		  FROM leave_types t WHERE t.kind = 'comp_off'`, employee, year).Scan(&x.t.Id, &x.t.Code, &x.t.Name, &x.t.Paid, &x.status, &x.taken, &x.pending)
	if err != nil {
		if errors.Is(err, pgx.ErrNoRows) {
			return nil, nil
		}
		return nil, err
	}
	left, err := CompOffAvailable(ctx, tx, employee, asOf)
	if err != nil {
		return nil, err
	}
	if x.status != "active" && left == 0 && x.taken == 0 && x.pending == 0 {
		return nil, nil
	}
	x.allowance = module.Ptr(left + x.taken + x.pending)
	return &x, nil
}
