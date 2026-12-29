// Package policies serves the Policies page (IMP-176; owner decision 2026-12-16 item 27; PORT-004).
// HR (policies.manage for all branches) keeps policy documents such as the employee handbook and
// publishes each new version as a PDF it uploaded through the files API (scanned before it is
// ready). Every employee lists the documents that are not archived, downloads them through the files
// API, and acknowledges each new version once; a new version asks everyone again. HR sees who has
// not acknowledged and reminds them. Notices are in-app only, never email (the types do not email).
// Whether a document asks for acknowledgement is HR's setting per document, versioned, audited and
// lockable with the policies area (migration 00084). No HR rule is involved; nothing is a compliance
// claim. Payslips are untouched: unpassworded and never emailed as attachments (item 27).
package policies

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"sort"
	"strconv"
	"strings"
	"time"
	"unicode"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/files"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const codeManage = "policies.manage"

// Handlers serves the policies operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func (x problem) VisitListMyPoliciesResponse(w http.ResponseWriter) error   { return x.Write(w) }
func (x problem) VisitListTeamPoliciesResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitListPolicyAudienceOptionsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitAcknowledgePolicyResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitListPolicyDocumentsResponse(w http.ResponseWriter) error  { return x.Write(w) }
func (x problem) VisitCreatePolicyDocumentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitGetPolicyDocumentResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdatePolicyDocumentResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitPublishPolicyVersionResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitRemindPolicyAcknowledgementsResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitGetPolicySettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdatePolicySettingsResponse(w http.ResponseWriter) error { return x.Write(w) }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, "policy_document", id, httpx.RequestIDFrom(ctx), details)
}

// needManage refuses with 403 unless the caller holds policies.manage for all branches.
func needManage(ctx context.Context, tx db.Tx) error {
	return module.NeedAllBranches(ctx, tx, codeManage)
}

// etag is a document's row version as an ETag.
func etag(version int) string { return `"` + strconv.Itoa(version) + `"` }

