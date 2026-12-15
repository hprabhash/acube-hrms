// Package onboarding serves onboarding (HR-006; IMP-121): HR adds a new joiner, who is an employee
// record in status onboarding, keeps their checklist (a copy of the company's template), reminds
// them, verifies their documents and moves them forward one stage at a time until they join, or
// withdraws them; IT ticks IT's items and payroll reads the payroll items; the joiner ticks their
// own. Readiness and what needs attention are computed from the data with the company's settings.
// Stages, the checklist, the thresholds and the joining status are provisional defaults
// (BR-ONB-001; IMPLEMENTATION_DECISIONS "IMP-121 and IMP-122"). Emails and reminders are only
// recorded: delivery waits for the notification unit (KL-108). Document uploads wait for IMP-119.
package onboarding

import (
	"context"
	"errors"
	"math"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	codeManage = "onboarding.manage"
	codeIT     = "onboarding.it"
	codeView   = "onboarding.view"
)

// Handlers serves the onboarding operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func (x problem) VisitGetOnboardingOverviewResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitCreateOnboardingResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitGetOnboardingSettingsResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitUpdateOnboardingSettingsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetOnboardingResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitUpdateOnboardingResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitAdvanceOnboardingResponse(w http.ResponseWriter) error      { return x.Write(w) }
func (x problem) VisitWithdrawOnboardingResponse(w http.ResponseWriter) error     { return x.Write(w) }
func (x problem) VisitRemindOnboardingResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitChangeOnboardingItemResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitGetMyOnboardingResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitChangeMyOnboardingItemResponse(w http.ResponseWriter) error { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, id string) error {
	return db.RecordAudit(ctx, tx, b, action, "onboarding", id, httpx.RequestIDFrom(ctx))
}

func auditDetails(ctx context.Context, tx db.Tx, b db.Binding, action, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, "onboarding", id, httpx.RequestIDFrom(ctx), details)
}

// needAny refuses with 403 unless the caller may use one of the codes now (for some branch; row
// security narrows the joiners to the branches the grant covers).
func needAny(ctx context.Context, tx db.Tx, codes ...string) error {
	for _, c := range codes {
		ok, err := db.HasPermission(ctx, tx, c)
		if err != nil {
			return err
		}
		if ok {
			return nil
		}
	}
	return module.Refuse(httpx.Forbidden())
}

