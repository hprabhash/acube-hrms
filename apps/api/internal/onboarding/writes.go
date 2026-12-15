package onboarding

import (
	"context"
	"errors"
	"net/mail"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// The joining-date window HR may choose, from the company's today: a joiner added late (up to 30
// days back) or up to a year ahead (BR-ONB-001, provisional default).
const (
	joiningDaysBack  = 30
	joiningDaysAhead = 365
)

var rupees = regexp.MustCompile(`^\d{1,10}(\.\d{1,2})?$`)

func needManage(ctx context.Context, tx db.Tx) error { return needAny(ctx, tx, codeManage) }

// joinedPerson answers 422 on the field unless the employee has joined and not left.
func joinedPerson(ctx context.Context, tx db.Tx, field string, id openapi_types.UUID, what string) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE id = $1 AND status IN ('probation', 'active', 'on_notice'))`, id).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.Invalid(field, "not_found", "Choose "+what+" who has joined and not left.")
	}
	return nil
}

func joiningInRange(ctx context.Context, tx db.Tx, d time.Time) error {
	now, err := today(ctx, tx)
	if err != nil {
		return err
	}
	if d.Before(now.AddDate(0, 0, -joiningDaysBack)) || d.After(now.AddDate(0, 0, joiningDaysAhead)) {
		return module.Invalid("/joiningDate", "range", "Choose a date from 30 days ago to a year ahead.")
	}
	return nil
}

func (h *Handlers) CreateOnboarding(ctx context.Context, req api.CreateOnboardingRequestObject) (api.CreateOnboardingResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("onboarding: no body")
	}
	in := *req.Body
	var out api.Onboarding
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		first, last := strings.TrimSpace(in.FirstName), strings.TrimSpace(in.LastName)
		if first == "" || len([]rune(first)) > 100 {
			return module.Invalid("/firstName", "required", "Enter a first name of up to 100 characters.")
		}
		if last == "" || len([]rune(last)) > 100 {
			return module.Invalid("/lastName", "required", "Enter a last name of up to 100 characters.")
		}
		email := strings.TrimSpace(string(in.PersonalEmail))
		if a, err := mail.ParseAddress(email); err != nil || a.Address != email || len(email) > 320 {
			return module.Invalid("/personalEmail", "format", "Enter a valid email address.")
		}
		for _, c := range []struct {
			table, field string
			id           openapi_types.UUID
		}{{"designations", "/designationId", in.DesignationId}, {"departments", "/departmentId", in.DepartmentId}, {"branches", "/branchId", in.BranchId}} {
			var ok bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM `+c.table+` WHERE id = $1 AND status = 'active')`, c.id).Scan(&ok); err != nil {
				return err
			}
			if !ok {
				return module.Invalid(c.field, "not_found", "Choose an active one from the list.")
			}
		}
		var covers bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_branch($1, $2)`, codeManage, in.BranchId).Scan(&covers); err != nil {
			return err
		}
		if !covers {
			return module.Invalid("/branchId", "not_covered", "Choose a branch you onboard for.")
		}
		if err := joinedPerson(ctx, tx, "/reportingManagerId", in.ReportingManagerId, "a manager"); err != nil {
			return err
		}
		if in.BuddyEmployeeId != nil {
			if err := joinedPerson(ctx, tx, "/buddyEmployeeId", *in.BuddyEmployeeId, "a buddy"); err != nil {
				return err
			}
		}
		if err := joiningInRange(ctx, tx, in.JoiningDate.Time); err != nil {
			return err
		}
		if !rupees.MatchString(in.CtcOffered) || strings.Trim(strings.ReplaceAll(in.CtcOffered, ".", ""), "0") == "" {
			return module.Invalid("/ctcOffered", "range", "Enter the annual CTC offered, above zero.")
		}
		var employee openapi_types.UUID
		var code string
		if err := tx.QueryRow(ctx, `SELECT employee_id, employee_code FROM app.app_create_joiner($1, $2, $3, $4, $5, $6, $7)`,
			first, last, in.JoiningDate.Time, in.BranchId, in.DepartmentId, in.DesignationId, in.ReportingManagerId).Scan(&employee, &code); err != nil {
			return err
		}
		var welcome *time.Time
		if in.SendWelcomeEmail {
			welcome = module.Ptr(time.Now().UTC())
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO onboardings (tenant_id, employee_id, personal_email, buddy_employee_id, welcome_requested_at)
			VALUES ($1, $2, $3, $4, $5) RETURNING id`, b.TenantID, employee, email, in.BuddyEmployeeId, welcome).Scan(&id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO onboarding_offers (tenant_id, onboarding_id, ctc_offered) VALUES ($1, $2, $3::numeric)`,
			b.TenantID, id, in.CtcOffered); err != nil {
			return err
		}
		// The welcome goes to the joiner's account (IMP-135). A new joiner has none yet, so today
		// nobody receives it and the request stays recorded; email to the personal address waits
		// for an owner decision (KL-108).
		if in.SendWelcomeEmail {
			if err := module.Notify(ctx, tx, module.Notice{Type: "onboarding.welcome", Employees: []string{employee.String()}, Email: true}); err != nil {
				return err
			}
		}
		tmpl, _, err := loadTemplate(ctx, tx)
		if err != nil {
			return err
		}
		for i, it := range tmpl {
			if _, err := tx.Exec(ctx, `INSERT INTO onboarding_items (tenant_id, onboarding_id, key, item_group, title, detail, owner, needs_verification, position)
				VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`, b.TenantID, id, it.Key, string(it.Group), it.Title, it.Detail, string(it.Owner), it.NeedsVerification, i+1); err != nil {
				return err
			}
		}
		if out, err = loadOnboarding(ctx, tx, id, true); err != nil {
			return err
		}
		if err := audit(ctx, tx, b, "onboarding.created", id.String()); err != nil {
			return err
		}
		return auditOffer(ctx, tx, b, out)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateOnboarding201JSONResponse{Body: out, Headers: api.CreateOnboarding201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/hr/onboarding/%s", out.Id)}}, nil
}

// locked locks an onboarding the caller manages and returns its stage, employee and version (404
// when the caller cannot see it; 403 when they see it without managing it).
func locked(ctx context.Context, tx db.Tx, id openapi_types.UUID) (stage string, employee openapi_types.UUID, version int, err error) {
	err = tx.QueryRow(ctx, `SELECT stage, employee_id, version FROM onboardings WHERE id = $1`, id).Scan(&stage, &employee, &version)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", employee, 0, module.NotFound()
	}
	if err != nil {
		return "", employee, 0, err
	}
	var manage bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_joiner($1, $2)`, codeManage, employee).Scan(&manage); err != nil {
		return "", employee, 0, err
	}
	if !manage {
		return "", employee, 0, module.Refuse(httpx.Forbidden())
	}
	err = tx.QueryRow(ctx, `SELECT stage, version FROM onboardings WHERE id = $1 FOR NO KEY UPDATE`, id).Scan(&stage, &version)
	return stage, employee, version, err
}