// parseVersion reads an If-Match value written by etag: a strong tag only, since If-Match compares
// strongly; a weak or malformed one is stale (412; Codex).
func parseVersion(ifMatch string) (int, error) {
	s := strings.TrimSpace(ifMatch)
	if len(s) < 3 || s[0] != '"' || s[len(s)-1] != '"' {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	n, err := strconv.Atoi(s[1 : len(s)-1])
	if err != nil || n < 1 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// ---- Checking input ----

var categories = map[string]bool{"handbook": true, "policy": true, "guideline": true, "other": true}

// plainText reports whether s holds no control characters other than line breaks (allowLines) and
// no bidirectional controls.
func plainText(s string, allowLines bool) bool {
	if !utf8.ValidString(s) {
		return false
	}
	for _, r := range s {
		if allowLines && (r == '\n' || r == '\r') {
			continue
		}
		if unicode.IsControl(r) || unicode.Is(unicode.Bidi_Control, r) {
			return false
		}
	}
	return true
}

func checkTitle(title string) (string, error) {
	t := strings.TrimSpace(title)
	if n := utf8.RuneCountInString(t); n < 1 || n > 150 || !plainText(t, false) {
		return "", module.Invalid("/title", "invalid", "Give the document a title of 1 to 150 characters.")
	}
	return t, nil
}

func checkCategory(c api.PolicyCategory) error {
	if !categories[string(c)] {
		return module.Invalid("/category", "invalid", "Choose a category.")
	}
	return nil
}

// optionalText trims s; empty is null; longer than max or with control characters is refused.
func optionalText(s *string, pointer, message string) (*string, error) {
	if s == nil {
		return nil, nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil, nil
	}
	if utf8.RuneCountInString(t) > 500 || !plainText(t, true) {
		return nil, module.Invalid(pointer, "invalid", message)
	}
	if rawTag.MatchString(t) {
		return nil, module.Invalid(pointer, "html", `The text is plain: remove the HTML ("<" followed by a letter).`)
	}
	return &t, nil
}

// titleTaken turns the unique title index's refusal into 409 title_taken.
func titleTaken(err error) error {
	if db.SQLState(err) == db.StateUnique {
		return module.Conflict("title_taken", "Another document already has this title")
	}
	return err
}

// ---- Reading ----

// versionCols are a version's columns, whether it has a file, then its file's (as files.InfoColumns,
// filled in for a version without one: D-66 makes the file optional), over policy_document_versions
// v, files f and the publisher pu (versionJoins).
const versionCols = `v.id, v.version_number, v.effective_from, v.due_on, v.audience, app.policy_audience_names(v.id), v.change_summary, v.published_at, pu.display_name,
	v.version_label, v.title, (SELECT count(*) FROM policy_version_chapters c WHERE c.tenant_id = v.tenant_id AND c.version_id = v.id), f.id IS NOT NULL,
	coalesce(f.id, v.id), coalesce(f.purpose, ''), coalesce(f.original_name, ''), coalesce(f.content_type, ''), coalesce(f.status, ''), coalesce(f.size_bytes, 0),
	f.checksum_sha256, f.rejection_reason, f.uploaded_by_user_id, coalesce(f.created_at, v.published_at)`

// The file is read in a lateral subquery, so its id is a condition on the file read rather than a
// join condition: a join the planner ran as a loop read every file of the company, under its row
// security, once per version (performance follow-up 3). LIMIT 1 keeps the planner from turning the
// subquery back into that join; ids are unique, so it is at most one row either way.
const versionJoins = ` LEFT JOIN LATERAL (SELECT ` + files.InfoColumns + ` FROM files f WHERE f.tenant_id = v.tenant_id AND f.id = v.file_id LIMIT 1) f ON true
	LEFT JOIN users pu ON pu.tenant_id = v.tenant_id AND pu.id = v.published_by `

// ackCount counts every acknowledgement of version v.
const ackCount = `(SELECT count(*) FROM policy_acknowledgements a WHERE a.tenant_id = v.tenant_id AND a.version_id = v.id)`

func scanVersion(r interface{ Scan(...any) error }, extra ...any) (api.PolicyVersion, error) {
	var v api.PolicyVersion
	var from time.Time
	var due *time.Time
	var kind string
	var targets []byte
	var hasFile bool
	info, err := files.ScanInfo(r, append(extra, &v.Id, &v.VersionNumber, &from, &due, &kind, &targets, &v.ChangeSummary, &v.PublishedAt, &v.PublishedBy,
		&v.Label, &v.Title, &v.ChapterCount, &hasFile)...)
	if err != nil {
		return v, err
	}
	v.EffectiveFrom = openapi_types.Date{Time: from}
	v.Audience = api.PolicyAudience{Kind: api.PolicyAudienceKind(kind), Targets: []api.PolicyNamed{}}
	if err := json.Unmarshal(targets, &v.Audience.Targets); err != nil {
		return v, err
	}
	if due != nil {
		v.DueOn = &openapi_types.Date{Time: *due}
	}
	if hasFile {
		v.File = &info
	}
	return v, err
}

// ownEmployee is the caller's employee record, or nil without one.
func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (*openapi_types.UUID, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1 ORDER BY joining_date DESC LIMIT 1`, b.UserID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

// feedSelect is each published document not archived, with its latest version and the employee's
// ($1) acknowledgement of it and the last version they acknowledged.
const feedSelect = `SELECT d.id, d.title, d.category, d.description, d.acknowledgement_required,
	(SELECT a.acknowledged_at FROM policy_acknowledgements a WHERE a.tenant_id = d.tenant_id AND a.version_id = v.id AND a.employee_id = $1),
	(SELECT max(x.version_number) FROM policy_acknowledgements a JOIN policy_document_versions x ON x.tenant_id = a.tenant_id AND x.id = a.version_id
	  WHERE a.tenant_id = d.tenant_id AND a.document_id = d.id AND a.employee_id = $1),
	` + versionCols + `
	FROM policy_documents d
	JOIN LATERAL (SELECT x.* FROM policy_document_versions x WHERE x.tenant_id = d.tenant_id AND x.document_id = d.id
	               ORDER BY x.version_number DESC LIMIT 1) v ON true` + versionJoins + `
	WHERE d.tenant_id = app.current_tenant_id() AND NOT d.archived
	  AND (v.audience = 'everyone' OR app.bound_user_in_policy_audience(v.id)) `

func pending(p api.PolicyFeedItem) bool { return p.AcknowledgementRequired && p.AcknowledgedAt == nil }

func readFeed(ctx context.Context, tx db.Tx, me *openapi_types.UUID, where string, args ...any) ([]api.PolicyFeedItem, error) {
	rows, err := tx.Query(ctx, feedSelect+where, append([]any{me}, args...)...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.PolicyFeedItem{}
	for rows.Next() {
		var p api.PolicyFeedItem
		var category string
		v, err := scanVersion(rows, &p.Id, &p.Title, &category, &p.Description, &p.AcknowledgementRequired, &p.AcknowledgedAt, &p.LastAcknowledgedVersion)
		if err != nil {
			return nil, err
		}
		p.Category, p.Current = api.PolicyCategory(category), v
		out = append(out, p)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	rows.Close()
	// Z-38b (D-29 (4)): a newest version published ahead is upcoming; the one in force stays current.
	today, err := companyToday(ctx, tx)
	if err != nil {
		return nil, err
	}
	for i := range out {
		p := &out[i]
		if !p.Current.EffectiveFrom.Time.After(today) {
			continue
		}
		inForce, err := scanVersion(tx.QueryRow(ctx, `SELECT `+versionCols+` FROM app.policy_version_in_force($1, $2) v`+versionJoins, p.Id, today))
		if err != nil {
			return nil, err
		}
		if inForce.Id != p.Current.Id {
			newest := p.Current
			p.Current, p.Upcoming = inForce, &newest
		}
	}
	// Waiting for the caller first, then by title.
	sort.SliceStable(out, func(i, j int) bool {
		if pending(out[i]) != pending(out[j]) {
			return pending(out[i])
		}
		return strings.ToLower(out[i].Title) < strings.ToLower(out[j].Title)
	})
	return out, nil
}

const documentSelect = `SELECT d.id, d.title, d.category, d.description, d.acknowledgement_required, d.archived, d.created_at, d.updated_at, d.version,
	(SELECT count(*) FROM policy_document_versions x WHERE x.tenant_id = d.tenant_id AND x.document_id = d.id)
	FROM policy_documents d WHERE d.tenant_id = app.current_tenant_id() `

// readDocuments reads HR's documents (where narrows them), each with its latest version and the
// audience's acknowledgements of it.
func readDocuments(ctx context.Context, tx db.Tx, where string, args ...any) ([]api.PolicyDocument, error) {
	rows, err := tx.Query(ctx, documentSelect+where+` ORDER BY d.archived, lower(d.title)`, args...)
	if err != nil {
		return nil, err
	}
	out := []api.PolicyDocument{}
	for rows.Next() {
		var d api.PolicyDocument
		var category string
		var version int
		if err := rows.Scan(&d.Id, &d.Title, &category, &d.Description, &d.AcknowledgementRequired, &d.Archived, &d.CreatedAt, &d.UpdatedAt, &version, &d.Versions); err != nil {
			rows.Close()
			return nil, err
		}
		d.Category, d.Version = api.PolicyCategory(category), etag(version)
		out = append(out, d)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	today, err := companyToday(ctx, tx)
	if err != nil {
		return nil, err
	}
	for i := range out {
		d := &out[i]
		var due *time.Time
		if d.Versions > 0 {
			n := 0
			v, err := scanVersion(tx.QueryRow(ctx, `SELECT `+ackCount+`, `+versionCols+` FROM policy_document_versions v`+versionJoins+`
				WHERE v.tenant_id = app.current_tenant_id() AND v.document_id = $1 ORDER BY v.version_number DESC LIMIT 1`, d.Id), &n)
			if err != nil {
				return nil, err
			}
			v.Acknowledgements = &n
			d.Current = &v
			if v.DueOn != nil && d.AcknowledgementRequired && !d.Archived {
				due = &v.DueOn.Time
			}
		}
		// Z-38a: overdue are those still waiting once the due date has passed.
		if err := tx.QueryRow(ctx, `SELECT count(*), count(acknowledged_at), count(*) FILTER (WHERE acknowledged_at IS NULL AND $2::date < $3::date)
			FROM app.policy_acknowledgement_status($1)`, d.Id, due, today).Scan(&d.Audience, &d.Acknowledged, &d.Overdue); err != nil {
			return nil, err
		}
	}
	return out, nil
}

func readDocument(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.PolicyDocument, error) {
	list, err := readDocuments(ctx, tx, `AND d.id = $1`, id)
	if err != nil {
		return api.PolicyDocument{}, err
	}
	if len(list) == 0 {
		return api.PolicyDocument{}, module.NotFound()
	}
	return list[0], nil
}

// ---- An employee's ----

func (h *Handlers) ListMyPolicies(ctx context.Context, _ api.ListMyPoliciesRequestObject) (api.ListMyPoliciesResponseObject, error) {
	out := api.PolicyFeed{Data: []api.PolicyFeedItem{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if out.Data, err = readFeed(ctx, tx, me, ``); err != nil {
			return err
		}
		for _, p := range out.Data {
			if me != nil && pending(p) {
				out.Pending++
			}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMyPolicies200JSONResponse{Body: out}, nil
}

// AcknowledgePolicy records the caller's acknowledgement of the latest version, once.
func (h *Handlers) AcknowledgePolicy(ctx context.Context, req api.AcknowledgePolicyRequestObject) (api.AcknowledgePolicyResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("policies: no body")
	}
	var out api.PolicyFeedItem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := ownEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if me == nil {
			return module.NotFound()
		}
		var required, archived bool
		var latest *openapi_types.UUID
		var number *int
		err = tx.QueryRow(ctx, `SELECT d.acknowledgement_required, d.archived,
			(SELECT v.id FROM policy_document_versions v WHERE v.tenant_id = d.tenant_id AND v.document_id = d.id ORDER BY v.version_number DESC LIMIT 1),
			(SELECT max(v.version_number) FROM policy_document_versions v WHERE v.tenant_id = d.tenant_id AND v.document_id = d.id)
			FROM policy_documents d WHERE d.tenant_id = app.current_tenant_id() AND d.id = $1`, req.DocumentId).Scan(&required, &archived, &latest, &number)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && (archived || latest == nil)) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		var asked bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_in_policy_audience($1)`, *latest).Scan(&asked); err != nil {
			return err
		}
		if !asked {
			// Z-38b: a version for other branches, departments or roles is not this person's.
			return module.NotFound()
		}
		if !required {
			return module.Conflict("acknowledgement_not_required", "This document asks for no acknowledgement")
		}
		if *latest != req.Body.VersionId {
			return module.Conflict("version_superseded", "A newer version was published. Read it and acknowledge that one.")
		}
		// D-67: every chapter marked changed in the version is read first; a PDF-only version has none.
		if unread, err := changedUnread(ctx, tx, *latest, *me); err != nil {
			return err
		} else if unread > 0 {
			return module.Conflict("chapters_unread", "Read every updated chapter of this version before acknowledging it.")
		}
		tag, err := tx.Exec(ctx, `INSERT INTO policy_acknowledgements (tenant_id, version_id, document_id, employee_id)
			VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`, b.TenantID, req.Body.VersionId, req.DocumentId, *me)
		if err != nil {
			return err
		}
		if tag.RowsAffected() > 0 {
			// Once per version: acknowledging again records nothing more.
			if err := audit(ctx, tx, b, "policy.acknowledged", req.DocumentId.String(), map[string]string{"versionNumber": strconv.Itoa(*number)}); err != nil {
				return err
			}
		}
		list, err := readFeed(ctx, tx, me, `AND d.id = $2`, req.DocumentId)
		if err != nil {
			return err
		}
		if len(list) == 0 {
			return module.NotFound()
		}
		out = list[0]
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AcknowledgePolicy200JSONResponse{Body: out}, nil
}

// ---- A manager's ----

// ListTeamPolicies lists the caller's direct reports still waiting on a policy (Z-38a, D-29 (2)).
func (h *Handlers) ListTeamPolicies(ctx context.Context, _ api.ListTeamPoliciesRequestObject) (api.ListTeamPoliciesResponseObject, error) {
	out := api.TeamPolicyList{Data: []api.TeamPolicyItem{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		rows, err := tx.Query(ctx, `SELECT employee_id, employee_code, full_name, document_id, title, version_number, due_on FROM app.team_policy_status()`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.TeamPolicyItem
			var due *time.Time
			if err := rows.Scan(&x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &x.Document.Id, &x.Document.Title, &x.VersionNumber, &due); err != nil {
				return err
			}
			if due != nil {
				x.DueOn = &openapi_types.Date{Time: *due}
			}
			out.Data = append(out.Data, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListTeamPolicies200JSONResponse{Body: out}, nil
}

// ---- HR's ----

// ListPolicyAudienceOptions lists the company's branches, departments and roles to choose a
// version's audience from (Z-38b).
func (h *Handlers) ListPolicyAudienceOptions(ctx context.Context, _ api.ListPolicyAudienceOptionsRequestObject) (api.ListPolicyAudienceOptionsResponseObject, error) {
	var out api.PolicyAudienceOptions
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var raw []byte
		if err := tx.QueryRow(ctx, `SELECT app.policy_audience_options()`).Scan(&raw); err != nil {
			return err
		}
		return json.Unmarshal(raw, &out)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListPolicyAudienceOptions200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListPolicyDocuments(ctx context.Context, _ api.ListPolicyDocumentsRequestObject) (api.ListPolicyDocumentsResponseObject, error) {
	out := api.PolicyDocuments{Data: []api.PolicyDocument{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var err error
		out.Data, err = readDocuments(ctx, tx, ``)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListPolicyDocuments200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreatePolicyDocument(ctx context.Context, req api.CreatePolicyDocumentRequestObject) (api.CreatePolicyDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("policies: no body")
	}
	in := *req.Body
	var out api.PolicyDocument
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		title, err := checkTitle(in.Title)
		if err != nil {
			return err
		}
		if err := checkCategory(in.Category); err != nil {
			return err
		}
		description, err := optionalText(in.Description, "/description", "Keep the description to 500 characters.")
		if err != nil {
			return err
		}
		required := in.AcknowledgementRequired
		if required == nil {
			var def bool
			if err := tx.QueryRow(ctx, `SELECT acknowledgement_default FROM policy_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&def); err != nil {
				return err
			}
			required = &def
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO policy_documents (tenant_id, title, category, description, acknowledgement_required)
			VALUES ($1, $2, $3, $4, $5) RETURNING id`, b.TenantID, title, string(in.Category), description, *required).Scan(&id); err != nil {
			return titleTaken(err)
		}
		if out, err = readDocument(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "policy.created", id.String(), map[string]string{"acknowledgementRequired": strconv.FormatBool(*required)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreatePolicyDocument201JSONResponse{Body: out, Headers: api.CreatePolicyDocument201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/hr/policies/%s", out.Id)}}, nil
}

func (h *Handlers) GetPolicyDocument(ctx context.Context, req api.GetPolicyDocumentRequestObject) (api.GetPolicyDocumentResponseObject, error) {
	var out api.PolicyDocumentDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var err error
		if out.Document, err = readDocument(ctx, tx, req.DocumentId); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+ackCount+`, `+versionCols+` FROM policy_document_versions v`+versionJoins+`
			WHERE v.tenant_id = app.current_tenant_id() AND v.document_id = $1 ORDER BY v.version_number DESC`, req.DocumentId)
		if err != nil {
			return err
		}
		out.History = []api.PolicyVersion{}
		for rows.Next() {
			n := 0
			v, err := scanVersion(rows, &n)
			if err != nil {
				rows.Close()
				return err
			}
			v.Acknowledgements = &n
			out.History = append(out.History, v)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		people, err := tx.Query(ctx, `SELECT employee_id, employee_code, full_name, department, acknowledged_at, last_version FROM app.policy_acknowledgement_status($1)`, req.DocumentId)
		if err != nil {
			return err
		}
		out.People = []api.PolicyPerson{}
		for people.Next() {
			var p api.PolicyPerson
			if err := people.Scan(&p.EmployeeId, &p.EmployeeCode, &p.Name, &p.Department, &p.AcknowledgedAt, &p.LastAcknowledgedVersion); err != nil {
				people.Close()
				return err
			}
			out.People = append(out.People, p)
		}
		people.Close()
		if err := people.Err(); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT max(sent_at) FROM policy_reminders WHERE document_id = $1`, req.DocumentId).Scan(&out.LastRemindedAt); err != nil {
			return err
		}
		out.Draft, err = draftSummary(ctx, tx, req.DocumentId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetPolicyDocument200JSONResponse{Body: out, Headers: api.GetPolicyDocument200ResponseHeaders{ETag: module.Ptr(out.Document.Version)}}, nil
}

func (h *Handlers) UpdatePolicyDocument(ctx context.Context, req api.UpdatePolicyDocumentRequestObject) (api.UpdatePolicyDocumentResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("policies: no body")
	}
	in := *req.Body
	var out api.PolicyDocument
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		version, err := parseVersion(req.Params.IfMatch)
		if err != nil {
			return err
		}
		title, err := checkTitle(in.Title)
		if err != nil {
			return err
		}
		if err := checkCategory(in.Category); err != nil {
			return err
		}
		description, err := optionalText(in.Description, "/description", "Keep the description to 500 characters.")
		if err != nil {
			return err
		}
		current, err := readDocument(ctx, tx, req.DocumentId)
		if err != nil {
			return err
		}
		if current.Version != etag(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		same := current.Title == title && current.Category == in.Category && current.AcknowledgementRequired == in.AcknowledgementRequired &&
			current.Archived == in.Archived && ((current.Description == nil && description == nil) || (current.Description != nil && description != nil && *current.Description == *description))
		if same {
			// Nothing changed: no new version of the area, nothing to audit (IMP-152).
			out = current
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE policy_documents SET title = $3, category = $4, description = $5, acknowledgement_required = $6, archived = $7
			WHERE tenant_id = app.current_tenant_id() AND id = $1 AND version = $2`,
			req.DocumentId, version, title, string(in.Category), description, in.AcknowledgementRequired, in.Archived)
		if err != nil {
			return titleTaken(err)
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if out, err = readDocument(ctx, tx, req.DocumentId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "policy.updated", req.DocumentId.String(), map[string]string{
			"acknowledgementRequired": strconv.FormatBool(in.AcknowledgementRequired), "archived": strconv.FormatBool(in.Archived)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdatePolicyDocument200JSONResponse{Body: out, Headers: api.UpdatePolicyDocument200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// companyToday is the company's date today.
func companyToday(ctx context.Context, tx db.Tx) (time.Time, error) {
	var day time.Time
	// As app.company_today computes it; that function is not executable by acube_app, and tenants shows
	// only the bound company.
	err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t`).Scan(&day)
	return day, err
}

// PublishPolicyVersion publishes the document's next version: its chapters (D-66), the caller's
// scanned PDF, or both; the document's draft goes with it. Everyone is asked to acknowledge again,
// and told in the app unless notify is false.
func (h *Handlers) PublishPolicyVersion(ctx context.Context, req api.PublishPolicyVersionRequestObject) (api.PublishPolicyVersionResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("policies: no body")
	}
	in := *req.Body
	var out api.PolicyDocument
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var archived, required bool
		err := tx.QueryRow(ctx, `SELECT archived, acknowledgement_required FROM policy_documents WHERE tenant_id = app.current_tenant_id() AND id = $1 FOR SHARE`,
			req.DocumentId).Scan(&archived, &required)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if archived {
			return module.Conflict("document_archived", "This document is archived. Restore it before publishing a new version.")
		}
		var chapters []chapterIn
		if in.Chapters != nil {
			if chapters, err = checkChapters(*in.Chapters); err != nil {
				return err
			}
		}
		if in.FileId == nil && len(chapters) == 0 {
			return module.Invalid("/chapters", "required", "Write the version's chapters or upload its PDF.")
		}
		if in.FileId != nil {
			var usable bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM files f WHERE f.tenant_id = app.current_tenant_id() AND f.id = $1
					AND f.uploaded_by_user_id = $2 AND f.purpose = 'policy_document' AND f.status = 'ready'
					AND NOT EXISTS (SELECT 1 FROM policy_document_versions v WHERE v.tenant_id = f.tenant_id AND v.file_id = f.id))`,
				*in.FileId, b.UserID).Scan(&usable); err != nil {
				return err
			}
			if !usable {
				return module.Invalid("/fileId", "invalid", "Upload the PDF again: it must have passed the malware check and not be published already.")
			}
		}
		label, err := checkLabel(in.VersionLabel)
		if err != nil {
			return err
		}
		if err := labelFree(ctx, tx, req.DocumentId, label); err != nil {
			return err
		}
		today, err := companyToday(ctx, tx)
		if err != nil {
			return err
		}
		if from := in.EffectiveFrom.Time; from.Before(today.AddDate(-1, 0, 0)) || from.After(today.AddDate(1, 0, 0)) {
			return module.Invalid("/effectiveFrom", "out_of_range", "Choose an effective date within a year of today.")
		}
		summary, err := optionalText(in.ChangeSummary, "/changeSummary", "Keep the summary of changes to 500 characters.")
		if err != nil {
			return err
		}
		// Z-38a (D-29 (1)): a due date from today to a year ahead, else the settings' days (the
		// database's default); none for a document asking for no acknowledgement.
		var due *time.Time
		if in.DueOn != nil {
			if !required {
				return module.Invalid("/dueOn", "not_required", "This document asks for no acknowledgement, so it has no due date.")
			}
			if d := in.DueOn.Time; d.Before(today) || d.After(today.AddDate(0, 0, 365)) {
				return module.Invalid("/dueOn", "out_of_range", "Choose a due date from today to a year ahead.")
			}
			due = &in.DueOn.Time
		}
		// Z-38b (D-29 (3)): everyone, or 1 to 100 of the company's branches, departments or roles.
		kind, ids := "everyone", []openapi_types.UUID{}
		if in.Audience != nil {
			kind, ids = string(in.Audience.Kind), in.Audience.Ids
			switch {
			case kind != "everyone" && kind != "branches" && kind != "departments" && kind != "roles":
				return module.Invalid("/audience/kind", "invalid", "Choose everyone, branches, departments or roles.")
			case kind == "everyone" && len(ids) > 0:
				return module.Invalid("/audience/ids", "invalid", "Everyone names no branch, department or role.")
			case kind != "everyone" && (len(ids) == 0 || len(ids) > 100):
				return module.Invalid("/audience/ids", "invalid", "Choose 1 to 100 of them.")
			}
		}
		var number int
		var versionID openapi_types.UUID
		// D-66: the title is kept with the version, as the document's can change later.
		if err := tx.QueryRow(ctx, `INSERT INTO policy_document_versions (tenant_id, document_id, file_id, effective_from, change_summary, due_on, audience, audience_ids, version_label, title)
			SELECT $1, $2, $3, $4, $5, $6, $7, $8, $9, d.title FROM policy_documents d WHERE d.tenant_id = $1 AND d.id = $2
			RETURNING id, version_number`, b.TenantID, req.DocumentId, in.FileId, in.EffectiveFrom.Time, summary, due, kind, ids, label).Scan(&versionID, &number); err != nil {
			if db.SQLState(err) == "23514" && kind != "everyone" {
				return module.Invalid("/audience/ids", "invalid", "Choose the company's own branches, departments or roles, each once.")
			}
			if db.SQLState(err) == db.StateUnique {
				return labelTaken()
			}
			return err
		}
		// The chapters, in order, in the same transaction (the database refuses them later), and
		// the draft this version came from is done with.
		for i, c := range chapters {
			if _, err := tx.Exec(ctx, `INSERT INTO policy_version_chapters (tenant_id, version_id, ordinal, title, body, changed, change_note)
				VALUES ($1, $2, $3, $4, $5, $6, $7)`, b.TenantID, versionID, i+1, c.title, c.body, c.changed, c.note); err != nil {
				return err
			}
		}
		if err := settleDraft(ctx, tx, req.DocumentId, in.DraftVersion); err != nil {
			return err
		}
		details := map[string]string{"versionNumber": strconv.Itoa(number), "chapters": strconv.Itoa(len(chapters)), "pdf": strconv.FormatBool(in.FileId != nil)}
		if label != nil {
			details["versionLabel"] = *label
		}
		if err := audit(ctx, tx, b, "policy.version_published", req.DocumentId.String(), details); err != nil {
			return err
		}
		if in.Notify == nil || *in.Notify {
			users, err := module.Audience(ctx, tx, module.AudienceEmployees, nil)
			if err != nil {
				return err
			}
			if kind != "everyone" {
				// Z-38b: only the people the version asks.
				var asked []string
				if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(e.user_id::text), '{}') FROM employees e
					WHERE e.id IN (SELECT employee_id FROM app.policy_acknowledgement_status($1))`, req.DocumentId).Scan(&asked); err != nil {
					return err
				}
				users = asked
			}
			if err := module.Notify(ctx, tx, module.Notice{Type: "policy.published", Users: module.Without(users, b.UserID), Email: true}); err != nil {
				return err
			}
		}
		out, err = readDocument(ctx, tx, req.DocumentId)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.PublishPolicyVersion201JSONResponse{Body: out, Headers: api.PublishPolicyVersion201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/hr/policies/%s", out.Id)}}, nil
}

// RemindPolicyAcknowledgements tells, in the app, everyone who has not acknowledged the latest version.
func (h *Handlers) RemindPolicyAcknowledgements(ctx context.Context, req api.RemindPolicyAcknowledgementsRequestObject) (api.RemindPolicyAcknowledgementsResponseObject, error) {
	var out api.PolicyReminderResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var required, archived bool
		var latest *openapi_types.UUID
		err := tx.QueryRow(ctx, `SELECT d.acknowledgement_required, d.archived,
			(SELECT v.id FROM policy_document_versions v WHERE v.tenant_id = d.tenant_id AND v.document_id = d.id ORDER BY v.version_number DESC LIMIT 1)
			FROM policy_documents d WHERE d.tenant_id = app.current_tenant_id() AND d.id = $1 FOR UPDATE OF d`, req.DocumentId).Scan(&required, &archived, &latest)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		} else if err != nil {
			return err
		}
		if !required || archived || latest == nil {
			return module.Conflict("nothing_to_acknowledge", "This document has no version waiting for acknowledgement")
		}
		// UX-E-008 (D-80 (7)): only the people named, each at most once a day per version.
		if req.Body != nil {
			var waiting []string
			if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(s.employee_id::text), '{}') FROM app.policy_acknowledgement_status($1) s
				WHERE s.acknowledged_at IS NULL AND s.employee_id = ANY ($2::uuid[])`, req.DocumentId, req.Body.EmployeeIds).Scan(&waiting); err != nil {
				return err
			}
			told, already, err := module.Remind(ctx, tx, b, module.Reminder{Kind: "policy_acknowledgement", Item: latest.String(), Waiting: waiting,
				Notice: module.Notice{Type: "policy.reminder"}, Action: "policy.reminded", EntityType: "policy_document", EntityID: req.DocumentId.String()})
			if err != nil {
				return err
			}
			out = api.PolicyReminderResult{Reminded: told, AlreadyToday: module.Ptr(already), NotPending: module.Ptr(len(req.Body.EmployeeIds) - len(waiting))}
			return nil
		}
		var recent bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM policy_reminders WHERE document_id = $1 AND sent_at > now() - interval '24 hours')`,
			req.DocumentId).Scan(&recent); err != nil {
			return err
		}
		if recent {
			return module.Conflict("reminded_recently", "These people were reminded in the last 24 hours. Try again tomorrow.")
		}
		var waiting []string
		if err := tx.QueryRow(ctx, `SELECT coalesce(array_agg(employee_id::text), '{}') FROM app.policy_acknowledgement_status($1) WHERE acknowledged_at IS NULL`,
			req.DocumentId).Scan(&waiting); err != nil {
			return err
		}
		// D-80 (7): nobody reminded about this version today, by anyone, is told again.
		waiting, err = module.RecordReminders(ctx, tx, b, "policy_acknowledgement", latest.String(), waiting)
		if err != nil {
			return err
		}
		out.Reminded = len(waiting)
		if len(waiting) == 0 {
			return nil
		}
		if _, err := tx.Exec(ctx, `INSERT INTO policy_reminders (tenant_id, version_id, document_id, recipients) VALUES ($1, $2, $3, $4)`,
			b.TenantID, *latest, req.DocumentId, len(waiting)); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "policy.reminder", Employees: waiting, Email: true}); err != nil {
			return err
		}
		return audit(ctx, tx, b, "policy.reminded", req.DocumentId.String(), map[string]string{"recipients": strconv.Itoa(len(waiting))})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RemindPolicyAcknowledgements200JSONResponse{Body: out}, nil
}

// ---- The settings ----

func readSettings(ctx context.Context, tx db.Tx) (api.PolicySettings, time.Time, error) {
	var s api.PolicySettings
	var v time.Time
	// The source is the latest version's (IMP-152), else the area's default.
	err := tx.QueryRow(ctx, `SELECT s.acknowledgement_default, s.acknowledgement_days, s.reminder_first_days, s.reminder_last_days, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'policies' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'policies'))
		FROM policy_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&s.AcknowledgementDefault, &s.AcknowledgementDays, &s.ReminderFirstDays, &s.ReminderLastDays, &v, &s.Source)
	s.Version = module.ETag(v)
	return s, v, err
}

func (h *Handlers) GetPolicySettings(ctx context.Context, _ api.GetPolicySettingsRequestObject) (api.GetPolicySettingsResponseObject, error) {
	var s api.PolicySettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var err error
		s, _, err = readSettings(ctx, tx)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetPolicySettings200JSONResponse{Body: s, Headers: api.GetPolicySettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

func (h *Handlers) UpdatePolicySettings(ctx context.Context, req api.UpdatePolicySettingsRequestObject) (api.UpdatePolicySettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("policies: no body")
	}
	var s api.PolicySettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		current, _, err := readSettings(ctx, tx)
		if err != nil {
			return err
		}
		in := *req.Body
		if in.ReminderFirstDays > 0 && in.ReminderLastDays > 0 && in.ReminderLastDays >= in.ReminderFirstDays {
			return module.Invalid("/reminderLastDays", "order", "The last reminder comes fewer days before the due date than the first.")
		}
		if current.AcknowledgementDefault == in.AcknowledgementDefault && current.AcknowledgementDays == in.AcknowledgementDays &&
			current.ReminderFirstDays == in.ReminderFirstDays && current.ReminderLastDays == in.ReminderLastDays {
			s = current
			return nil
		}
		tag, err := tx.Exec(ctx, `UPDATE policy_settings SET acknowledgement_default = $2, acknowledgement_days = $3, reminder_first_days = $4, reminder_last_days = $5
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`,
			version, in.AcknowledgementDefault, in.AcknowledgementDays, in.ReminderFirstDays, in.ReminderLastDays)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		if s, _, err = readSettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger).
		s.Source = "Company setting"
		return db.RecordAuditDetails(ctx, tx, b, "policy.settings_updated", "policy_settings", b.TenantID, httpx.RequestIDFrom(ctx),
			map[string]string{"acknowledgementDefault": strconv.FormatBool(in.AcknowledgementDefault), "acknowledgementDays": strconv.Itoa(in.AcknowledgementDays),
				"reminderFirstDays": strconv.Itoa(in.ReminderFirstDays), "reminderLastDays": strconv.Itoa(in.ReminderLastDays)})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdatePolicySettings200JSONResponse{Body: s, Headers: api.UpdatePolicySettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}