// needAll refuses with 403 unless the caller holds onboarding.manage for all branches.
func needAll(ctx context.Context, tx db.Tx) error {
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, codeManage).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// etag is a version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag; a malformed one is stale (412). zero
// allows "0", the version of settings never saved.
func parseVersion(ifMatch string, zero bool) (int, error) {
	s := strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`)
	n, err := strconv.Atoi(s)
	if err != nil || n < 0 || (n == 0 && !zero) {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// companyToday is the company's business date, as app.company_today computes it.
const companyToday = `(SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t)`

func today(ctx context.Context, tx db.Tx) (time.Time, error) {
	var d time.Time
	err := tx.QueryRow(ctx, `SELECT `+companyToday).Scan(&d)
	return d, err
}

func days(from, to time.Time) int {
	return int(math.Round(to.Sub(from).Hours() / 24))
}

// name is how a person (employees aliased a) is shown.
func name(a string) string {
	return `coalesce(nullif(btrim(` + a + `.preferred_name), ''), ` + a + `.first_name || ' ' || ` + a + `.last_name)`
}

// ---- Cards ----

// cardSelect reads a joiner as the pipeline shows them: their position on the joining date (or
// today, once passed), manager and buddy.
const cardSelect = `SELECT o.id, e.id, e.employee_code, ` + `coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name)` + `,
	dg.id, dg.name, br.id, br.name, dp.id, dp.name, e.joining_date, o.stage,
	m.id, m.employee_code, ` + `coalesce(nullif(btrim(m.preferred_name), ''), m.first_name || ' ' || m.last_name)` + `,
	bd.id, bd.employee_code, ` + `coalesce(nullif(btrim(bd.preferred_name), ''), bd.first_name || ' ' || bd.last_name)` + `,
	o.blocker_note, o.last_reminded_at, o.created_at
	FROM onboardings o
	JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
	LEFT JOIN LATERAL (SELECT p.* FROM employee_positions p WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
	    AND p.effective_from <= greatest(` + companyToday + `, e.joining_date) ORDER BY p.effective_from DESC LIMIT 1) p ON true
	LEFT JOIN designations dg ON dg.tenant_id = p.tenant_id AND dg.id = p.designation_id
	LEFT JOIN branches br ON br.tenant_id = p.tenant_id AND br.id = p.branch_id
	LEFT JOIN departments dp ON dp.tenant_id = p.tenant_id AND dp.id = p.department_id
	LEFT JOIN employees m ON m.tenant_id = p.tenant_id AND m.id = p.reporting_manager_id
	LEFT JOIN employees bd ON bd.tenant_id = o.tenant_id AND bd.id = o.buddy_employee_id `

// row is a card as read, before progress and readiness.
type row struct {
	card    api.OnboardingCard
	created time.Time
}

func scanCards(rows pgx.Rows) ([]row, error) {
	defer rows.Close()
	out := []row{}
	for rows.Next() {
		var r row
		c := &r.card
		var mID, bID *openapi_types.UUID
		var mCode, mName, bCode, bName *string
		var dgID, brID, dpID *openapi_types.UUID
		var dgName, brName, dpName *string
		var joining time.Time
		var stage string
		if err := rows.Scan(&c.Id, &c.Employee.Id, &c.Employee.EmployeeCode, &c.Employee.DisplayName,
			&dgID, &dgName, &brID, &brName, &dpID, &dpName, &joining, &stage,
			&mID, &mCode, &mName, &bID, &bCode, &bName, &c.BlockerNote, &c.LastRemindedAt, &r.created); err != nil {
			return nil, err
		}
		c.Designation, c.Branch, c.Department = ref(dgID, dgName), ref(brID, brName), ref(dpID, dpName)
		c.JoiningDate, c.Stage = openapi_types.Date{Time: joining}, api.OnboardingStage(stage)
		if mID != nil {
			c.Manager = &api.PersonRef{Id: *mID, EmployeeCode: *mCode, DisplayName: *mName}
		}
		if bID != nil {
			c.Buddy = &api.PersonRef{Id: *bID, EmployeeCode: *bCode, DisplayName: *bName}
		}
		out = append(out, r)
	}
	return out, rows.Err()
}

func ref(id *openapi_types.UUID, n *string) api.Ref {
	if id == nil || n == nil {
		return api.Ref{}
	}
	return api.Ref{Id: *id, Name: *n}
}

// counts are an onboarding's items, over the items the caller may read (app.onboarding_counts,
// scoped by 00054: IT's items for onboarding.it, the payroll items for onboarding.view), so an IT
// or payroll reader's progress, readiness, figures and attention rows describe only their items.
type counts struct {
	done, total                          map[string]int
	joinerPending, itPending, docPending int
	lastDone                             *time.Time
}

func (c counts) all() (done, total int) {
	for g, n := range c.total {
		total += n
		done += c.done[g]
	}
	return done, total
}

// loadCounts reads the counts of every onboarding the caller can see, or of one.
func loadCounts(ctx context.Context, tx db.Tx, one *openapi_types.UUID) (map[openapi_types.UUID]*counts, error) {
	rows, err := tx.Query(ctx, `SELECT o.id, c.item_group, c.owner, c.done, c.total, c.last_done_at
		FROM onboardings o CROSS JOIN LATERAL app.onboarding_counts(o.id) c WHERE $1::uuid IS NULL OR o.id = $1`, one)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := map[openapi_types.UUID]*counts{}
	for rows.Next() {
		var id openapi_types.UUID
		var group, owner string
		var done, total int
		var last *time.Time
		if err := rows.Scan(&id, &group, &owner, &done, &total, &last); err != nil {
			return nil, err
		}
		c := out[id]
		if c == nil {
			c = &counts{done: map[string]int{}, total: map[string]int{}}
			out[id] = c
		}
		c.done[group] += done
		c.total[group] += total
		switch owner {
		case "joiner":
			c.joinerPending += total - done
		case "it":
			c.itPending += total - done
		}
		if group == "documents" {
			c.docPending += total - done
		}
		if last != nil && (c.lastDone == nil || last.After(*c.lastDone)) {
			c.lastDone = last
		}
	}
	return out, rows.Err()
}

var groupOrder = []api.OnboardingItemGroup{"documents", "payroll", "day_one"}

func progress(c *counts) api.OnboardingProgress {
	p := api.OnboardingProgress{Groups: []api.OnboardingGroupProgress{}}
	if c == nil {
		c = &counts{done: map[string]int{}, total: map[string]int{}}
	}
	for _, g := range groupOrder {
		p.Groups = append(p.Groups, api.OnboardingGroupProgress{Group: g, Done: c.done[string(g)], Total: c.total[string(g)]})
	}
	p.Done, p.Total = c.all()
	if p.Total > 0 {
		p.Percent = p.Done * 100 / p.Total
	}
	return p
}

// readiness applies the company's thresholds (BR-ONB-001 defaults: at risk within 7 days below
// 80% done, behind within 14 days below 50%).
func readiness(stage api.OnboardingStage, daysTo, percent int, th api.OnboardingThresholds) api.OnboardingReadiness {
	switch stage {
	case "joined":
		return "joined"
	case "withdrawn":
		return "withdrawn"
	}
	if daysTo <= th.AtRiskDays && percent < th.AtRiskPercent {
		return "at_risk"
	}
	if daysTo <= th.BehindDays && percent < th.BehindPercent {
		return "behind"
	}
	return "on_track"
}

// finish completes a card from its counts, today and the thresholds.
func finish(r *row, c *counts, now time.Time, th api.OnboardingThresholds) {
	r.card.DaysToJoining = days(now, r.card.JoiningDate.Time)
	r.card.Progress = progress(c)
	r.card.Readiness = readiness(r.card.Stage, r.card.DaysToJoining, r.card.Progress.Percent, th)
}

// ---- The pipeline ----

func (h *Handlers) GetOnboardingOverview(ctx context.Context, _ api.GetOnboardingOverviewRequestObject) (api.GetOnboardingOverviewResponseObject, error) {
	out := api.OnboardingOverview{Calendar: []api.OnboardingCard{}, Attention: []api.OnboardingAttention{}, Board: []api.OnboardingColumn{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAny(ctx, tx, codeManage, codeIT, codeView); err != nil {
			return err
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		out.Today = openapi_types.Date{Time: now}
		s, err := loadSettings(ctx, tx)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, cardSelect+`WHERE o.stage <> 'withdrawn' ORDER BY e.joining_date, lower(e.first_name), e.employee_code`)
		if err != nil {
			return err
		}
		list, err := scanCards(rows)
		if err != nil {
			return err
		}
		cs, err := loadCounts(ctx, tx, nil)
		if err != nil {
			return err
		}
		overview(&out, list, cs, now, s.th)
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetOnboardingOverview200JSONResponse{Body: out}, nil
}

// overview fills the key figures, the calendar, the attention list and the board.
func overview(out *api.OnboardingOverview, list []row, cs map[openapi_types.UUID]*counts, now time.Time, th api.OnboardingThresholds) {
	columns := map[api.OnboardingStage]*api.OnboardingColumn{}
	for _, st := range []api.OnboardingStage{"offer_accepted", "documents", "it_setup", "joined"} {
		out.Board = append(out.Board, api.OnboardingColumn{Stage: st, Data: []api.OnboardingCard{}})
	}
	for i := range out.Board { // after the appends: a pointer taken while appending may be left behind
		columns[out.Board[i].Stage] = &out.Board[i]
	}
	var ready, readyDays int
	window := th.CalendarWeeks * 7
	for i := range list {
		r := &list[i]
		c := cs[r.card.Id]
		finish(r, c, now, th)
		card := r.card
		open := card.Stage != "joined"
		if card.JoiningDate.Year() == now.Year() && card.JoiningDate.Month() == now.Month() {
			out.Kpis.JoiningThisMonth++
		}
		if c != nil && card.Progress.Total > 0 && card.Progress.Done == card.Progress.Total && c.lastDone != nil {
			ready++
			readyDays += max(0, int(math.Round(c.lastDone.Sub(r.created).Hours()/24)))
		}
		if card.Stage == "joined" {
			if card.DaysToJoining >= -7 {
				col := columns["joined"]
				col.Data = append(col.Data, card)
			}
			continue
		}
		col := columns[card.Stage]
		col.Data = append(col.Data, card)
		if !open {
			continue
		}
		if card.DaysToJoining >= 0 {
			switch {
			case out.Kpis.NextJoiningDate == nil:
				out.Kpis.NextJoiningDate = &openapi_types.Date{Time: card.JoiningDate.Time}
				out.Kpis.NextJoiningCount = 1
			case out.Kpis.NextJoiningDate.Equal(card.JoiningDate.Time):
				out.Kpis.NextJoiningCount++
			}
		}
		if c != nil && c.docPending > 0 {
			out.Kpis.DocumentsPending += c.docPending
			out.Kpis.DocumentsPendingJoiners++
		}
		if c != nil && c.itPending > 0 && card.DaysToJoining <= window {
			out.Kpis.ItSetupsDue++
		}
		if card.DaysToJoining <= window {
			out.Calendar = append(out.Calendar, card)
		}
		attend := func(kind api.OnboardingAttentionKind, pending int, note *string) {
			out.Attention = append(out.Attention, api.OnboardingAttention{Kind: kind, OnboardingId: card.Id, Employee: card.Employee,
				JoiningDate: card.JoiningDate, DaysToJoining: card.DaysToJoining, Pending: pending, Note: note})
		}
		if c != nil && c.joinerPending > 0 && card.DaysToJoining <= th.AttentionDays {
			attend("joiner_items_pending", c.joinerPending, nil)
		}
		if c != nil && c.itPending > 0 && card.DaysToJoining <= th.ItDueDays {
			attend("it_items_pending", c.itPending, nil)
		}
		if card.Buddy == nil {
			attend("no_buddy", 0, nil)
		}
		if card.BlockerNote != nil {
			attend("blocker", 0, card.BlockerNote)
		}
	}
	for i := range out.Board {
		out.Board[i].Count = len(out.Board[i].Data)
	}
	if ready > 0 {
		out.Kpis.AverageDaysToReady = module.Ptr(int(math.Round(float64(readyDays) / float64(ready))))
	}
	sort.SliceStable(out.Attention, func(i, j int) bool { return out.Attention[i].DaysToJoining < out.Attention[j].DaysToJoining })
}

// ---- One onboarding ----

// caps are what the caller may do with one joiner's items.
type caps struct{ manage, it, joiner bool }

func loadCaps(ctx context.Context, tx db.Tx, employee openapi_types.UUID) (caps, error) {
	var c caps
	err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_joiner($2, $1), app.bound_user_covers_joiner($3, $1), app.bound_user_is_employee($1)`,
		employee, codeManage, codeIT).Scan(&c.manage, &c.it, &c.joiner)
	return c, err
}