func open(stage string) bool { return stage != "joined" && stage != "withdrawn" }

func (h *Handlers) UpdateOnboarding(ctx context.Context, req api.UpdateOnboardingRequestObject) (api.UpdateOnboardingResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("onboarding: no body")
	}
	in := *req.Body
	var out api.Onboarding
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		want, err := parseVersion(req.Params.IfMatch, false)
		if err != nil {
			return err
		}
		stage, employee, version, err := locked(ctx, tx, req.OnboardingId)
		if err != nil {
			return err
		}
		if !open(stage) {
			return module.Conflict("not_editable", "A joiner who has joined or was withdrawn does not change here.")
		}
		if version != want {
			return module.Refuse(httpx.StaleVersion())
		}
		var note *string
		if in.BlockerNote != nil {
			if n := strings.TrimSpace(*in.BlockerNote); n != "" {
				if len([]rune(n)) > 200 {
					return module.Invalid("/blockerNote", "length", "Keep the note to 200 characters.")
				}
				note = &n
			}
		}
		if in.BuddyEmployeeId != nil {
			if *in.BuddyEmployeeId == employee {
				return module.Invalid("/buddyEmployeeId", "self", "A joiner is not their own buddy.")
			}
			if err := joinedPerson(ctx, tx, "/buddyEmployeeId", *in.BuddyEmployeeId, "a buddy"); err != nil {
				return err
			}
		}
		var joining time.Time
		if err := tx.QueryRow(ctx, `SELECT joining_date FROM employees WHERE id = $1`, employee).Scan(&joining); err != nil {
			return err
		}
		changedDate := !joining.Equal(in.JoiningDate.Time)
		if changedDate {
			if err := joiningInRange(ctx, tx, in.JoiningDate.Time); err != nil {
				return err
			}
			if _, err := tx.Exec(ctx, `SELECT app.app_set_joining_date($1, $2)`, req.OnboardingId, in.JoiningDate.Time); err != nil {
				if db.SQLState(err) == db.StateCheck {
					return module.Conflict("position_changed", "The joiner's position has changed; move the joining date on their record.")
				}
				return err
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE onboardings SET buddy_employee_id = $2, blocker_note = $3 WHERE id = $1`, req.OnboardingId, in.BuddyEmployeeId, note); err != nil {
			return err
		}
		if out, err = loadOnboarding(ctx, tx, req.OnboardingId, true); err != nil {
			return err
		}
		if err := auditDetails(ctx, tx, b, "onboarding.updated", req.OnboardingId.String(), map[string]string{"joiningDateChanged": boolText(changedDate)}); err != nil {
			return err
		}
		return auditOffer(ctx, tx, b, out)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateOnboarding200JSONResponse{Body: out, Headers: api.UpdateOnboarding200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func boolText(b bool) string {
	if b {
		return "true"
	}
	return "false"
}

var nextStage = map[string]string{"offer_accepted": "documents", "documents": "it_setup", "it_setup": "joined"}

func (h *Handlers) AdvanceOnboarding(ctx context.Context, req api.AdvanceOnboardingRequestObject) (api.AdvanceOnboardingResponseObject, error) {
	var out api.Onboarding
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		stage, employee, _, err := locked(ctx, tx, req.OnboardingId)
		if err != nil {
			return err
		}
		next, ok := nextStage[stage]
		if !ok {
			return module.Conflict("not_advanceable", "This joiner has joined or was withdrawn.")
		}
		if next == "joined" {
			var due bool
			if err := tx.QueryRow(ctx, `SELECT e.joining_date <= `+companyToday+` FROM employees e WHERE e.id = $1`, employee).Scan(&due); err != nil {
				return err
			}
			if !due {
				return module.Conflict("not_yet", "The joiner can be marked joined on their joining date.")
			}
		}
		if _, err := tx.Exec(ctx, `UPDATE onboardings SET stage = $2 WHERE id = $1`, req.OnboardingId, next); err != nil {
			return err
		}
		if out, err = loadOnboarding(ctx, tx, req.OnboardingId, false); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "onboarding.advanced", req.OnboardingId.String(), map[string]string{"from": stage, "to": next})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AdvanceOnboarding200JSONResponse{Body: out}, nil
}

func (h *Handlers) WithdrawOnboarding(ctx context.Context, req api.WithdrawOnboardingRequestObject) (api.WithdrawOnboardingResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("onboarding: no body")
	}
	var out api.Onboarding
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		reason := strings.TrimSpace(req.Body.Reason)
		if reason == "" || len([]rune(reason)) > 500 {
			return module.Invalid("/reason", "required", "Give a reason of up to 500 characters.")
		}
		stage, _, _, err := locked(ctx, tx, req.OnboardingId)
		if err != nil {
			return err
		}
		if !open(stage) {
			return module.Conflict("not_withdrawable", "This joiner has joined or was withdrawn.")
		}
		if _, err := tx.Exec(ctx, `UPDATE onboardings SET stage = 'withdrawn', withdrawn_reason = $2 WHERE id = $1`, req.OnboardingId, reason); err != nil {
			return err
		}
		if out, err = loadOnboarding(ctx, tx, req.OnboardingId, false); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "onboarding.withdrawn", req.OnboardingId.String(), map[string]string{"from": stage})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.WithdrawOnboarding200JSONResponse{Body: out}, nil
}

func (h *Handlers) RemindOnboarding(ctx context.Context, req api.RemindOnboardingRequestObject) (api.RemindOnboardingResponseObject, error) {
	var out api.Onboarding
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		stage, _, _, err := locked(ctx, tx, req.OnboardingId)
		if err != nil {
			return err
		}
		if !open(stage) {
			return module.Conflict("not_editable", "This joiner has joined or was withdrawn.")
		}
		if _, err := tx.Exec(ctx, `UPDATE onboardings SET reminder_count = reminder_count + 1 WHERE id = $1`, req.OnboardingId); err != nil {
			return err
		}
		// A joiner who already has an account is reminded in the app and by email (IMP-135); one
		// without an account (before joining) has no inbox, and email to a personal address is not
		// built (KL-108).
		var joiner string
		if err := tx.QueryRow(ctx, `SELECT employee_id::text FROM onboardings WHERE id = $1`, req.OnboardingId).Scan(&joiner); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "onboarding.reminder", Employees: []string{joiner}, Email: true}); err != nil {
			return err
		}
		if out, err = loadOnboarding(ctx, tx, req.OnboardingId, false); err != nil {
			return err
		}
		return audit(ctx, tx, b, "onboarding.reminded", req.OnboardingId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RemindOnboarding200JSONResponse{Body: out}, nil
}

// changeItem moves one item (done, undo or verify) and returns it. The database decides who may
// (42501 is 403) and which moves are valid (23514 is 409 not_allowed).
func changeItem(ctx context.Context, tx db.Tx, b db.Binding, onboarding openapi_types.UUID, key string, action api.OnboardingItemAction, joinerOnly bool) (api.OnboardingItem, error) {
	var it api.OnboardingItem
	var state, stage string
	var employee openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT i.state, o.stage, o.employee_id FROM onboarding_items i JOIN onboardings o ON o.tenant_id = i.tenant_id AND o.id = i.onboarding_id
		WHERE i.onboarding_id = $1 AND i.key = $2`, onboarding, key).Scan(&state, &stage, &employee)
	if errors.Is(err, pgx.ErrNoRows) {
		return it, module.NotFound()
	}
	if err != nil {
		return it, err
	}
	var to, event string
	switch action {
	case "done":
		to, event = "done", "onboarding.item_done"
	case "undo":
		to, event = "pending", "onboarding.item_undone"
	case "verify":
		if joinerOnly {
			return it, module.Invalid("/action", "unknown", "Tick (done) or untick (undo) the item.")
		}
		to, event = "verified", "onboarding.item_verified"
	default:
		return it, module.Invalid("/action", "unknown", "Choose done, undo or verify.")
	}
	from := map[string]string{"done": "pending", "pending": "done", "verified": "done"}[to]
	if stage == "withdrawn" || state != from {
		return it, module.Conflict("not_allowed", "This item cannot move that way now.")
	}
	if _, err := tx.Exec(ctx, `UPDATE onboarding_items SET state = $3 WHERE onboarding_id = $1 AND key = $2`, onboarding, key, to); err != nil {
		switch db.SQLState(err) {
		case db.StateRLS:
			return it, module.Refuse(httpx.Forbidden())
		case db.StateCheck:
			return it, module.Conflict("not_allowed", "This item cannot move that way now.")
		}
		return it, err
	}
	cp, err := loadCaps(ctx, tx, employee)
	if err != nil {
		return it, err
	}
	items, err := loadItems(ctx, tx, onboarding, &key, cp, stage)
	if err != nil {
		return it, err
	}
	if len(items) != 1 {
		return it, module.NotFound()
	}
	if err := auditDetails(ctx, tx, b, event, onboarding.String(), map[string]string{"item": key}); err != nil {
		return it, err
	}
	return items[0], nil
}

