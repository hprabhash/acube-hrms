package employees

// The directory's bulk actions (UX-B-013; owner decisions D-79 and D-80 (13); migration 00275):
// on at most 200 selected people, each person's change is made as one person's would be, a person
// the action does not apply to is skipped with the reason, and each person is audited
// (employee.bulk_action, with the action, the outcome and the reason). Unexpected failures undo
// the whole request; the checks before each change make the refusals the reasons, not errors.

import (
	"context"
	"errors"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/announcements"
	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	bulkMax          = 200
	documentsManage  = "employees.documents.manage"
	usersManage      = "users.manage"
	announcementsMgr = "announcements.manage"
)

// bulkPerson is a selected person as the action sees them.
type bulkPerson struct {
	id       openapi_types.UUID
	name     string
	status   string
	userID   *openapi_types.UUID
	exitDate *time.Time
}

// bulkRun checks the selection, then runs each person in order: covered is the permission whose
// grant must cover the person (empty: anyone of the company), and each returns "" when done or a
// skip reason. The result keeps the order given.
func bulkRun(ctx context.Context, tx db.Tx, b db.Binding, action string, ids []openapi_types.UUID, covered string,
	each func(p bulkPerson) (api.BulkSkipReason, error)) (api.BulkActionResult, error) {
	out := api.BulkActionResult{Results: []struct {
		EmployeeId openapi_types.UUID  `json:"employeeId"`
		Name       *string             `json:"name"`
		Outcome    api.BulkOutcome     `json:"outcome"`
		Reason     *api.BulkSkipReason `json:"reason"`
	}{}}
	if len(ids) == 0 || len(ids) > bulkMax {
		return out, module.Invalid("/employeeIds", "count", "Select 1 to 200 people.")
	}
	seen := map[openapi_types.UUID]bool{}
	for _, id := range ids {
		if seen[id] {
			return out, module.Invalid("/employeeIds", "duplicate", "Select each person once.")
		}
		seen[id] = true
	}
	for _, id := range ids {
		p := bulkPerson{id: id}
		var visible bool
		err := tx.QueryRow(ctx, `SELECT `+displayName+`, e.status, e.user_id, e.exit_date,
			$2 = '' OR app.current_user_covers_employee($2, e.id) FROM employees e WHERE e.id = $1`, id, covered).
			Scan(&p.name, &p.status, &p.userID, &p.exitDate, &visible)
		if err != nil && !errors.Is(err, pgx.ErrNoRows) {
			return out, err
		}
		reason := api.BulkSkipNotFound
		var name *string
		if err == nil && visible {
			name = &p.name
			if reason, err = each(p); err != nil {
				return out, err
			}
		}
		outcome := api.BulkOutcomeDone
		details := map[string]string{"action": action, "outcome": "done"}
		var why *api.BulkSkipReason
		if reason != "" {
			outcome, why = api.BulkOutcomeSkipped, module.Ptr(reason)
			details["outcome"], details["reason"] = "skipped", string(reason)
			out.Skipped++
		} else {
			out.Done++
		}
		out.Results = append(out.Results, struct {
			EmployeeId openapi_types.UUID  `json:"employeeId"`
			Name       *string             `json:"name"`
			Outcome    api.BulkOutcome     `json:"outcome"`
			Reason     *api.BulkSkipReason `json:"reason"`
		}{id, name, outcome, why})
		// A person outside the caller's reach is still audited, without a name.
		if err := db.RecordAuditDetails(ctx, tx, b, "employee.bulk_action", "employee", id.String(), httpx.RequestIDFrom(ctx), details); err != nil {
			return out, err
		}
	}
	return out, nil
}

// BulkAnnounce publishes one announcement now to the selected people who have not left.
func (h *Handlers) BulkAnnounce(ctx context.Context, req api.BulkAnnounceRequestObject) (api.BulkAnnounceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var out api.BulkActionResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		var all bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, announcementsMgr).Scan(&all); err != nil {
			return err
		}
		if !all {
			return module.Refuse(httpx.Forbidden())
		}
		title, body := strings.TrimSpace(in.Title), strings.TrimSpace(in.Body)
		if n := len([]rune(title)); n < 1 || n > 120 {
			return module.Invalid("/title", "length", "Give a title of 1 to 120 characters.")
		}
		if n := len([]rune(body)); n < 1 || n > 5000 {
			return module.Invalid("/body", "length", "Write a message of 1 to 5000 characters.")
		}
		var people []openapi_types.UUID
		var err error
		out, err = bulkRun(ctx, tx, b, "announce", in.EmployeeIds, "", func(p bulkPerson) (api.BulkSkipReason, error) {
			if p.status == "exited" {
				return api.BulkSkipExited, nil
			}
			people = append(people, p.id)
			return "", nil
		})
		if err != nil || len(people) == 0 {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO announcements (tenant_id, title, body, audience_kind, pinned, email_requested, status, icon)
			VALUES ($1, $2, $3, 'people', false, $4, 'published', 'megaphone') RETURNING id`, b.TenantID, title, body, in.EmailRequested).Scan(&id); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO announcement_recipients (tenant_id, announcement_id, employee_id)
			SELECT $1, $2, unnest($3::uuid[])`, b.TenantID, id, people); err != nil {
			return err
		}
		if err := announcements.NotifyPublished(ctx, tx, b, id); err != nil {
			return err
		}
		out.AnnouncementId = &id
		return db.RecordAudit(ctx, tx, b, "announcement.created", "announcement", id.String(), httpx.RequestIDFrom(ctx))
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.BulkAnnounce200JSONResponse{Body: out}, nil
}