// mayMark: the joiner's items by the joiner or a manager, HR's by a manager, IT's by IT; not a
// verified item; not once withdrawn.
func (c caps) mayMark(owner, state, stage string) bool {
	if stage == "withdrawn" || state == "verified" {
		return false
	}
	switch owner {
	case "joiner":
		return c.joiner || c.manage
	case "hr":
		return c.manage
	case "it":
		return c.it
	}
	return false
}

// mayVerify: a manager who is not the joiner, a done item that needs it.
func (c caps) mayVerify(needs bool, state, stage string) bool {
	return stage != "withdrawn" && needs && state == "done" && c.manage && !c.joiner
}

const itemSelect = `SELECT i.key, i.item_group, i.title, i.detail, i.owner, i.needs_verification, i.state,
	i.done_at, du.display_name, i.verified_at, vu.display_name
	FROM onboarding_items i
	LEFT JOIN users du ON du.tenant_id = i.tenant_id AND du.id = i.done_by
	LEFT JOIN users vu ON vu.tenant_id = i.tenant_id AND vu.id = i.verified_by
	WHERE i.onboarding_id = $1 `

func loadItems(ctx context.Context, tx db.Tx, onboarding openapi_types.UUID, key *string, c caps, stage string) ([]api.OnboardingItem, error) {
	rows, err := tx.Query(ctx, itemSelect+`AND ($2::text IS NULL OR i.key = $2) ORDER BY i.position, i.key`, onboarding, key)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.OnboardingItem{}
	for rows.Next() {
		var it api.OnboardingItem
		var group, owner, state string
		if err := rows.Scan(&it.Key, &group, &it.Title, &it.Detail, &owner, &it.NeedsVerification, &state,
			&it.DoneAt, &it.DoneBy, &it.VerifiedAt, &it.VerifiedBy); err != nil {
			return nil, err
		}
		it.Group, it.Owner, it.State = api.OnboardingItemGroup(group), api.OnboardingItemOwner(owner), api.OnboardingItemState(state)
		it.CanMark, it.CanVerify = c.mayMark(owner, state, stage), c.mayVerify(it.NeedsVerification, state, stage)
		out = append(out, it)
	}
	return out, rows.Err()
}

