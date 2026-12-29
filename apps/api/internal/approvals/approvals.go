// Package approvals serves the approvals inbox, an approval request, and decisions on steps
// (APR-001, APR-002, APR-006). Requests carry one step each for now (IMP-066 DEFAULT): the
// module that files a request names its approver. A decision settles the subject through
// that module: leave requests (leave.request), attendance corrections (attendance.correction),
// timesheet weeks, reimbursement claims, resignations (exit.resignation, IMP-124: approved
// only, with an optional proposed last working day) and bank account and PAN change requests
// (employee.bank_change, employee.pan_change; IMP-142: approval applies the change). IMP-158 adds the
// inbox's delegated and escalated steps, the overdue mark, and the settings and delegations
// (delegation.go).
package approvals

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"net/http"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/attendance"
	"github.com/hprabhash/acube-hrms/apps/api/internal/employees"
	"github.com/hprabhash/acube-hrms/apps/api/internal/exits"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/reimbursements"
	"github.com/hprabhash/acube-hrms/apps/api/internal/timesheets"
)

// Handlers serves the approval operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func (x problem) VisitListApprovalInboxResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitGetApprovalRequestResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitDecideApprovalStepResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitDecideApprovalsInBulkResponse(w http.ResponseWriter) error { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

const requestCols = `r.id, r.request_type, r.subject_id, r.status, r.submitted_at, r.decided_at, u.id, u.display_name`

func scanRequest(row pgx.Row) (api.ApprovalRequest, error) {
	var r api.ApprovalRequest
	var status string
	err := row.Scan(&r.Id, &r.RequestType, &r.SubjectId, &status, &r.SubmittedAt, &r.DecidedAt, &r.RequestedBy.Id, &r.RequestedBy.DisplayName)
	r.Status = api.ApprovalRequestStatus(status)
	return r, err
}

// steps fills each request's steps, in order.
func steps(ctx context.Context, tx db.Tx, rs []api.ApprovalRequest) error {
	if len(rs) == 0 {
		return nil
	}
	ids := make([]openapi_types.UUID, len(rs))
	at := map[openapi_types.UUID]int{}
	for i := range rs {
		ids[i], at[rs[i].Id] = rs[i].Id, i
		rs[i].Steps = []api.ApprovalStep{}
	}
	// IMP-158: a step's reminder and escalation (approval_step_events), when the caller may see them.
	rows, err := tx.Query(ctx, `SELECT s.approval_request_id, s.id, s.step_number, s.status, s.decided_at, s.comment,
		a.id, a.display_name, d.id, d.display_name,
		(SELECT e.created_at FROM approval_step_events e WHERE e.approval_step_id = s.id AND e.kind = 'reminded'),
		x.created_at, x.user_id, xu.display_name
		FROM approval_steps s JOIN users a ON a.tenant_id = s.tenant_id AND a.id = s.approver_user_id
		LEFT JOIN users d ON d.tenant_id = s.tenant_id AND d.id = s.decided_by_user_id
		LEFT JOIN approval_step_events x ON x.approval_step_id = s.id AND x.kind = 'escalated'
		LEFT JOIN users xu ON xu.tenant_id = x.tenant_id AND xu.id = x.user_id
		WHERE s.approval_request_id = ANY($1) ORDER BY s.step_number`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var req openapi_types.UUID
		var s api.ApprovalStep
		var status string
		var dID, xID *openapi_types.UUID
		var dName, xName *string
		if err := rows.Scan(&req, &s.Id, &s.StepNumber, &status, &s.DecidedAt, &s.Comment, &s.Approver.Id, &s.Approver.DisplayName, &dID, &dName,
			&s.RemindedAt, &s.EscalatedAt, &xID, &xName); err != nil {
			return err
		}
		s.Status = api.ApprovalStepStatus(status)
		if dID != nil && dName != nil {
			s.DecidedBy = &api.UserRef{Id: *dID, DisplayName: *dName}
		}
		if xID != nil && xName != nil {
			s.EscalatedTo = &api.UserRef{Id: *xID, DisplayName: *xName}
		}
		if s.RemindedAt != nil {
			s.RemindedAt = module.Ptr(s.RemindedAt.UTC())
		}
		if s.EscalatedAt != nil {
			s.EscalatedAt = module.Ptr(s.EscalatedAt.UTC())
		}
		rs[at[req]].Steps = append(rs[at[req]].Steps, s)
	}
	return rows.Err()
}

