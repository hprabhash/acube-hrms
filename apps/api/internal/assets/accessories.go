package assets

// Accessories (IMP-168; owner decision 2026-12-16 item 16, BR-AST-001; AST-007, AST-005): IT keeps
// accessories such as a mouse, headset or charger as countable stock and issues them to people; a
// return puts usable ones back in stock; loss or damage is recorded with a note and handled by HR
// case by case, never a deduction (nothing here touches payroll). Consumables are not tracked. The
// categories and the low-stock mark are the assets settings area (IMP-152): versioned, audited,
// lockable by an org admin. The database takes the stock and refuses to go below zero (migration
// 00080); this package answers in words first.

import (
	"context"
	"errors"
	"fmt"
	"net/http"
	"strings"
	"time"
	"unicode/utf8"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

func (x problem) VisitListMyAccessoriesResponse(w http.ResponseWriter) error       { return x.Write(w) }
func (x problem) VisitListAccessoriesResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitCreateAccessoryResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitGetAccessoryResponse(w http.ResponseWriter) error            { return x.Write(w) }
func (x problem) VisitReplaceAccessoryResponse(w http.ResponseWriter) error        { return x.Write(w) }
func (x problem) VisitIssueAccessoryResponse(w http.ResponseWriter) error          { return x.Write(w) }
func (x problem) VisitReturnAccessoryResponse(w http.ResponseWriter) error         { return x.Write(w) }
func (x problem) VisitGetAccessorySettingsResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateAccessorySettingsResponse(w http.ResponseWriter) error { return x.Write(w) }

func auditDetails(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string, details map[string]string) error {
	return db.RecordAuditDetails(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx), details)
}

// ---- Reading ----

// partsBack is how many of issue x came back, were damaged or lost in parts before it closed (Z-37e).
const partsBack = `coalesce((SELECT sum(p.quantity) FROM accessory_part_returns p WHERE p.tenant_id = x.tenant_id AND p.assignment_id = x.id), 0)`

// accessoryCols reads an item with its category, how many people hold now and whether its stock is
// at or below the company's mark.
const accessoryCols = `i.id, i.name, c.id, c.name, i.in_stock,
	coalesce((SELECT sum(x.quantity - ` + partsBack + `) FROM accessory_assignments x WHERE x.tenant_id = i.tenant_id AND x.item_id = i.id AND x.returned_on IS NULL), 0)::int,
	coalesce(i.in_stock <= (SELECT s.low_stock_level FROM asset_settings s WHERE s.tenant_id = i.tenant_id), false), i.notes, i.updated_at
	FROM accessory_items i JOIN accessory_categories c ON c.tenant_id = i.tenant_id AND c.id = i.category_id`

func scanAccessory(row pgx.Row) (api.Accessory, time.Time, error) {
	var a api.Accessory
	var v time.Time
	err := row.Scan(&a.Id, &a.Name, &a.Category.Id, &a.Category.Name, &a.InStock, &a.Issued, &a.LowStock, &a.Notes, &v)
	a.Version = module.ETag(v)
	return a, v, err
}