// loadOnboarding reads one onboarding in full (404 when the caller cannot see it). The offered CTC
// is read only when withCTC (row security shows it to managers and salary readers only).
func loadOnboarding(ctx context.Context, tx db.Tx, id openapi_types.UUID, withCTC bool) (api.Onboarding, error) {
	var x api.Onboarding
	rows, err := tx.Query(ctx, cardSelect+`WHERE o.id = $1`, id)
	if err != nil {
		return x, err
	}
	list, err := scanCards(rows)
	if err != nil {
		return x, err
	}
	if len(list) == 0 {
		return x, module.NotFound()
	}
	now, err := today(ctx, tx)
	if err != nil {
		return x, err
	}
	s, err := loadSettings(ctx, tx)
	if err != nil {
		return x, err
	}
	cs, err := loadCounts(ctx, tx, &id)
	if err != nil {
		return x, err
	}
	r := list[0]
	finish(&r, cs[id], now, s.th)
	c := r.card
	x.Id, x.Employee, x.Designation, x.Branch, x.Department = c.Id, c.Employee, c.Designation, c.Branch, c.Department
	x.JoiningDate, x.DaysToJoining, x.Stage, x.Readiness, x.Progress = c.JoiningDate, c.DaysToJoining, c.Stage, c.Readiness, c.Progress
	x.Manager, x.Buddy, x.BlockerNote, x.LastRemindedAt = c.Manager, c.Buddy, c.BlockerNote, c.LastRemindedAt
	var partnerID *openapi_types.UUID
	var partnerName *string
	var version int
	if err := tx.QueryRow(ctx, `SELECT o.personal_email, e.work_email, e.user_id IS NOT NULL, o.welcome_requested_at, o.reminder_count,
			o.joined_at, o.withdrawn_at, o.withdrawn_reason, u.id, u.display_name, o.created_at, o.updated_at, o.version
		FROM onboardings o JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
		LEFT JOIN users u ON u.tenant_id = o.tenant_id AND u.id = o.created_by
		WHERE o.id = $1`, id).Scan(&x.PersonalEmail, &x.WorkEmail, &x.HasSignIn, &x.WelcomeRequestedAt, &x.ReminderCount,
		&x.JoinedAt, &x.WithdrawnAt, &x.WithdrawnReason, &partnerID, &partnerName, &x.CreatedAt, &x.UpdatedAt, &version); err != nil {
		return x, err
	}
	if partnerID != nil && partnerName != nil {
		x.HrPartner = &api.UserRef{Id: *partnerID, DisplayName: *partnerName}
	}
	x.Version = etag(version)
	cp, err := loadCaps(ctx, tx, c.Employee.Id)
	if err != nil {
		return x, err
	}
	if x.Items, err = loadItems(ctx, tx, id, nil, cp, string(c.Stage)); err != nil {
		return x, err
	}
	if withCTC {
		var ctc string
		err := tx.QueryRow(ctx, `SELECT ctc_offered::text FROM onboarding_offers WHERE onboarding_id = $1`, id).Scan(&ctc)
		switch {
		case errors.Is(err, pgx.ErrNoRows):
		case err != nil:
			return x, err
		default:
			x.CtcOffered = &ctc
		}
	}
	return x, nil
}