// currentPosition is a person's open position, or ok false without one.
func currentPosition(ctx context.Context, tx db.Tx, id openapi_types.UUID) (from time.Time, branch, dept, desig openapi_types.UUID, manager *openapi_types.UUID, ok bool, err error) {
	err = tx.QueryRow(ctx, `SELECT effective_from, branch_id, department_id, designation_id, reporting_manager_id
		FROM employee_positions WHERE employee_id = $1 AND effective_to IS NULL`, id).Scan(&from, &branch, &dept, &desig, &manager)
	if errors.Is(err, pgx.ErrNoRows) {
		return from, branch, dept, desig, manager, false, nil
	}
	return from, branch, dept, desig, manager, err == nil, err
}

// movePosition opens the person's next position from the date, as ChangeEmployeePosition (the
// database ends the current one the day before and audits it).
func movePosition(ctx context.Context, tx db.Tx, id openapi_types.UUID, from time.Time, branch, dept, desig openapi_types.UUID, manager *openapi_types.UUID) error {
	_, err := tx.Exec(ctx, `SELECT app.app_change_employee_position($1, $2, $3, $4, $5, $6)`, id, from, branch, dept, desig, manager)
	return err
}

// BulkAssignManager gives the selected people a new reporting manager from a date.
func (h *Handlers) BulkAssignManager(ctx context.Context, req api.BulkAssignManagerRequestObject) (api.BulkAssignManagerResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var out api.BulkActionResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		var status string
		if err := tx.QueryRow(ctx, `SELECT status FROM employees WHERE id = $1`, in.ManagerId).Scan(&status); errors.Is(err, pgx.ErrNoRows) || status == "exited" {
			return module.Invalid("/managerId", "not_found", "Choose a manager who has not left the company.")
		} else if err != nil {
			return err
		}
		var err error
		out, err = bulkRun(ctx, tx, b, "assign_manager", in.EmployeeIds, recordsManage, func(p bulkPerson) (api.BulkSkipReason, error) {
			if p.status == "exited" {
				return api.BulkSkipExited, nil
			}
			if p.id == in.ManagerId {
				return api.BulkSkipSelfManager, nil
			}
			from, branch, dept, desig, manager, ok, err := currentPosition(ctx, tx, p.id)
			switch {
			case err != nil:
				return "", err
			case !ok:
				return api.BulkSkipNoPosition, nil
			case manager != nil && *manager == in.ManagerId:
				return api.BulkSkipSameManager, nil
			case !in.EffectiveFrom.After(from):
				return api.BulkSkipNotAfterCurrent, nil
			}
			return "", movePosition(ctx, tx, p.id, in.EffectiveFrom.Time, branch, dept, desig, &in.ManagerId)
		})
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.BulkAssignManager200JSONResponse{Body: out}, nil
}