func readAccessory(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.AccessoryDetail, time.Time, error) {
	a, v, err := scanAccessory(tx.QueryRow(ctx, `SELECT `+accessoryCols+` WHERE i.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return api.AccessoryDetail{}, v, module.NotFound()
	}
	if err != nil {
		return api.AccessoryDetail{}, v, err
	}
	d := api.AccessoryDetail{Id: a.Id, Name: a.Name, Category: a.Category, InStock: a.InStock, Issued: a.Issued, LowStock: a.LowStock,
		Notes: a.Notes, Version: a.Version, Assignments: []api.AccessoryAssignment{}}
	rows, err := tx.Query(ctx, `SELECT x.id, e.id, e.employee_code, `+displayName+`, x.quantity,
		CASE WHEN x.returned_on IS NULL THEN x.quantity - `+partsBack+` ELSE 0 END::int, x.issued_on, ib.display_name,
		x.returned_on, x.outcome, x.note, rb.display_name
		FROM accessory_assignments x JOIN employees e ON e.tenant_id = x.tenant_id AND e.id = x.employee_id
		LEFT JOIN users ib ON ib.tenant_id = x.tenant_id AND ib.id = x.issued_by
		LEFT JOIN users rb ON rb.tenant_id = x.tenant_id AND rb.id = x.returned_by
		WHERE x.item_id = $1 ORDER BY (x.returned_on IS NULL) DESC, x.issued_on DESC, x.created_at DESC`, id)
	if err != nil {
		return d, v, err
	}
	defer rows.Close()
	for rows.Next() {
		var x api.AccessoryAssignment
		var on time.Time
		var back *time.Time
		var outcome *string
		x.PartReturns = []api.AccessoryPartReturn{}
		if err := rows.Scan(&x.Id, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &x.Quantity, &x.Held, &on, &x.IssuedBy,
			&back, &outcome, &x.Note, &x.ReturnedBy); err != nil {
			return d, v, err
		}
		x.IssuedOn = openapi_types.Date{Time: on}
		if back != nil {
			x.ReturnedOn = &openapi_types.Date{Time: *back}
		}
		if outcome != nil {
			x.Outcome = module.Ptr(api.AccessoryOutcome(*outcome))
		}
		d.Assignments = append(d.Assignments, x)
	}
	if err := rows.Err(); err != nil {
		return d, v, err
	}
	rows.Close()
	return d, v, readPartReturns(ctx, tx, d.Assignments)
}

// readPartReturns fills each issue's part returns, oldest first (Z-37e).
func readPartReturns(ctx context.Context, tx db.Tx, xs []api.AccessoryAssignment) error {
	if len(xs) == 0 {
		return nil
	}
	at := make(map[openapi_types.UUID]int, len(xs))
	ids := make([]openapi_types.UUID, len(xs))
	for i, x := range xs {
		at[x.Id], ids[i] = i, x.Id
	}
	rows, err := tx.Query(ctx, `SELECT p.assignment_id, p.quantity, p.returned_on, p.outcome, p.note, u.display_name
		FROM accessory_part_returns p LEFT JOIN users u ON u.tenant_id = p.tenant_id AND u.id = p.returned_by
		WHERE p.assignment_id = ANY($1) ORDER BY p.returned_on, p.created_at, p.id`, ids)
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var id openapi_types.UUID
		var pr api.AccessoryPartReturn
		var on time.Time
		var outcome string
		if err := rows.Scan(&id, &pr.Quantity, &on, &outcome, &pr.Note, &pr.ReturnedBy); err != nil {
			return err
		}
		pr.ReturnedOn, pr.Outcome = openapi_types.Date{Time: on}, api.AccessoryOutcome(outcome)
		xs[at[id]].PartReturns = append(xs[at[id]].PartReturns, pr)
	}
	return rows.Err()
}

// ---- The caller's accessories ----

func (h *Handlers) ListMyAccessories(ctx context.Context, _ api.ListMyAccessoriesRequestObject) (api.ListMyAccessoriesResponseObject, error) {
	out := api.MyAccessoryList{Data: []api.MyAccessory{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT x.id, i.id, i.name, c.name, (x.quantity - `+partsBack+`)::int, x.issued_on FROM accessory_assignments x
			JOIN accessory_items i ON i.tenant_id = x.tenant_id AND i.id = x.item_id
			JOIN accessory_categories c ON c.tenant_id = i.tenant_id AND c.id = i.category_id
			WHERE x.employee_id = $1 AND x.returned_on IS NULL ORDER BY x.issued_on DESC, i.name, x.id`, me)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var m api.MyAccessory
			var on time.Time
			if err := rows.Scan(&m.AssignmentId, &m.Item.Id, &m.Item.Name, &m.Item.Category, &m.Quantity, &on); err != nil {
				return err
			}
			m.IssuedOn = openapi_types.Date{Time: on}
			out.Data = append(out.Data, m)
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyAccessories200JSONResponse{Body: out}, nil
}

// ---- Stock ----

func (h *Handlers) ListAccessories(ctx context.Context, _ api.ListAccessoriesRequestObject) (api.ListAccessoriesResponseObject, error) {
	out := api.AccessoryList{Data: []api.Accessory{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needView(ctx, tx); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT low_stock_level FROM asset_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&out.LowStockLevel); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+accessoryCols+` ORDER BY lower(c.name), lower(i.name), i.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			a, _, err := scanAccessory(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, a)
		}
		return rows.Err()
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAccessories200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetAccessory(ctx context.Context, req api.GetAccessoryRequestObject) (api.GetAccessoryResponseObject, error) {
	var out api.AccessoryDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needView(ctx, tx); err != nil {
			return err
		}
		var err error
		out, _, err = readAccessory(ctx, tx, req.ItemId)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAccessory200JSONResponse{Body: out, Headers: api.GetAccessory200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

type accessoryIn struct {
	name     string
	category openapi_types.UUID
	stock    int
	notes    *string
}

// checkAccessory reads and checks an item as written: a name unique in its category, a shown category
// (or the item's own, kept), and a count from 0 to 100,000.
func checkAccessory(ctx context.Context, tx db.Tx, in api.AccessoryWrite, self *openapi_types.UUID, current *openapi_types.UUID) (accessoryIn, error) {
	v := accessoryIn{name: strings.TrimSpace(in.Name), category: in.CategoryId, stock: in.InStock, notes: trimmed(in.Notes)}
	if n := utf8.RuneCountInString(v.name); n < 1 || n > 120 {
		return v, module.Invalid("/name", "required", "Name the accessory, up to 120 characters.")
	}
	if v.stock < 0 || v.stock > 100000 {
		return v, module.Invalid("/inStock", "range", "Give a count from 0 to 1,00,000.")
	}
	if v.notes != nil && utf8.RuneCountInString(*v.notes) > 1000 {
		return v, module.Invalid("/notes", "length", "Keep the notes to 1,000 characters.")
	}
	var active bool
	err := tx.QueryRow(ctx, `SELECT active FROM accessory_categories WHERE id = $1`, v.category).Scan(&active)
	if errors.Is(err, pgx.ErrNoRows) {
		return v, module.Invalid("/categoryId", "unknown", "Choose a category.")
	}
	if err != nil {
		return v, err
	}
	if !active && (current == nil || *current != v.category) {
		return v, module.Invalid("/categoryId", "hidden", "This category is hidden. Choose a shown one, or show it again in the accessory settings.")
	}
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM accessory_items WHERE category_id = $1 AND lower(name) = lower($2) AND ($3::uuid IS NULL OR id <> $3))`,
		v.category, v.name, self).Scan(&taken); err != nil {
		return v, err
	}
	if taken {
		return v, module.Conflict("name_taken", "This category already has an accessory with this name.")
	}
	return v, nil
}

func (h *Handlers) CreateAccessory(ctx context.Context, req api.CreateAccessoryRequestObject) (api.CreateAccessoryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.AccessoryDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		v, err := checkAccessory(ctx, tx, *req.Body, nil, nil)
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO accessory_items (tenant_id, category_id, name, in_stock, notes) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			b.TenantID, v.category, v.name, v.stock, v.notes).Scan(&id); err != nil {
			return err
		}
		if out, _, err = readAccessory(ctx, tx, id); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "accessory.created", "accessory", id.String(), map[string]string{"name": v.name, "inStock": fmt.Sprint(v.stock)})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateAccessory201JSONResponse{Body: out, Headers: api.CreateAccessory201ResponseHeaders{
		ETag: module.Ptr(out.Version), Location: module.Location("/accessories/%s", out.Id)}}, nil
}

