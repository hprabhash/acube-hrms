package reports

import (
	"context"
	"fmt"
	"time"

	"github.com/google/uuid"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// Z-40d2 (owner decision D-24 (8)): drill-down from a report's count to the people behind it, within
// the caller's scope. Each kind selects from people() (the same cover, filters and joiner rule as the
// report) with the report's own condition, so the list holds exactly the people the count counted.

// drillMax is the most people one drill-down lists.
const drillMax = 5000

type drillQuery struct {
	report             string // headcount, movement, leave or attendance
	from, to           time.Time
	s                  scope
	rowBranch, rowDept *string // an id, "none" (no position recorded), or nil for every one
	monthFrom, monthTo time.Time
	kind               string // movement: joiners or leavers
	leaveType          *uuid.UUID
}

type drillRow struct {
	Employee           api.PersonRef
	Branch, Department *api.Ref
	Joining            time.Time
	Exit               *time.Time
	Days               *float64
}

func drillOf(ctx context.Context, tx db.Tx, q drillQuery) ([]drillRow, error) {
	args := []any{q.to, q.from}
	arg := func(v any) string {
		args = append(args, v)
		return fmt.Sprintf("$%d", len(args))
	}
	cte := `WITH ` + people(q.s, &args)
	// $2 (the period's first day) is named in every query, so its type is known when a kind ignores it.
	join, days, where := "", "NULL::float8", "$2::date <= $1::date"
	switch q.report {
	case "headcount":
		where += ` AND pp.joining_date <= $1 AND (pp.exit_date IS NULL OR pp.exit_date >= $1)`
	case "attendance":
		join = `JOIN (SELECT a.employee_id, count(DISTINCT a.work_date) AS n FROM attendance_punches a
		              WHERE a.direction = 'in' AND a.work_date BETWEEN $2 AND $1 GROUP BY a.employee_id) x ON x.employee_id = pp.id`
		days = "x.n::float8"
	case "leave":
		join = `JOIN (SELECT r.employee_id,
		                     sum(CASE WHEN r.start_date >= $2 AND r.end_date <= $1 THEN r.days
		                              ELSE app.report_leave_days_inside(r.id, $2, $1) END) AS n
		                FROM leave_requests r
		               WHERE r.leave_type_id = ` + arg(*q.leaveType) + ` AND r.status = 'approved' AND r.start_date <= $1 AND r.end_date >= $2
		               GROUP BY r.employee_id) x ON x.employee_id = pp.id`
		days = "x.n::float8"
	case "movement":
		a, b := arg(q.monthFrom), arg(q.monthTo)
		if q.kind == "joiners" {
			where += ` AND pp.joining_date BETWEEN ` + a + `::date AND ` + b + `::date`
		} else {
			where += ` AND pp.exit_date BETWEEN ` + a + `::date AND ` + b + `::date`
		}
	}
	row := func(col string, v *string) {
		switch {
		case v == nil:
		case *v == "none":
			where += ` AND ` + col + ` IS NULL`
		default:
			where += ` AND ` + col + ` = ` + arg(uuid.MustParse(*v))
		}
	}
	if q.report == "headcount" || q.report == "attendance" {
		row("pp.branch_id", q.rowBranch)
		row("pp.department_id", q.rowDept)
	}
	rows, err := tx.Query(ctx, cte+`
	  SELECT e.id, e.employee_code, e.first_name || ' ' || e.last_name, b.id, b.name, d.id, d.name,
	         pp.joining_date, pp.exit_date, `+days+`
	    FROM people pp
	    JOIN employees e ON e.id = pp.id `+join+`
	    `+groups+`
	   WHERE `+where+`
	   ORDER BY e.first_name, e.last_name, e.employee_code
	   LIMIT `+fmt.Sprint(drillMax), args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []drillRow{}
	for rows.Next() {
		var r drillRow
		var bid, did *uuid.UUID
		var bname, dname *string
		if err := rows.Scan(&r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.DisplayName, &bid, &bname, &did, &dname,
			&r.Joining, &r.Exit, &r.Days); err != nil {
			return nil, err
		}
		r.Branch, r.Department = ref(bid, bname), ref(did, dname)
		out = append(out, r)
	}
	return out, rows.Err()
}
