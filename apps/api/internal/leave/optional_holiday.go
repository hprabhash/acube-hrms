package leave

// Z-35b (owner decision D-25 (2)): an employee chooses an optional holiday as leave of the
// company's optional_holiday type. The request is one whole day that is an optional holiday of a
// published calendar that applies to them (the organisation-wide one, or their branch's on that
// date), within the leave policy's yearly limit, counting their waiting and approved choices. It is
// approved and cancelled like any leave.

import (
	"context"
	"fmt"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func checkOptionalHoliday(ctx context.Context, tx db.Tx, employee openapi_types.UUID, start, end time.Time, sh api.StartHalf, eh api.EndHalf) error {
	if !start.Equal(end) || sh != api.StartHalfFull || eh != api.EndHalfFull {
		return module.Invalid("/endDate", "one_day", "An optional holiday is one whole day.")
	}
	var optional bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM optional_holidays o JOIN holiday_calendars c ON c.id = o.holiday_calendar_id
		WHERE o.holiday_date = $2 AND c.status = 'published'
		  AND (c.branch_id IS NULL OR c.branch_id = (SELECT p.branch_id FROM employee_positions p
		    WHERE p.employee_id = $1 AND p.effective_from <= $2 AND (p.effective_to IS NULL OR p.effective_to >= $2)
		    ORDER BY p.effective_from DESC LIMIT 1)))`, employee, start).Scan(&optional); err != nil {
		return err
	}
	if !optional {
		return module.Invalid("/startDate", "not_optional_holiday", "Choose a date that is one of your optional holidays.")
	}
	var limit, chosen int
	if err := tx.QueryRow(ctx, `SELECT (SELECT optional_holiday_limit FROM leave_policy_settings),
		  (SELECT count(*) FROM leave_requests r JOIN leave_types t ON t.id = r.leave_type_id
		    WHERE r.employee_id = $1 AND t.kind = 'optional_holiday' AND r.status IN ('pending', 'approved')
		      AND extract(year FROM r.start_date) = extract(year FROM $2::date))`, employee, start).Scan(&limit, &chosen); err != nil {
		return err
	}
	if chosen >= limit {
		return module.Conflict("optional_holiday_limit", fmt.Sprintf("You have chosen %d of the %d optional holidays a year allows", chosen, limit))
	}
	return nil
}