func (h *Handlers) ChangeOnboardingItem(ctx context.Context, req api.ChangeOnboardingItemRequestObject) (api.ChangeOnboardingItemResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("onboarding: no body")
	}
	var out api.OnboardingItem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAny(ctx, tx, codeManage, codeIT); err != nil {
			return err
		}
		var err error
		out, err = changeItem(ctx, tx, b, req.OnboardingId, req.ItemKey, req.Body.Action, false)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ChangeOnboardingItem200JSONResponse{Body: out}, nil
}

func (h *Handlers) ChangeMyOnboardingItem(ctx context.Context, req api.ChangeMyOnboardingItemRequestObject) (api.ChangeMyOnboardingItemResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("onboarding: no body")
	}
	var out api.OnboardingItem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		id, _, _, err := mine(ctx, tx, b)
		if err != nil {
			return err
		}
		var owner string
		if err := tx.QueryRow(ctx, `SELECT owner FROM onboarding_items WHERE onboarding_id = $1 AND key = $2`, id, req.ItemKey).Scan(&owner); err != nil {
			if errors.Is(err, pgx.ErrNoRows) {
				return module.NotFound()
			}
			return err
		}
		if owner != "joiner" {
			return module.Refuse(httpx.Forbidden())
		}
		out, err = changeItem(ctx, tx, b, id, req.ItemKey, req.Body.Action, true)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ChangeMyOnboardingItem200JSONResponse{Body: out}, nil
}