// acting fills, for the inbox, how the caller may decide each request's pending step (IMP-158), who
// delegated it to them, and whether it is overdue.
func acting(ctx context.Context, tx db.Tx, rs []api.ApprovalRequest) error {
	if len(rs) == 0 {
		return nil
	}
	ids := make([]openapi_types.UUID, len(rs))
	at := map[openapi_types.UUID]int{}
	for i := range rs {
		ids[i], at[rs[i].Id] = rs[i].Id, i
	}
	rows, err := tx.Query(ctx, `SELECT DISTINCT ON (s.approval_request_id) s.approval_request_id, app.approval_step_role(s.id),
		app.approval_step_overdue(s.id), a.id, a.display_name
		FROM approval_steps s JOIN users a ON a.tenant_id = s.tenant_id AND a.id = s.approver_user_id
		WHERE s.approval_request_id = ANY($1) AND s.status = 'pending' ORDER BY s.approval_request_id, s.step_number`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var req openapi_types.UUID
		var role *string
		var overdue *bool
		var by api.UserRef
		if err := rows.Scan(&req, &role, &overdue, &by.Id, &by.DisplayName); err != nil {
			return err
		}
		r := &rs[at[req]]
		r.Overdue = module.Ptr(overdue != nil && *overdue)
		if role != nil {
			r.ActingAs = module.Ptr(api.ApprovalRequestActingAs(*role))
			if *role == "delegate" {
				r.DelegatedBy = &by
			}
		}
	}
	return rows.Err()
}

