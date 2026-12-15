// Package projects serves clients, projects and assignments (S11; PRJ-001 to PRJ-004) and
// assignment billing rates (BR-PRJ-001). Scope (IMP-064): a grant for all branches is all
// scope; a grant limited to branches is project scope, covering the projects whose manager is
// the caller's own employee record. Clients and billing rates need all scope. The database
// enforces the same write scope and the rate restrictions (migration 00022).
package projects

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"regexp"
	"strconv"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const (
	masterView    = "projects.master.view"
	masterManage  = "projects.master.manage"
	assignView    = "projects.assignments.view"
	assignManage  = "projects.assignments.manage"
	billingView   = "projects.billing.view"
	billingManage = "projects.billing.manage"

	stateExclusion = "23P01"
)

// Handlers serves the project operations.
type Handlers struct{ module.Base }

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

var (
	codeRE    = regexp.MustCompile(`^[A-Z0-9][A-Z0-9_-]{0,19}$`)
	hoursRE   = regexp.MustCompile(`^\d{1,8}(\.\d{1,2})?$`)
	percentRE = regexp.MustCompile(`^\d{1,3}(\.\d{1,2})?$`)
	amountRE  = regexp.MustCompile(`^\d{1,10}(\.\d{1,2})?$`)
	currRE    = regexp.MustCompile(`^[A-Z]{3}$`)
)

const codeHelp = "Use 1 to 20 capital letters, digits, hyphens or underscores, starting with a letter or digit."

// ---- Scope ----

// allScope: the bound user may use code through a grant for all branches.
func allScope(ctx context.Context, tx db.Tx, code string) (bool, error) {
	var ok bool
	err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, code).Scan(&ok)
	return ok, err
}