func (h *Handlers) ReplaceAccessory(ctx context.Context, req api.ReplaceAccessoryRequestObject) (api.ReplaceAccessoryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.AccessoryDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		var cat openapi_types.UUID
		var stock int
		var at time.Time
		err = tx.QueryRow(ctx, `SELECT category_id, in_stock, updated_at FROM accessory_items WHERE id = $1 FOR UPDATE`, req.ItemId).Scan(&cat, &stock, &at)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !at.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		v, err := checkAccessory(ctx, tx, *req.Body, &req.ItemId, &cat)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE accessory_items SET category_id = $2, name = $3, in_stock = $4, notes = $5 WHERE id = $1`,
			req.ItemId, v.category, v.name, v.stock, v.notes); err != nil {
			return err
		}
		if out, _, err = readAccessory(ctx, tx, req.ItemId); err != nil {
			return err
		}
		details := map[string]string{"name": v.name}
		if stock != v.stock {
			// A stock correction after a count, with the old and new counts.
			details["inStock"] = fmt.Sprintf("%d -> %d", stock, v.stock)
		}
		return auditDetails(ctx, tx, b, "accessory.updated", "accessory", req.ItemId.String(), details)
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReplaceAccessory200JSONResponse{Body: out, Headers: api.ReplaceAccessory200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// ---- Issue and return ----

func (h *Handlers) IssueAccessory(ctx context.Context, req api.IssueAccessoryRequestObject) (api.IssueAccessoryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AccessoryDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		// The item's row lock serialises issues of one item; the database checks the stock again.
		var stock int
		err := tx.QueryRow(ctx, `SELECT in_stock FROM accessory_items WHERE id = $1 FOR UPDATE`, req.ItemId).Scan(&stock)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if in.Quantity < 1 || in.Quantity > 100 {
			return module.Invalid("/quantity", "range", "Issue 1 to 100 at a time.")
		}
		var joined time.Time
		var self bool
		err = tx.QueryRow(ctx, `SELECT e.joining_date, app.bound_user_is_employee(e.id) FROM employees e WHERE e.id = $1 AND e.status <> 'exited'`, in.EmployeeId).Scan(&joined, &self)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Invalid("/employeeId", "unknown", "Choose a current employee.")
		}
		if err != nil {
			return err
		}
		if self {
			return module.Invalid("/employeeId", "self", "Ask another IT administrator to issue it to you.")
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.IssuedOn.After(today) {
			return module.Invalid("/issuedOn", "future", "The issue date is today or earlier.")
		}
		if in.IssuedOn.Before(joined) {
			return module.Invalid("/issuedOn", "before_joining", "The issue date is on or after their joining date.")
		}
		if stock < in.Quantity {
			return module.Conflict("out_of_stock", fmt.Sprintf("Only %d in stock.", stock))
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO accessory_assignments (tenant_id, item_id, employee_id, quantity, issued_on) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			b.TenantID, req.ItemId, in.EmployeeId, in.Quantity, in.IssuedOn.Time).Scan(&id); err != nil {
			return err
		}
		if out, _, err = readAccessory(ctx, tx, req.ItemId); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "accessory.issued", "accessory_assignment", id.String(),
			map[string]string{"item": req.ItemId.String(), "employee": in.EmployeeId.String(), "quantity": fmt.Sprint(in.Quantity)})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.IssueAccessory200JSONResponse{Body: out, Headers: api.IssueAccessory200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

func (h *Handlers) ReturnAccessory(ctx context.Context, req api.ReturnAccessoryRequestObject) (api.ReturnAccessoryResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AccessoryDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		var item openapi_types.UUID
		err := tx.QueryRow(ctx, `SELECT item_id FROM accessory_assignments WHERE id = $1`, req.AssignmentId).Scan(&item)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		// The item first, then the assignment: the same order as an issue.
		if _, err := tx.Exec(ctx, `SELECT 1 FROM accessory_items WHERE id = $1 FOR UPDATE`, item); err != nil {
			return err
		}
		var issued time.Time
		var closed, mine bool
		var quantity int
		if err := tx.QueryRow(ctx, `SELECT issued_on, returned_on IS NOT NULL, quantity, app.bound_user_is_employee(employee_id)
			FROM accessory_assignments WHERE id = $1 FOR UPDATE`, req.AssignmentId).Scan(&issued, &closed, &quantity, &mine); err != nil {
			return err
		}
		// Z-37e: earlier part returns leave fewer held, and a return is no earlier than the last part.
		var parts int
		var lastPart *time.Time
		if err := tx.QueryRow(ctx, `SELECT coalesce(sum(quantity), 0)::int, max(returned_on) FROM accessory_part_returns WHERE assignment_id = $1`,
			req.AssignmentId).Scan(&parts, &lastPart); err != nil {
			return err
		}
		if lastPart != nil {
			issued = *lastPart
		}
		held := quantity - parts
		if mine {
			return module.NotFound()
		}
		if closed {
			return module.Conflict("already_returned", "This return is already recorded.")
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.ReturnedOn.Before(issued) || in.ReturnedOn.After(today) {
			return module.Invalid("/returnedOn", "out_of_range", "The return date is from the issue date, or the last part returned, to today.")
		}
		outcome := string(in.Outcome)
		if outcome != "returned" && outcome != "damaged" && outcome != "lost" {
			return module.Invalid("/outcome", "invalid", "Say whether it came back, came back damaged or was lost.")
		}
		note := trimmed(in.Note)
		if note != nil && utf8.RuneCountInString(*note) > 1000 {
			return module.Invalid("/note", "length", "Keep the note to 1,000 characters.")
		}
		if outcome != "returned" && note == nil {
			return module.Invalid("/note", "required", "Say what happened: loss or damage is recorded with a note.")
		}
		back, part := held, false
		if in.Quantity != nil {
			if *in.Quantity < 1 || *in.Quantity > held {
				return module.Invalid("/quantity", "more_than_held", fmt.Sprintf("They hold %d; record 1 to %d.", held, held))
			}
			back, part = *in.Quantity, *in.Quantity < held
		}
		if part {
			if _, err := tx.Exec(ctx, `INSERT INTO accessory_part_returns (tenant_id, assignment_id, quantity, returned_on, outcome, note)
				VALUES ($1, $2, $3, $4, $5, $6)`, b.TenantID, req.AssignmentId, back, in.ReturnedOn.Time, outcome, note); err != nil {
				return err
			}
		} else if _, err := tx.Exec(ctx, `UPDATE accessory_assignments SET returned_on = $2, outcome = $3, note = $4 WHERE id = $1`,
			req.AssignmentId, in.ReturnedOn.Time, outcome, note); err != nil {
			return err
		}
		quantity = back
		if out, _, err = readAccessory(ctx, tx, item); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "accessory.returned", "accessory_assignment", req.AssignmentId.String(),
			map[string]string{"item": item.String(), "outcome": outcome, "quantity": fmt.Sprint(quantity), "part": fmt.Sprint(part)})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReturnAccessory200JSONResponse{Body: out, Headers: api.ReturnAccessory200ResponseHeaders{ETag: module.Ptr(out.Version)}}, nil
}

// ---- Settings ----

func readAccessorySettings(ctx context.Context, tx db.Tx) (api.AccessorySettings, time.Time, error) {
	s := api.AccessorySettings{Categories: []api.AccessoryCategory{}}
	var v time.Time
	// The source is the company's latest version's (IMP-152), else the area's default. RLS keeps to the
	// company too; the filter says so (Codex review).
	if err := tx.QueryRow(ctx, `SELECT s.low_stock_level, s.licence_warning_days, s.repair_sla_days, s.replacement_sla_days, s.updated_at,
		coalesce((SELECT x.source FROM policy_setting_versions x WHERE x.tenant_id = s.tenant_id AND x.area = 'assets' ORDER BY x.version DESC LIMIT 1),
			(SELECT p.default_source FROM app.policy_setting_areas p WHERE p.key = 'assets'))
		FROM asset_settings s WHERE s.tenant_id = app.current_tenant_id()`).Scan(&s.LowStockLevel, &s.LicenceWarningDays, &s.RepairSlaDays, &s.ReplacementSlaDays, &v, &s.Source); err != nil {
		return s, v, err
	}
	s.Version = module.ETag(v)
	rows, err := tx.Query(ctx, `SELECT c.id, c.name, c.active, (SELECT count(*) FROM accessory_items i WHERE i.tenant_id = c.tenant_id AND i.category_id = c.id)::int
		FROM accessory_categories c ORDER BY c.id`)
	if err != nil {
		return s, v, err
	}
	defer rows.Close()
	for rows.Next() {
		var c api.AccessoryCategory
		if err := rows.Scan(&c.Id, &c.Name, &c.Active, &c.Items); err != nil {
			return s, v, err
		}
		s.Categories = append(s.Categories, c)
	}
	return s, v, rows.Err()
}

func (h *Handlers) GetAccessorySettings(ctx context.Context, _ api.GetAccessorySettingsRequestObject) (api.GetAccessorySettingsResponseObject, error) {
	var s api.AccessorySettings
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needView(ctx, tx); err != nil {
			return err
		}
		var err error
		s, _, err = readAccessorySettings(ctx, tx)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAccessorySettings200JSONResponse{Body: s, Headers: api.GetAccessorySettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}

type categoryIn struct {
	id     *openapi_types.UUID // nil for a new category
	name   string
	active bool
}

// checkCategories reads the list as sent: names of 1 to 60 characters, unique whatever the case,
// each id at most once and known, and every existing category kept (hide one instead).
func checkCategories(in []api.AccessoryCategoryPut, existing map[openapi_types.UUID]categoryIn) ([]categoryIn, error) {
	if len(in) > 100 {
		return nil, module.Invalid("/categories", "too_many", "Keep to 100 categories.")
	}
	out := make([]categoryIn, 0, len(in))
	names := map[string]bool{}
	ids := map[openapi_types.UUID]bool{}
	for i, c := range in {
		at := fmt.Sprintf("/categories/%d", i)
		name := strings.TrimSpace(c.Name)
		if n := utf8.RuneCountInString(name); n < 1 || n > 60 {
			return nil, module.Invalid(at+"/name", "required", "Name each category, up to 60 characters.")
		}
		if key := strings.ToLower(name); names[key] {
			return nil, module.Invalid(at+"/name", "duplicate", "Each category needs its own name.")
		} else {
			names[key] = true
		}
		if c.Id != nil {
			if _, ok := existing[*c.Id]; !ok || ids[*c.Id] {
				return nil, module.Invalid(at+"/id", "unknown", "This category does not exist. Reload the settings.")
			}
			ids[*c.Id] = true
		}
		out = append(out, categoryIn{id: c.Id, name: name, active: c.Active})
	}
	if len(ids) != len(existing) {
		return nil, module.Invalid("/categories", "missing", "Keep every category. Hide one you no longer use: its accessories keep it.")
	}
	return out, nil
}

func (h *Handlers) UpdateAccessorySettings(ctx context.Context, req api.UpdateAccessorySettingsRequestObject) (api.UpdateAccessorySettingsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var s api.AccessorySettings
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManage(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		if in.LowStockLevel < 0 || in.LowStockLevel > 1000 {
			return module.Invalid("/lowStockLevel", "range", "Give 0 to 1,000.")
		}
		if in.LicenceWarningDays != nil && (*in.LicenceWarningDays < 1 || *in.LicenceWarningDays > 365) {
			return module.Invalid("/licenceWarningDays", "range", "Give 1 to 365 days.")
		}
		// D-78 (9): each left out keeps its value.
		if in.RepairSlaDays != nil && (*in.RepairSlaDays < 1 || *in.RepairSlaDays > 60) {
			return module.Invalid("/repairSlaDays", "range", "Give 1 to 60 working days.")
		}
		if in.ReplacementSlaDays != nil && (*in.ReplacementSlaDays < 1 || *in.ReplacementSlaDays > 60) {
			return module.Invalid("/replacementSlaDays", "range", "Give 1 to 60 working days.")
		}
		// The settings row first: a stale version stops here, before any category changes.
		tag, err := tx.Exec(ctx, `UPDATE asset_settings SET low_stock_level = $2, licence_warning_days = coalesce($3, licence_warning_days),
			repair_sla_days = coalesce($4, repair_sla_days), replacement_sla_days = coalesce($5, replacement_sla_days)
			WHERE tenant_id = app.current_tenant_id() AND updated_at = $1`, version, in.LowStockLevel, in.LicenceWarningDays, in.RepairSlaDays, in.ReplacementSlaDays)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.Refuse(httpx.StaleVersion())
		}
		existing := map[openapi_types.UUID]categoryIn{}
		rows, err := tx.Query(ctx, `SELECT id, name, active FROM accessory_categories FOR UPDATE`)
		if err != nil {
			return err
		}
		for rows.Next() {
			var c categoryIn
			var id openapi_types.UUID
			if err := rows.Scan(&id, &c.name, &c.active); err != nil {
				rows.Close()
				return err
			}
			existing[id] = c
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		list, err := checkCategories(in.Categories, existing)
		if err != nil {
			return err
		}
		// Renamed categories take a placeholder name first, so names may be swapped in one save.
		for _, c := range list {
			if c.id != nil && existing[*c.id].name != c.name {
				if _, err := tx.Exec(ctx, `UPDATE accessory_categories SET name = '~' || id::text WHERE id = $1`, *c.id); err != nil {
					return err
				}
			}
		}
		var words []string
		for _, c := range list {
			switch {
			case c.id == nil:
				if _, err := tx.Exec(ctx, `INSERT INTO accessory_categories (tenant_id, name, active) VALUES ($1, $2, $3)`, b.TenantID, c.name, c.active); err != nil {
					return err
				}
			case existing[*c.id].name != c.name || existing[*c.id].active != c.active:
				if _, err := tx.Exec(ctx, `UPDATE accessory_categories SET name = $2, active = $3 WHERE id = $1`, *c.id, c.name, c.active); err != nil {
					return err
				}
			}
			w := c.name
			if !c.active {
				w += " (hidden)"
			}
			words = append(words, w)
		}
		if s, _, err = readAccessorySettings(ctx, tx); err != nil {
			return err
		}
		// The new version is recorded at commit (IMP-152's deferred trigger), with this source.
		s.Source = "Company setting"
		return auditDetails(ctx, tx, b, "accessory.settings_updated", "asset_settings", b.TenantID,
			map[string]string{"lowStockLevel": fmt.Sprint(in.LowStockLevel), "licenceWarningDays": fmt.Sprint(s.LicenceWarningDays),
				"repairSlaDays": fmt.Sprint(s.RepairSlaDays), "replacementSlaDays": fmt.Sprint(s.ReplacementSlaDays), "categories": strings.Join(words, ", ")})
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.UpdateAccessorySettings200JSONResponse{Body: s, Headers: api.UpdateAccessorySettings200ResponseHeaders{ETag: module.Ptr(s.Version)}}, nil
}