// BulkMoveBranch moves the selected people to an active branch the caller covers, from a date.
func (h *Handlers) BulkMoveBranch(ctx context.Context, req api.BulkMoveBranchRequestObject) (api.BulkMoveBranchResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var out api.BulkActionResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, recordsManage); err != nil {
			return err
		}
		var covers bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_branch($1, id) FROM branches WHERE id = $2`, recordsManage, in.BranchId).Scan(&covers); errors.Is(err, pgx.ErrNoRows) || (err == nil && !covers) {
			return module.Invalid("/branchId", "not_found", "Choose a branch you manage records for.")
		} else if err != nil {
			return err
		}
		if err := branchActive(ctx, tx, "/branchId", in.BranchId); err != nil {
			return err
		}
		var err error
		out, err = bulkRun(ctx, tx, b, "move_branch", in.EmployeeIds, recordsManage, func(p bulkPerson) (api.BulkSkipReason, error) {
			if p.status == "exited" {
				return api.BulkSkipExited, nil
			}
			from, branch, dept, desig, manager, ok, err := currentPosition(ctx, tx, p.id)
			switch {
			case err != nil:
				return "", err
			case !ok:
				return api.BulkSkipNoPosition, nil
			case branch == in.BranchId:
				return api.BulkSkipSameBranch, nil
			case !in.EffectiveFrom.After(from):
				return api.BulkSkipNotAfterCurrent, nil
			}
			return "", movePosition(ctx, tx, p.id, in.EffectiveFrom.Time, in.BranchId, dept, desig, manager)
		})
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.BulkMoveBranch200JSONResponse{Body: out}, nil
}

// BulkRequestDocument asks the selected people to upload a document of a type, and tells them.
func (h *Handlers) BulkRequestDocument(ctx context.Context, req api.BulkRequestDocumentRequestObject) (api.BulkRequestDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	in := req.Body
	var out api.BulkActionResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, documentsManage); err != nil {
			return err
		}
		if !in.DocumentType.Valid() {
			return module.Invalid("/documentType", "unknown", "Choose a document type.")
		}
		var note *string
		if in.Note != nil {
			if t := strings.TrimSpace(*in.Note); t != "" {
				if len([]rune(t)) > 300 {
					return module.Invalid("/note", "length", "Keep the note to 300 characters.")
				}
				note = &t
			}
		}
		var told []string
		var err error
		out, err = bulkRun(ctx, tx, b, "document_request", in.EmployeeIds, documentsManage, func(p bulkPerson) (api.BulkSkipReason, error) {
			if p.status == "exited" {
				return api.BulkSkipExited, nil
			}
			var open bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employee_document_requests
				WHERE employee_id = $1 AND document_type = $2 AND fulfilled_at IS NULL)`, p.id, string(in.DocumentType)).Scan(&open); err != nil {
				return "", err
			}
			if open {
				return api.BulkSkipAlreadyRequested, nil
			}
			if _, err := tx.Exec(ctx, `INSERT INTO employee_document_requests (tenant_id, employee_id, document_type, note, requested_by)
				VALUES ($1, $2, $3, $4, $5)`, b.TenantID, p.id, string(in.DocumentType), note, b.UserID); err != nil {
				return "", err
			}
			told = append(told, p.id.String())
			return "", nil
		})
		if err != nil {
			return err
		}
		return module.Notify(ctx, tx, module.Notice{Type: "document.requested", Employees: told, Email: true})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.BulkRequestDocument200JSONResponse{Body: out}, nil
}

// BulkRevokeAccess disables sign-in for the selected people who have an exit date, as Disable
// sign-in (reason left_company): the account rules may still refuse one (the refusal is audited).
func (h *Handlers) BulkRevokeAccess(ctx context.Context, req api.BulkRevokeAccessRequestObject) (api.BulkRevokeAccessResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("employees: no body")
	}
	var out api.BulkActionResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		var err error
		out, err = bulkRun(ctx, tx, b, "revoke_access", req.Body.EmployeeIds, "", func(p bulkPerson) (api.BulkSkipReason, error) {
			if p.exitDate == nil {
				return api.BulkSkipNoExitDate, nil
			}
			if p.userID == nil {
				return api.BulkSkipNoAccount, nil
			}
			var kind string
			var reason *string
			var result *openapi_types.UUID
			if err := tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_set_user_status($1, 'disabled', 'left_company', NULL)`, *p.userID).
				Scan(&kind, &reason, &result); err != nil {
				return "", module.Translate(err)
			}
			switch kind {
			case "conflict":
				return api.BulkSkipAlreadyDisabled, nil
			case "refused", "invalidated":
				return api.BulkSkipRefused, nil
			}
			return "", nil
		})
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.BulkRevokeAccess200JSONResponse{Body: out}, nil
}

// ListMyDocumentRequests lists the documents HR asked the caller to upload, not yet added.
func (h *Handlers) ListMyDocumentRequests(ctx context.Context, _ api.ListMyDocumentRequestsRequestObject) (api.ListMyDocumentRequestsResponseObject, error) {
	out := api.DocumentRequestList{Data: []api.DocumentRequest{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT r.id, r.document_type, r.note, r.requested_at FROM employee_document_requests r
			JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
			WHERE e.user_id = $1 AND r.fulfilled_at IS NULL ORDER BY r.requested_at DESC, r.id DESC`, b.UserID)
		if err != nil {
			return err
		}
		out.Data, err = pgx.CollectRows(rows, func(r pgx.CollectableRow) (api.DocumentRequest, error) {
			var x api.DocumentRequest
			var t string
			err := r.Scan(&x.Id, &t, &x.Note, &x.RequestedAt)
			x.DocumentType = api.RequestableDocumentType(t)
			return x, err
		})
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyDocumentRequests200JSONResponse{Body: out}, nil
}