// needAll refuses with 403 unless the bound user holds code with all scope.
func needAll(ctx context.Context, tx db.Tx, code string) error {
	if err := module.Need(ctx, tx, code); err != nil {
		return err
	}
	ok, err := allScope(ctx, tx, code)
	if err != nil {
		return err
	}
	if !ok {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// covers reports whether the project exists in the company and whether code covers it.
func covers(ctx context.Context, tx db.Tx, code string, project openapi_types.UUID) (exists, ok bool, err error) {
	err = tx.QueryRow(ctx, `SELECT app.bound_user_covers_project($1, manager_employee_id) FROM projects WHERE id = $2`, code, project).Scan(&ok)
	if errors.Is(err, pgx.ErrNoRows) {
		return false, false, nil
	}
	return err == nil, ok, err
}

// ownEmployee is the bound user's employee record, if one is linked.
func ownEmployee(ctx context.Context, tx db.Tx, b db.Binding) (*openapi_types.UUID, error) {
	var id openapi_types.UUID
	err := tx.QueryRow(ctx, `SELECT id FROM employees WHERE user_id = $1`, b.UserID).Scan(&id)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	return &id, nil
}

// ---- Paging ----

type cursor struct {
	Sort string `json:"s"`
	Key  string `json:"k"`
	ID   string `json:"i"`
}

func encodeCursor(c cursor) string {
	b, _ := json.Marshal(c)
	return base64.RawURLEncoding.EncodeToString(b)
}

// decodeCursor reads a cursor written for this sort; a bad one is a 422.
func decodeCursor(s *string, sort string) (*cursor, error) {
	if s == nil {
		return nil, nil
	}
	var c cursor
	b, err := base64.RawURLEncoding.DecodeString(*s)
	bad := module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	if err != nil || json.Unmarshal(b, &c) != nil || c.Sort != sort {
		return nil, bad
	}
	var id openapi_types.UUID
	if id.UnmarshalText([]byte(c.ID)) != nil {
		return nil, bad
	}
	// Date sorts key on the ISO date.
	if strings.TrimPrefix(sort, "-") == "startDate" {
		if _, err := time.Parse("2006-01-02", c.Key); err != nil {
			return nil, bad
		}
	}
	return &c, nil
}

func limitOf(l *int) int {
	if l == nil {
		return 25
	}
	return *l
}

func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	v := strings.TrimSpace(*s)
	if v == "" {
		return nil
	}
	return &v
}

func name(pointer, s string) (string, error) {
	v := strings.TrimSpace(s)
	if v == "" || len([]rune(v)) > 200 {
		return "", module.Invalid(pointer, "invalid", "Enter a name of 1 to 200 characters.")
	}
	return v, nil
}

func dateOf(d *openapi_types.Date) *time.Time {
	if d == nil {
		return nil
	}
	return &d.Time
}

func apiDate(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}

func sameRef(a, b *openapi_types.UUID) bool {
	if a == nil || b == nil {
		return a == nil && b == nil
	}
	return *a == *b
}

// ---- Clients ----

// clientSelect reads clients with the approved hours of their projects the caller may read
// (app.project_hour_totals applies the project scope).
const clientSelect = `SELECT c.id, c.code, c.name, c.status, c.industry, c.city, c.contact_name, c.contact_role, c.contact_email,
	c.contact_phone, c.billing_address, coalesce((SELECT sum(t.approved_hours) FROM app.project_hour_totals() t
	JOIN projects hp ON hp.tenant_id = c.tenant_id AND hp.id = t.project_id WHERE hp.client_id = c.id), 0)::numeric(12, 2)::text, c.updated_at
	FROM clients c`

func scanClient(row pgx.Row) (api.Client, time.Time, error) {
	var c api.Client
	var v time.Time
	var status string
	err := row.Scan(&c.Id, &c.Code, &c.Name, &status, &c.Industry, &c.City, &c.ContactName, &c.ContactRole, &c.ContactEmail,
		&c.ContactPhone, &c.BillingAddress, &c.ApprovedHours, &v)
	c.Status, c.Version = api.ActiveStatus(status), module.ETag(v)
	return c, v, err
}

func loadClient(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Client, time.Time, error) {
	return scanClient(tx.QueryRow(ctx, clientSelect+` WHERE c.id = $1`, id))
}

var (
	emailRE = regexp.MustCompile(`^[^@\s]+@[^@\s]+\.[^@\s]+$`)
	phoneRE = regexp.MustCompile(`^\+?[0-9][0-9 ()-]{5,23}$`)
)

// clientFields are a client's optional descriptive fields, trimmed (blank is none).
type clientFields struct {
	industry, city, contactName, contactRole, contactEmail, contactPhone, billingAddress *string
}

// optional trims v; blank is none; longer than max runes is a 422 at pointer.
func optional(pointer string, v *string, max int, what string) (*string, error) {
	t := trimmed(v)
	if t != nil && len([]rune(*t)) > max {
		return nil, module.Invalid(pointer, "too_long", "Keep the "+what+" to "+strconv.Itoa(max)+" characters.")
	}
	return t, nil
}

// check validates every field, in form order.
func (f *clientFields) check() error {
	var err error
	if f.industry, err = optional("/industry", f.industry, 100, "industry"); err != nil {
		return err
	}
	if f.city, err = optional("/city", f.city, 100, "city"); err != nil {
		return err
	}
	if f.contactName, err = optional("/contactName", f.contactName, 200, "contact's name"); err != nil {
		return err
	}
	if f.contactRole, err = optional("/contactRole", f.contactRole, 100, "contact's role"); err != nil {
		return err
	}
	if f.contactEmail, err = optional("/contactEmail", f.contactEmail, 254, "email"); err != nil {
		return err
	}
	if f.contactEmail != nil && !emailRE.MatchString(*f.contactEmail) {
		return module.Invalid("/contactEmail", "invalid", "Enter a valid email.")
	}
	if f.contactPhone, err = optional("/contactPhone", f.contactPhone, 25, "phone"); err != nil {
		return err
	}
	if f.contactPhone != nil && !phoneRE.MatchString(*f.contactPhone) {
		return module.Invalid("/contactPhone", "invalid", "Enter a phone number of 6 to 24 digits, spaces, brackets or hyphens, optionally starting with +.")
	}
	if f.billingAddress, err = optional("/billingAddress", f.billingAddress, 1000, "billing address"); err != nil {
		return err
	}
	return nil
}

// codeFrom makes a client code from a name: capitals and digits, other runs as one hyphen, at
// most 20 characters; "CLIENT" when nothing is left.
func codeFrom(n string) string {
	var b strings.Builder
	dash := false
	for _, r := range strings.ToUpper(n) {
		if (r >= 'A' && r <= 'Z') || (r >= '0' && r <= '9') {
			if dash && b.Len() > 0 {
				b.WriteByte('-')
			}
			b.WriteRune(r)
			dash = false
		} else {
			dash = true
		}
	}
	s := b.String()
	if len(s) > 20 {
		s = strings.TrimRight(s[:20], "-")
	}
	if s == "" {
		s = "CLIENT"
	}
	return s
}

// freeCode is base, or base with the first free suffix "-2" to "-99" (cut to fit 20).
func freeCode(ctx context.Context, tx db.Tx, base string) (string, error) {
	taken := map[string]bool{}
	rows, err := tx.Query(ctx, `SELECT code FROM clients WHERE left(code, $2) = $1`, base[:min(len(base), 17)], min(len(base), 17))
	if err != nil {
		return "", err
	}
	for rows.Next() {
		var c string
		if err := rows.Scan(&c); err != nil {
			rows.Close()
			return "", err
		}
		taken[c] = true
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return "", err
	}
	if !taken[base] {
		return base, nil
	}
	for i := 2; i < 100; i++ {
		suffix := "-" + strconv.Itoa(i)
		c := strings.TrimRight(base[:min(len(base), 20-len(suffix))], "-") + suffix
		if !taken[c] {
			return c, nil
		}
	}
	return "", module.Conflict("duplicate_code", "A client with this code already exists")
}

func (h *Handlers) ListClients(ctx context.Context, req api.ListClientsRequestObject) (api.ListClientsResponseObject, error) {
	out := api.ClientPage{Data: []api.Client{}}
	limit := limitOf(req.Params.Limit)
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		cur, err := decodeCursor(req.Params.Cursor, "code")
		if err != nil {
			return err
		}
		var status, key, id *string
		if req.Params.Status != nil {
			status = module.Ptr(string(*req.Params.Status))
		}
		if cur != nil {
			key, id = &cur.Key, &cur.ID
		}
		rows, err := tx.Query(ctx, clientSelect+`
			WHERE ($1::text IS NULL OR c.status = $1) AND ($2::text IS NULL OR (c.code, c.id) > ($2, $3::uuid))
			ORDER BY c.code, c.id LIMIT $4`, status, key, id, limit+1)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			c, _, err := scanClient(rows)
			if err != nil {
				return err
			}
			if len(out.Data) == limit {
				last := out.Data[limit-1]
				out.Page.NextCursor = module.Ptr(encodeCursor(cursor{Sort: "code", Key: string(last.Code), ID: last.Id.String()}))
				break
			}
			out.Data = append(out.Data, c)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	out.Page.Limit = limit
	return api.ListClients200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateClient(ctx context.Context, req api.CreateClientRequestObject) (api.CreateClientResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	var c api.Client
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, masterManage); err != nil {
			return err
		}
		in := req.Body
		code := trimmed(in.Code)
		if code != nil && !codeRE.MatchString(*code) {
			return module.Invalid("/code", "invalid", codeHelp)
		}
		n, err := name("/name", in.Name)
		if err != nil {
			return err
		}
		f := clientFields{in.Industry, in.City, in.ContactName, in.ContactRole, in.ContactEmail, in.ContactPhone, in.BillingAddress}
		if err := f.check(); err != nil {
			return err
		}
		if code == nil {
			c, err := freeCode(ctx, tx, codeFrom(n))
			if err != nil {
				return err
			}
			code = &c
		}
		var id openapi_types.UUID
		err = tx.QueryRow(ctx, `INSERT INTO clients (tenant_id, code, name, industry, city, contact_name, contact_role, contact_email, contact_phone, billing_address)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10) RETURNING id`,
			b.TenantID, *code, n, f.industry, f.city, f.contactName, f.contactRole, f.contactEmail, f.contactPhone, f.billingAddress).Scan(&id)
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_code", "A client with this code already exists")
		}
		if err != nil {
			return err
		}
		if c, v, err = loadClient(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "client.created", "client", id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateClient201JSONResponse{Body: c, Headers: api.CreateClient201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/clients/%s", c.Id)}}, nil
}

func (h *Handlers) UpdateClient(ctx context.Context, req api.UpdateClientRequestObject) (api.UpdateClientResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	var c api.Client
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAll(ctx, tx, masterManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var curV time.Time
		err = tx.QueryRow(ctx, `SELECT updated_at FROM clients WHERE id = $1 FOR NO KEY UPDATE`, req.ClientId).Scan(&curV)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		cur, _, err := loadClient(ctx, tx, req.ClientId)
		if err != nil {
			return err
		}
		in := req.Body
		n, status := cur.Name, string(cur.Status)
		if in.Name != nil {
			if n, err = name("/name", *in.Name); err != nil {
				return err
			}
		}
		if in.Status != nil {
			status = string(*in.Status)
		}
		f := clientFields{cur.Industry, cur.City, cur.ContactName, cur.ContactRole, cur.ContactEmail, cur.ContactPhone, cur.BillingAddress}
		for _, x := range []struct {
			field string
			dst   **string
			src   *string
		}{
			{"industry", &f.industry, in.Industry}, {"city", &f.city, in.City}, {"contactName", &f.contactName, in.ContactName},
			{"contactRole", &f.contactRole, in.ContactRole}, {"contactEmail", &f.contactEmail, in.ContactEmail},
			{"contactPhone", &f.contactPhone, in.ContactPhone}, {"billingAddress", &f.billingAddress, in.BillingAddress},
		} {
			if httpx.BodyHas(ctx, x.field) {
				*x.dst = x.src
			}
		}
		if err := f.check(); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE clients SET name = $2, status = $3, industry = $4, city = $5, contact_name = $6, contact_role = $7,
			contact_email = $8, contact_phone = $9, billing_address = $10 WHERE id = $1`,
			req.ClientId, n, status, f.industry, f.city, f.contactName, f.contactRole, f.contactEmail, f.contactPhone, f.billingAddress); err != nil {
			return err
		}
		if c, v, err = loadClient(ctx, tx, req.ClientId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "client.updated", "client", c.Id.String())
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateClient200JSONResponse{Body: c, Headers: api.UpdateClient200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

// ---- Projects ----

const personName = `coalesce(nullif(btrim(m.preferred_name), ''), m.first_name || ' ' || m.last_name)`

const projectSelect = `SELECT p.id, p.code, p.name, p.description, c.id, c.code, c.name, m.id, m.employee_code, ` + personName + `,
	p.billable, p.estimated_hours::text, p.start_date, p.end_date, p.status, p.warn_at_percent, p.external_key,
	coalesce(h.approved_hours, 0)::numeric(12, 2)::text, p.updated_at
	FROM projects p JOIN clients c ON c.tenant_id = p.tenant_id AND c.id = p.client_id
	LEFT JOIN employees m ON m.tenant_id = p.tenant_id AND m.id = p.manager_employee_id
	LEFT JOIN app.project_hour_totals() h ON h.project_id = p.id`

// visible: the bound user may read the project (view or manage covers it).
const visible = `(app.bound_user_covers_project('` + masterView + `', p.manager_employee_id)
	OR app.bound_user_covers_project('` + masterManage + `', p.manager_employee_id))`

func scanProject(row pgx.Row) (api.Project, time.Time, error) {
	var p api.Project
	var v, start time.Time
	var mID *openapi_types.UUID
	var mCode, mName *string
	var end *time.Time
	var status string
	var warn int16
	err := row.Scan(&p.Id, &p.Code, &p.Name, &p.Description, &p.Client.Id, &p.Client.Code, &p.Client.Name, &mID, &mCode, &mName,
		&p.Billable, &p.EstimatedHours, &start, &end, &status, &warn, &p.ExternalKey, &p.ApprovedHours, &v)
	p.WarnAtPercent = api.WarnAtPercent(warn)
	if mID != nil {
		p.Manager = &api.PersonRef{Id: *mID, EmployeeCode: *mCode, DisplayName: *mName}
	}
	p.StartDate, p.EndDate, p.Status, p.Version = openapi_types.Date{Time: start}, apiDate(end), api.ProjectStatus(status), module.ETag(v)
	return p, v, err
}

func loadProject(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Project, time.Time, error) {
	return scanProject(tx.QueryRow(ctx, projectSelect+` WHERE p.id = $1`, id))
}

func (h *Handlers) ListProjects(ctx context.Context, req api.ListProjectsRequestObject) (api.ListProjectsResponseObject, error) {
	out := api.ProjectPage{Data: []api.Project{}}
	limit := limitOf(req.Params.Limit)
	sort := "code"
	if req.Params.Sort != nil {
		sort = string(*req.Params.Sort)
	}
	col, dir, cmp := "p.code", "ASC", ">"
	if strings.TrimPrefix(sort, "-") == "startDate" {
		col = "p.start_date::text"
	}
	if strings.HasPrefix(sort, "-") {
		dir, cmp = "DESC", "<"
	}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		cur, err := decodeCursor(req.Params.Cursor, sort)
		if err != nil {
			return err
		}
		var status, key, id *string
		if req.Params.Status != nil {
			status = module.Ptr(string(*req.Params.Status))
		}
		if cur != nil {
			key, id = &cur.Key, &cur.ID
		}
		rows, err := tx.Query(ctx, projectSelect+` WHERE `+visible+`
			AND ($1::text IS NULL OR p.status = $1) AND ($2::uuid IS NULL OR p.client_id = $2) AND ($3::boolean IS NULL OR p.billable = $3)
			AND ($4::text IS NULL OR (`+col+`, p.id) `+cmp+` ($4, $5::uuid))
			ORDER BY `+col+` `+dir+`, p.id `+dir+` LIMIT $6`, status, req.Params.ClientId, req.Params.Billable, key, id, limit+1)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			p, _, err := scanProject(rows)
			if err != nil {
				return err
			}
			if len(out.Data) == limit {
				last := out.Data[limit-1]
				k := string(last.Code)
				if col != "p.code" {
					k = last.StartDate.Format("2006-01-02")
				}
				out.Page.NextCursor = module.Ptr(encodeCursor(cursor{Sort: sort, Key: k, ID: last.Id.String()}))
				break
			}
			out.Data = append(out.Data, p)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	out.Page.Limit = limit
	return api.ListProjects200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetProject(ctx context.Context, req api.GetProjectRequestObject) (api.GetProjectResponseObject, error) {
	var p api.Project
	var v time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, masterView); err != nil {
			return err
		}
		var err error
		p, v, err = scanProject(tx.QueryRow(ctx, projectSelect+` WHERE p.id = $1 AND `+visible, req.ProjectId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetProject200JSONResponse{Body: p, Headers: api.GetProject200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}

func checkHours(h *string) error {
	if h != nil && !hoursRE.MatchString(*h) {
		return module.Invalid("/estimatedHours", "invalid", "Enter hours as a number with up to 2 decimal places.")
	}
	return nil
}

func checkDescription(d *string) error {
	if d != nil && len([]rune(*d)) > 4000 {
		return module.Invalid("/description", "too_long", "Keep the description to 4,000 characters.")
	}
	return nil
}

// defaultWarnAt: warn when approved hours reach 80% of the estimate (provisional default,
// IMP-133; the database default is the same).
const defaultWarnAt = 80

var keyRE = regexp.MustCompile(`^[A-Z][A-Z0-9_]{1,9}$`)

func checkWarn(w int) error {
	if w < 1 || w > 100 {
		return module.Invalid("/warnAtPercent", "invalid", "Use 1 to 100%.")
	}
	return nil
}

func keyConflict() error {
	return module.Conflict("duplicate_external_key", "Another project already uses this key")
}

// keyTaken: err is the unique violation of the external key.
func keyTaken(err error) bool {
	var pe *pgconn.PgError
	return errors.As(err, &pe) && pe.Code == db.StateUnique && pe.ConstraintName == "projects_tenant_id_external_key_key"
}

// checkKey: the external key has the format and no other project of the company uses it.
func checkKey(ctx context.Context, tx db.Tx, key *string, self *openapi_types.UUID) error {
	if key == nil {
		return nil
	}
	if !keyRE.MatchString(*key) {
		return module.Invalid("/externalKey", "invalid", "Use 2 to 10 capital letters, digits or underscores, starting with a letter.")
	}
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM projects WHERE external_key = $1 AND ($2::uuid IS NULL OR id <> $2))`, *key, self).Scan(&taken); err != nil {
		return err
	}
	if taken {
		return keyConflict()
	}
	return nil
}

// checkManager: the manager is an employee of the company; with project scope only, it must be
// the caller, so the project stays in their scope (otherwise 403).
func checkManager(ctx context.Context, tx db.Tx, b db.Binding, m *openapi_types.UUID) error {
	if m != nil {
		var n int
		if err := tx.QueryRow(ctx, `SELECT count(*) FROM employees WHERE id = $1`, *m).Scan(&n); err != nil {
			return err
		}
		if n == 0 {
			return module.Invalid("/managerEmployeeId", "not_found", "Choose an employee of this company.")
		}
	}
	all, err := allScope(ctx, tx, masterManage)
	if err != nil || all {
		return err
	}
	own, err := ownEmployee(ctx, tx, b)
	if err != nil {
		return err
	}
	if m == nil || own == nil || *own != *m {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

func (h *Handlers) CreateProject(ctx context.Context, req api.CreateProjectRequestObject) (api.CreateProjectResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var p api.Project
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, masterManage); err != nil {
			return err
		}
		if !codeRE.MatchString(string(in.Code)) {
			return module.Invalid("/code", "invalid", codeHelp)
		}
		n, err := name("/name", in.Name)
		if err != nil {
			return err
		}
		if err := checkDescription(in.Description); err != nil {
			return err
		}
		if err := checkHours(in.EstimatedHours); err != nil {
			return err
		}
		if in.EndDate != nil && in.EndDate.Before(in.StartDate.Time) {
			return module.Invalid("/endDate", "before_start", "The end date cannot be before the start date.")
		}
		var clientStatus string
		err = tx.QueryRow(ctx, `SELECT status FROM clients WHERE id = $1`, in.ClientId).Scan(&clientStatus)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Invalid("/clientId", "not_found", "Choose a client of this company.")
		}
		if err != nil {
			return err
		}
		if clientStatus != "active" {
			return module.Invalid("/clientId", "inactive", "Choose an active client.")
		}
		if err := checkManager(ctx, tx, b, in.ManagerEmployeeId); err != nil {
			return err
		}
		billable := in.Billable != nil && *in.Billable
		warn := defaultWarnAt
		if in.WarnAtPercent != nil {
			warn = int(*in.WarnAtPercent)
		}
		if err := checkWarn(warn); err != nil {
			return err
		}
		key := (*string)(in.ExternalKey)
		if err := checkKey(ctx, tx, key, nil); err != nil {
			return err
		}
		var id openapi_types.UUID
		err = tx.QueryRow(ctx, `INSERT INTO projects (tenant_id, client_id, code, name, description, manager_employee_id, billable, estimated_hours, start_date, end_date,
			warn_at_percent, external_key)
			VALUES ($1, $2, $3, $4, $5, $6, $7, $8::numeric, $9, $10, $11, $12) RETURNING id`,
			b.TenantID, in.ClientId, string(in.Code), n, trimmed(in.Description), in.ManagerEmployeeId, billable, in.EstimatedHours,
			in.StartDate.Time, dateOf(in.EndDate), warn, key).Scan(&id)
		if keyTaken(err) {
			return keyConflict()
		}
		if db.SQLState(err) == db.StateUnique {
			return module.Conflict("duplicate_code", "A project with this code already exists")
		}
		if err != nil {
			return err
		}
		if p, v, err = loadProject(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "project.created", "project", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateProject201JSONResponse{Body: p, Headers: api.CreateProject201ResponseHeaders{
		ETag: module.Ptr(module.ETag(v)), Location: module.Location("/projects/%s", p.Id)}}, nil
}

func (h *Handlers) UpdateProject(ctx context.Context, req api.UpdateProjectRequestObject) (api.UpdateProjectResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("projects: no body")
	}
	in := req.Body
	var p api.Project
	var v time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, masterManage); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var curV time.Time
		var manager *openapi_types.UUID
		var ok bool
		err = tx.QueryRow(ctx, `SELECT updated_at, manager_employee_id, app.bound_user_covers_project($2, manager_employee_id)
			FROM projects WHERE id = $1 FOR NO KEY UPDATE`, req.ProjectId, masterManage).Scan(&curV, &manager, &ok)
		if errors.Is(err, pgx.ErrNoRows) || (err == nil && !ok) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curV.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		cur, _, err := loadProject(ctx, tx, req.ProjectId)
		if err != nil {
			return err
		}
		n, desc, est, end, status, billable := cur.Name, cur.Description, cur.EstimatedHours, dateOf(cur.EndDate), string(cur.Status), cur.Billable
		if in.Name != nil {
			if n, err = name("/name", *in.Name); err != nil {
				return err
			}
		}
		if httpx.BodyHas(ctx, "description") {
			if err := checkDescription(in.Description); err != nil {
				return err
			}
			desc = trimmed(in.Description)
		}
		if httpx.BodyHas(ctx, "estimatedHours") {
			if err := checkHours(in.EstimatedHours); err != nil {
				return err
			}
			est = in.EstimatedHours
		}
		if httpx.BodyHas(ctx, "endDate") {
			end = dateOf(in.EndDate)
			if end != nil && end.Before(cur.StartDate.Time) {
				return module.Invalid("/endDate", "before_start", "The end date cannot be before the start date.")
			}
		}
		if httpx.BodyHas(ctx, "managerEmployeeId") && !sameRef(in.ManagerEmployeeId, manager) {
			if err := checkManager(ctx, tx, b, in.ManagerEmployeeId); err != nil {
				return err
			}
			manager = in.ManagerEmployeeId
		}
		if in.Status != nil {
			status = string(*in.Status)
		}
		if in.Billable != nil {
			billable = *in.Billable
		}
		warn, key := int(cur.WarnAtPercent), cur.ExternalKey
		if in.WarnAtPercent != nil {
			warn = int(*in.WarnAtPercent)
			if err := checkWarn(warn); err != nil {
				return err
			}
		}
		if httpx.BodyHas(ctx, "externalKey") {
			key = (*string)(in.ExternalKey)
			if err := checkKey(ctx, tx, key, &req.ProjectId); err != nil {
				return err
			}
		}
		_, err = tx.Exec(ctx, `UPDATE projects SET name = $2, description = $3, manager_employee_id = $4, billable = $5,
			estimated_hours = $6::numeric, end_date = $7, status = $8, warn_at_percent = $9, external_key = $10 WHERE id = $1`,
			req.ProjectId, n, desc, manager, billable, est, end, status, warn, key)
		if keyTaken(err) {
			return keyConflict()
		}
		if err != nil {
			return err
		}
		if p, v, err = loadProject(ctx, tx, req.ProjectId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "project.updated", "project", p.Id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateProject200JSONResponse{Body: p, Headers: api.UpdateProject200ResponseHeaders{ETag: module.Ptr(module.ETag(v))}}, nil
}