// auditOffer records onboarding.offer_viewed when a response carries the offered pay: reading it is
// audited, as reading a salary is, whether on the detail page or in a write's answer.
func auditOffer(ctx context.Context, tx db.Tx, b db.Binding, out api.Onboarding) error {
	if out.CtcOffered == nil {
		return nil
	}
	return audit(ctx, tx, b, "onboarding.offer_viewed", out.Id.String())
}

func (h *Handlers) GetOnboarding(ctx context.Context, req api.GetOnboardingRequestObject) (api.GetOnboardingResponseObject, error) {
	var out api.Onboarding
	err := h.AuditedRead(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAny(ctx, tx, codeManage, codeIT, codeView); err != nil {
			return err
		}
		var err error
		if out, err = loadOnboarding(ctx, tx, req.OnboardingId, true); err != nil {
			return err
		}
		return auditOffer(ctx, tx, b, out)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetOnboarding200JSONResponse{Body: out, Headers: api.GetOnboarding200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// ---- The joiner's own ----

// mine finds the caller's onboarding, not withdrawn (404 otherwise).
func mine(ctx context.Context, tx db.Tx, b db.Binding) (id, employee openapi_types.UUID, stage string, err error) {
	err = tx.QueryRow(ctx, `SELECT o.id, o.employee_id, o.stage FROM onboardings o JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
		WHERE e.user_id = $1 AND o.stage <> 'withdrawn'`, b.UserID).Scan(&id, &employee, &stage)
	if errors.Is(err, pgx.ErrNoRows) {
		err = module.NotFound()
	}
	return id, employee, stage, err
}

func (h *Handlers) GetMyOnboarding(ctx context.Context, _ api.GetMyOnboardingRequestObject) (api.GetMyOnboardingResponseObject, error) {
	var out api.MyOnboarding
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		id, employee, stage, err := mine(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, cardSelect+`WHERE o.id = $1`, id)
		if err != nil {
			return err
		}
		list, err := scanCards(rows)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			return module.NotFound()
		}
		now, err := today(ctx, tx)
		if err != nil {
			return err
		}
		s, err := loadSettings(ctx, tx)
		if err != nil {
			return err
		}
		cs, err := loadCounts(ctx, tx, &id)
		if err != nil {
			return err
		}
		r := list[0]
		finish(&r, cs[id], now, s.th)
		out.Id, out.JoiningDate, out.DaysToJoining, out.Stage = id, r.card.JoiningDate, r.card.DaysToJoining, r.card.Stage
		out.Branch, out.Designation, out.Progress, out.Agenda = r.card.Branch, r.card.Designation, r.card.Progress, s.agenda
		cp, err := loadCaps(ctx, tx, employee)
		if err != nil {
			return err
		}
		if out.Items, err = loadItems(ctx, tx, id, nil, cp, stage); err != nil {
			return err
		}
		// The people: manager and buddy (their designation today), and the HR partner, the HR user
		// who added the joiner (their employee record's designation, if they have one).
		contact := func(alias string) string {
			return `(SELECT jsonb_build_object('displayName', ` + name("x") + `, 'designation', (SELECT d.name FROM employee_positions q
				JOIN designations d ON d.tenant_id = q.tenant_id AND d.id = q.designation_id
				WHERE q.tenant_id = x.tenant_id AND q.employee_id = x.id AND q.effective_from <= ` + companyToday + `
				ORDER BY q.effective_from DESC LIMIT 1)) FROM employees x WHERE x.tenant_id = o.tenant_id AND x.id = ` + alias + `)`
		}
		var first string
		var manager, buddy, partner *api.OnboardingContact
		var partnerName *string
		var partnerEmp *api.OnboardingContact
		if err := tx.QueryRow(ctx, `SELECT `+name("e")+`, e.first_name, `+contact("p.reporting_manager_id")+`, `+contact("o.buddy_employee_id")+`,
				u.display_name, `+contact("(SELECT y.id FROM employees y WHERE y.tenant_id = o.tenant_id AND y.user_id = o.created_by)")+`
			FROM onboardings o JOIN employees e ON e.tenant_id = o.tenant_id AND e.id = o.employee_id
			LEFT JOIN LATERAL (SELECT p.* FROM employee_positions p WHERE p.tenant_id = e.tenant_id AND p.employee_id = e.id
			    AND p.effective_from <= greatest(`+companyToday+`, e.joining_date) ORDER BY p.effective_from DESC LIMIT 1) p ON true
			LEFT JOIN users u ON u.tenant_id = o.tenant_id AND u.id = o.created_by
			WHERE o.id = $1`, id).Scan(new(string), &first, &manager, &buddy, &partnerName, &partnerEmp); err != nil {
			return err
		}
		out.FirstName = strings.TrimSpace(first)
		switch {
		case partnerEmp != nil:
			partner = partnerEmp
		case partnerName != nil:
			partner = &api.OnboardingContact{DisplayName: *partnerName}
		}
		out.People.Manager, out.People.Buddy, out.People.HrPartner = manager, buddy, partner
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetMyOnboarding200JSONResponse{Body: out}, nil
}