func readRequest(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.ApprovalRequest, error) {
	r, err := scanRequest(tx.QueryRow(ctx, `SELECT `+requestCols+` FROM approval_requests r
		JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.requested_by_user_id WHERE r.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return r, module.NotFound()
	}
	if err != nil {
		return r, err
	}
	rs := []api.ApprovalRequest{r}
	err = steps(ctx, tx, rs)
	return rs[0], err
}

type cursor struct {
	T time.Time `json:"t"`
	I string    `json:"i"`
}

func decodeCursor(s *string) (*cursor, *openapi_types.UUID, error) {
	if s == nil {
		return nil, nil, nil
	}
	bad := module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	b, err := base64.RawURLEncoding.DecodeString(*s)
	var c cursor
	if err != nil || json.Unmarshal(b, &c) != nil || c.T.IsZero() {
		return nil, nil, bad
	}
	var id openapi_types.UUID
	if id.UnmarshalText([]byte(c.I)) != nil {
		return nil, nil, bad
	}
	return &c, &id, nil
}

func (h *Handlers) ListApprovalInbox(ctx context.Context, req api.ListApprovalInboxRequestObject) (api.ListApprovalInboxResponseObject, error) {
	out := api.ApprovalRequestPage{Data: []api.ApprovalRequest{}}
	limit := 25
	if l := req.Params.Limit; l != nil && *l >= 1 {
		limit = min(*l, 100)
	}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		c, id, err := decodeCursor(req.Params.Cursor)
		if err != nil {
			return err
		}
		args := []any{b.UserID, limit + 1}
		after := ""
		if c != nil {
			args = append(args, c.T, *id)
			after = ` AND (r.submitted_at, r.id) > ($3, $4)`
		}
		rows, err := tx.Query(ctx, `SELECT `+requestCols+` FROM approval_requests r
			JOIN users u ON u.tenant_id = r.tenant_id AND u.id = r.requested_by_user_id
			WHERE r.status = 'pending' AND EXISTS (SELECT 1 FROM approval_steps s WHERE s.approval_request_id = r.id AND s.status = 'pending'
			      AND (s.approver_user_id = $1 OR app.approval_step_role(s.id) IN ('escalated', 'delegate')))`+after+`
			ORDER BY r.submitted_at, r.id LIMIT $2`, args...)
		if err != nil {
			return err
		}
		for rows.Next() {
			r, err := scanRequest(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out.Data = append(out.Data, r)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		out.Page.Limit = limit
		if len(out.Data) > limit {
			last := out.Data[limit-1]
			out.Data = out.Data[:limit]
			bs, _ := json.Marshal(cursor{T: last.SubmittedAt, I: last.Id.String()})
			out.Page.NextCursor = module.Ptr(base64.RawURLEncoding.EncodeToString(bs))
		}
		if err := steps(ctx, tx, out.Data); err != nil {
			return err
		}
		return acting(ctx, tx, out.Data)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListApprovalInbox200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetApprovalRequest(ctx context.Context, req api.GetApprovalRequestRequestObject) (api.GetApprovalRequestResponseObject, error) {
	var r api.ApprovalRequest
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		r, err = readRequest(ctx, tx, req.RequestId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetApprovalRequest200JSONResponse{Body: r}, nil
}

// lockSubject locks the record behind an approval request, by its type.
func lockSubject(ctx context.Context, tx db.Tx, reqType string, id openapi_types.UUID) error {
	switch reqType {
	case leave.RequestType:
		return leave.Lock(ctx, tx, id)
	case leave.WFHRequestType:
		return leave.LockWFH(ctx, tx, id)
	case attendance.CompOffRequestType:
		return attendance.LockCompOff(ctx, tx, id)
	case attendance.OnDutyRequestType:
		return attendance.LockOnDuty(ctx, tx, id)
	case attendance.RequestType:
		return attendance.Lock(ctx, tx, id)
	case timesheets.RequestType:
		return timesheets.Lock(ctx, tx, id)
	case reimbursements.RequestType:
		return reimbursements.Lock(ctx, tx, id)
	case exits.RequestType:
		return exits.Lock(ctx, tx, id)
	case employees.BankChangeType, employees.PanChangeType, employees.DetailChangeType:
		return employees.LockChange(ctx, tx, id)
	}
	return nil
}

// settleSubject records the decision on the record behind an approval request. lwd is the last
// working day an approver proposes on a resignation (exit.resignation) only.
func settleSubject(ctx context.Context, tx db.Tx, b db.Binding, reqType string, id openapi_types.UUID, approve bool, comment *string, lwd *time.Time) error {
	switch reqType {
	case exits.RequestType:
		return exits.Settle(ctx, tx, b, id, approve, lwd)
	case leave.RequestType:
		return leave.Settle(ctx, tx, id, approve, comment)
	case leave.WFHRequestType:
		return leave.SettleWFH(ctx, tx, id, approve, comment)
	case attendance.CompOffRequestType:
		return attendance.SettleCompOff(ctx, tx, id, approve, comment)
	case attendance.OnDutyRequestType:
		return attendance.SettleOnDuty(ctx, tx, id, approve, comment)
	case attendance.RequestType:
		return attendance.Settle(ctx, tx, id, approve, comment)
	case timesheets.RequestType:
		return timesheets.Settle(ctx, tx, id, approve, comment)
	case reimbursements.RequestType:
		return reimbursements.Settle(ctx, tx, id, approve, comment)
	case employees.BankChangeType, employees.PanChangeType, employees.DetailChangeType:
		return employees.SettleChange(ctx, tx, b, id, approve, comment)
	}
	return nil
}

// notifyDecision tells the requester that their request was decided (IMP-135): leave, work
// from home (KL-124), attendance corrections and timesheets by outcome; a claim's manager step (a rejection is final,
// an approval passes it to payroll); a resignation, a mandatory email.
func notifyDecision(ctx context.Context, tx db.Tx, reqType string, id openapi_types.UUID, requester string, approve bool) error {
	n := module.Notice{Users: []string{requester}, Email: true}
	pick := func(yes, no string) string {
		if approve {
			return yes
		}
		return no
	}
	switch reqType {
	case leave.RequestType:
		n.Type = pick("leave.approved", "leave.rejected")
	case leave.WFHRequestType:
		n.Type = pick("wfh.approved", "wfh.rejected") // KL-124
	case attendance.CompOffRequestType:
		n.Type = pick("comp_off.approved", "comp_off.rejected") // Z-30b
	case attendance.OnDutyRequestType:
		n.Type = pick("on_duty.approved", "on_duty.rejected") // UX-A-034, D-82
	case attendance.RequestType:
		n.Type = pick("attendance.correction_approved", "attendance.correction_rejected")
	case timesheets.RequestType:
		n.Type = pick("timesheet.approved", "timesheet.rejected")
		var week time.Time
		if err := tx.QueryRow(ctx, `SELECT w.week_start FROM timesheet_weeks w JOIN approval_requests r ON r.tenant_id = w.tenant_id AND r.subject_id = w.id
			WHERE r.id = $1`, id).Scan(&week); err != nil {
			return err
		}
		n.Params = map[string]string{"date": module.DateTitle(week)}
	case reimbursements.RequestType:
		n.Type = pick("claim.manager_approved", "claim.rejected")
		if approve {
			if err := reimbursements.NotifyPayroll(ctx, tx, requester); err != nil {
				return err
			}
		}
	case exits.RequestType:
		n.Type = "exit.resignation_decided"
	case employees.BankChangeType, employees.PanChangeType, employees.DetailChangeType:
		n.Type = employees.ChangeNotice(approve)
	default:
		return nil
	}
	return module.Notify(ctx, tx, n)
}

func (h *Handlers) DecideApprovalStep(ctx context.Context, req api.DecideApprovalStepRequestObject) (api.DecideApprovalStepResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("approvals: no body")
	}
	var r api.ApprovalRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		comment, err := decisionComment(req.Body.Comment, req.Body.Decision == api.ApprovalDecisionDecisionApprove)
		if err != nil {
			return err
		}
		if err := decide(ctx, tx, b, req.RequestId, req.StepId, req.Body.Decision == api.ApprovalDecisionDecisionApprove, comment, req.Body.LastWorkingDay, false); err != nil {
			return err
		}
		r, err = readRequest(ctx, tx, req.RequestId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.DecideApprovalStep200JSONResponse{Body: r}, nil
}

// decisionComment checks a decision's comment: at most 2,000 characters, and needed to reject.
func decisionComment(c *string, approve bool) (*string, error) {
	var comment *string
	if c != nil {
		if s := strings.TrimSpace(*c); s != "" {
			if len([]rune(s)) > 2000 {
				return nil, module.Invalid("/comment", "invalid", "Keep the comment to 2,000 characters.")
			}
			comment = &s
		}
	}
	if !approve && comment == nil {
		return nil, module.Invalid("/comment", "required", "Say why you are rejecting the request.")
	}
	return comment, nil
}

// bulkTypes are the request types decided in bulk (Z-31b; D-21).
var bulkTypes = map[string]bool{leave.RequestType: true, leave.WFHRequestType: true, attendance.OnDutyRequestType: true, timesheets.RequestType: true,
	attendance.RequestType: true}

// decide decides one step as the caller, for the single and the bulk decision. In bulk (Z-31b) it
// refuses other request types and leave with a missing certificate, and audits with bulk true.
func decide(ctx context.Context, tx db.Tx, b db.Binding, requestID, stepID openapi_types.UUID, approve bool, comment *string,
	lastWorkingDay *openapi_types.Date, bulk bool,
) error {
	var requester, approver openapi_types.UUID
	var reqType, reqStatus, stepStatus string
	err := tx.QueryRow(ctx, `SELECT r.requested_by_user_id, r.request_type, r.status, s.approver_user_id, s.status
		FROM approval_requests r JOIN approval_steps s ON s.tenant_id = r.tenant_id AND s.approval_request_id = r.id
		WHERE r.id = $1 AND s.id = $2`, requestID, stepID).Scan(&requester, &reqType, &reqStatus, &approver, &stepStatus)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.NotFound()
	}
	if err != nil {
		return err
	}
	// IMP-158: the step's approver, the HR holder it was escalated to, or the approver's delegate
	// today (never a bank or PAN change) may decide it; never the requester (APR-006).
	var role *string
	if err := tx.QueryRow(ctx, `SELECT app.approval_step_role($1)`, stepID).Scan(&role); err != nil {
		return err
	}
	if requester.String() == b.UserID || role == nil {
		return module.Refuse(httpx.Forbidden())
	}
	// An escalation goes to a holder of the module's manage code; the approver and a delegate
	// decide approvals (a leave.manage holder named as the fallback approver may decide leave too).
	if *role != "escalated" {
		if err := module.Need(ctx, tx, "approvals.decide"); err != nil {
			if err2 := module.Need(ctx, tx, "leave.manage"); err2 != nil {
				return err
			}
		}
	}
	// A resignation's manager step (IMP-124) is accepted, never rejected, perhaps with another
	// last working day; no other request takes a day.
	var lwd *time.Time
	if lastWorkingDay != nil {
		if reqType != exits.RequestType {
			return module.Invalid("/lastWorkingDay", "not_applicable", "Only a resignation takes a last working day.")
		}
		d := lastWorkingDay.Time
		if err := exits.CheckLastWorkingDay(ctx, tx, d); err != nil {
			return err
		}
		lwd = &d
	}
	if reqType == exits.RequestType && !approve {
		return module.Invalid("/decision", "not_rejectable", "A resignation is accepted, not rejected; propose another last working day instead.")
	}
	// Z-31b (D-21): in bulk only leave, work from home, timesheet weeks and corrections; never
	// bank or PAN changes, claims, resignations or compensatory off.
	if bulk && !bulkTypes[reqType] {
		return module.Conflict("not_bulk", "This kind of request is decided one at a time")
	}
	// Lock the subject first, in the order cancelling uses (leave request, then approval
	// rows), so a cancel and a decision never deadlock (review CL-S10-1 #4).
	if err := lockSubject(ctx, tx, reqType, requestID); err != nil {
		return err
	}
	if stepStatus != "pending" || reqStatus != "pending" {
		return module.Conflict("already_decided", "This step has already been decided or the request was withdrawn")
	}
	// Z-31b (D-21): leave with a missing certificate is never decided in bulk.
	if bulk && reqType == leave.RequestType {
		missing, err := leave.CertificateMissing(ctx, tx, requestID)
		if err != nil {
			return err
		}
		if missing {
			return module.Conflict("certificate_missing", "The certificate is missing; open the request to decide it")
		}
	}
	// Z-31a (D-21): one person never decides two steps of a request, whatever their role.
	var decidedOther bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM approval_steps WHERE approval_request_id = $1 AND id <> $2 AND decided_by_user_id = $3)`,
		requestID, stepID, b.UserID).Scan(&decidedOther); err != nil {
		return err
	}
	if decidedOther {
		return module.Conflict("decided_other_step", "You decided another step of this request; someone else decides this one")
	}
	status := "rejected"
	if approve {
		status = "approved"
	}
	// The pending guards make a concurrent decision or withdrawal a conflict, not a double decision.
	stale := module.Conflict("already_decided", "This step has already been decided or the request was withdrawn")
	tag, err := tx.Exec(ctx, `UPDATE approval_steps SET status = $2, decided_by_user_id = $3, decided_at = now(), comment = $4 WHERE id = $1 AND status = 'pending'`,
		stepID, status, b.UserID, comment)
	if err != nil {
		return err
	}
	if tag.RowsAffected() != 1 {
		return stale
	}
	// Z-31a (D-21): an approved first step may add HR's second step, as the request's type and
	// the company's settings ask; the request then waits for it.
	if approve {
		var hr *openapi_types.UUID
		if err := tx.QueryRow(ctx, `SELECT app.approval_add_hr_step($1)`, requestID).Scan(&hr); err != nil {
			return err
		}
	}
	// A request is decided when a step rejects it or no step is left open.
	var open bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM approval_steps WHERE approval_request_id = $1 AND status = 'pending')`, requestID).Scan(&open); err != nil {
		return err
	}
	if !approve || !open {
		tag, err := tx.Exec(ctx, `UPDATE approval_requests SET status = $2, decided_at = now() WHERE id = $1 AND status = 'pending'`, requestID, status)
		if err != nil {
			return err
		}
		if tag.RowsAffected() != 1 {
			return stale
		}
		if err := settleSubject(ctx, tx, b, reqType, requestID, approve, comment, lwd); err != nil {
			return err
		}
		if err := notifyDecision(ctx, tx, reqType, requestID, requester.String(), approve); err != nil {
			return err
		}
	}
	if bulk {
		return db.RecordAuditDetails(ctx, tx, b, "approval.step_decided", "approval_request", requestID.String(), httpx.RequestIDFrom(ctx), map[string]string{"bulk": "true"})
	}
	return db.RecordAudit(ctx, tx, b, "approval.step_decided", "approval_request", requestID.String(), httpx.RequestIDFrom(ctx))
}

// DecideApprovalsInBulk decides up to 50 steps with one decision (Z-31b; D-21): each in its own
// transaction, so one refusal never stops the others, and each audited and told separately.
func (h *Handlers) DecideApprovalsInBulk(ctx context.Context, req api.DecideApprovalsInBulkRequestObject) (api.DecideApprovalsInBulkResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("approvals: no body")
	}
	approve := req.Body.Decision == api.ApprovalBulkDecisionDecisionApprove
	comment, err := decisionComment(req.Body.Comment, approve)
	if err != nil {
		p, _, err := answer(ctx, err)
		return p, err
	}
	var out api.ApprovalBulkResult
	out.Data = make([]struct {
		Code      *string                           `json:"code"`
		Message   *string                           `json:"message"`
		Outcome   api.ApprovalBulkResultDataOutcome `json:"outcome"`
		RequestId openapi_types.UUID                `json:"requestId"`
		StepId    openapi_types.UUID                `json:"stepId"`
	}, len(req.Body.Items))
	for i, it := range req.Body.Items {
		o := &out.Data[i]
		o.RequestId, o.StepId, o.Outcome = it.RequestId, it.StepId, api.ApprovalBulkResultDataOutcomeDecided
		err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
			return decide(ctx, tx, b, it.RequestId, it.StepId, approve, comment, nil, true)
		})
		if err == nil {
			continue
		}
		p, ok, err := module.Respond(ctx, err)
		if !ok {
			// Items before this one are decided and stay so; the caller sees the failure and reloads.
			return nil, err
		}
		msg := p.P.Title
		if len(p.P.Errors) > 0 {
			msg = p.P.Errors[0].Message
		}
		o.Outcome, o.Code, o.Message = api.ApprovalBulkResultDataOutcomeRefused, module.Ptr(p.P.Code), module.Ptr(msg)
	}
	return api.DecideApprovalsInBulk200JSONResponse{Body: out}, nil
}
