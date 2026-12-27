// Package assets serves assets (S13; IMP-069) on provisional rules (BR-AST-001 option A,
// "track custody only"; X-27 open): IT's inventory, handovers the holder acknowledges,
// returns, and requests to IT that IT moves through stages without an approval chain.
// Since Z-37a (owner decision D-27 (1)) assets.view and assets.manage work in the branches a grant
// covers: an asset belongs to a branch, or to none (all-branch IT only); requests follow the
// requester's branch. Accessories stay all-branch (needView, needManage). The database enforces
// who reads and writes what (migrations 00027 and 00192); this package answers in words first.
package assets

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/jackc/pgx/v5"
	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/leave"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/providers/storage"
)

// Handlers serves the asset operations.
type Handlers struct {
	module.Base
	// Store keeps the requests export (owner decisions D-75, D-08).
	Store storage.Storage
}

type problem struct{ module.Problem }

func answer(ctx context.Context, err error) (problem, bool, error) {
	p, ok, err := module.Respond(ctx, err)
	return problem{p}, ok, err
}

func audit(ctx context.Context, tx db.Tx, b db.Binding, action, entity, id string) error {
	return db.RecordAudit(ctx, tx, b, action, entity, id, httpx.RequestIDFrom(ctx))
}

const displayName = `coalesce(nullif(btrim(e.preferred_name), ''), e.first_name || ' ' || e.last_name)`

// needAll refuses with 403 unless the caller holds one of codes for all branches.
func needAll(ctx context.Context, tx db.Tx, codes ...string) error {
	for _, c := range codes {
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, c).Scan(&ok); err != nil {
			return err
		}
		if ok {
			return nil
		}
	}
	return module.Refuse(httpx.Forbidden())
}

func needView(ctx context.Context, tx db.Tx) error {
	return needAll(ctx, tx, "assets.view", "assets.manage")
}
func needManage(ctx context.Context, tx db.Tx) error { return needAll(ctx, tx, "assets.manage") }

// needSome refuses with 403 unless the caller may use one of codes for some branch (Z-37a); row
// security and inReach narrow the assets to the branches the grant covers.
func needSome(ctx context.Context, tx db.Tx, codes ...string) error {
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

func needAssetView(ctx context.Context, tx db.Tx) error {
	return needSome(ctx, tx, "assets.view", "assets.manage")
}
func needAssetManage(ctx context.Context, tx db.Tx) error { return needSome(ctx, tx, "assets.manage") }

// inReach keeps the assets an asset grant covers: row security also shows a holder and their
// manager the devices they hold, which the inventory leaves out.
const inReach = `(app.bound_user_covers_branch('assets.view', a.branch_id) OR app.bound_user_covers_branch('assets.manage', a.branch_id))`

// reachAsset is 404 unless an asset grant covers the asset, and 403 unless the caller manages its
// branch when manage is set.
func reachAsset(ctx context.Context, tx db.Tx, id openapi_types.UUID, manage bool) error {
	var seen, manages bool
	err := tx.QueryRow(ctx, `SELECT `+inReach+`, app.bound_user_covers_branch('assets.manage', a.branch_id) FROM assets a WHERE a.id = $1`, id).Scan(&seen, &manages)
	if errors.Is(err, pgx.ErrNoRows) || (err == nil && !seen) {
		return module.NotFound()
	}
	if err != nil {
		return err
	}
	if manage && !manages {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// branchFor checks the branch an asset is to belong to: known (422), and managed by the caller (403).
func branchFor(ctx context.Context, tx db.Tx, branch *openapi_types.UUID) error {
	if branch != nil {
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM branches WHERE id = $1)`, *branch).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.Invalid("/branchId", "unknown", "Choose one of the company's branches.")
		}
	}
	var ok bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_covers_branch('assets.manage', $1)`, branch).Scan(&ok); err != nil {
		return err
	}
	if !ok {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

// lockAsset serialises changes to one device and its handovers.
func lockAsset(ctx context.Context, tx db.Tx, id openapi_types.UUID) (string, error) {
	var status string
	err := tx.QueryRow(ctx, `SELECT status FROM assets WHERE id = $1 FOR UPDATE`, id).Scan(&status)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", module.NotFound()
	}
	return status, err
}

// ---- Reading ----

const assetCols = `a.id, a.tag, a.category, a.name, a.serial_number, a.purchase_date, a.purchase_value::text, a.vendor,
	a.warranty_end, a.status, a.notes, a.updated_at, e.id, e.employee_code, ` + displayName + `, br.id, br.name, a.refresh_on`

const assetFrom = ` FROM assets a
	LEFT JOIN asset_custody c ON c.tenant_id = a.tenant_id AND c.asset_id = a.id AND c.returned_on IS NULL
	LEFT JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
	LEFT JOIN branches br ON br.tenant_id = a.tenant_id AND br.id = a.branch_id`

// scanAsset reads assetCols, then any extra columns into extra.
func scanAsset(row pgx.Row, extra ...any) (api.Asset, error) {
	var a api.Asset
	var cat, status string
	var pd, we *time.Time
	var hid *openapi_types.UUID
	var hcode, hname *string
	var bid *openapi_types.UUID
	var bname *string
	var refresh *time.Time
	if err := row.Scan(append([]any{&a.Id, &a.Tag, &cat, &a.Name, &a.SerialNumber, &pd, &a.PurchaseValue, &a.Vendor, &we, &status, &a.Notes, &a.UpdatedAt, &hid, &hcode, &hname,
		&bid, &bname, &refresh}, extra...)...); err != nil {
		return a, err
	}
	a.RefreshOn = dateOf(refresh)
	if bid != nil {
		a.Branch = &api.Ref{Id: *bid, Name: *bname}
	}
	a.Category, a.Status = api.AssetCategory(cat), api.AssetStatus(status)
	if pd != nil {
		a.PurchaseDate = &openapi_types.Date{Time: *pd}
	}
	if we != nil {
		a.WarrantyEnd = &openapi_types.Date{Time: *we}
	}
	if hid != nil {
		a.Holder = &api.PersonRef{Id: *hid, EmployeeCode: *hcode, DisplayName: *hname}
	}
	return a, nil
}

func readAsset(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.Asset, error) {
	a, err := scanAsset(tx.QueryRow(ctx, `SELECT `+assetCols+assetFrom+` WHERE a.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return a, module.NotFound()
	}
	return a, err
}

func readDetail(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.AssetDetail, error) {
	a, err := readAsset(ctx, tx, id)
	if err != nil {
		return api.AssetDetail{}, err
	}
	d := api.AssetDetail{Id: a.Id, Tag: a.Tag, Category: a.Category, Name: a.Name, SerialNumber: a.SerialNumber, PurchaseDate: a.PurchaseDate,
		PurchaseValue: a.PurchaseValue, Vendor: a.Vendor, WarrantyEnd: a.WarrantyEnd, RefreshOn: a.RefreshOn, Status: a.Status, Notes: a.Notes, Holder: a.Holder,
		Branch: a.Branch, UpdatedAt: a.UpdatedAt, Custody: []api.AssetCustody{}}
	var err2 error
	if d.Maintenance, err2 = readMaintenance(ctx, tx, id); err2 != nil {
		return d, err2
	}
	rows, err := tx.Query(ctx, `SELECT c.id, e.id, e.employee_code, `+displayName+`, c.assigned_on, c.condition_out, c.acknowledged_at,
		c.returned_on, c.condition_in, c.return_note, c.due_on
		FROM asset_custody c JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
		WHERE c.asset_id = $1 ORDER BY c.assigned_on DESC, c.created_at DESC`, id)
	if err != nil {
		return d, err
	}
	defer rows.Close()
	for rows.Next() {
		var c api.AssetCustody
		var on time.Time
		var out string
		var back *time.Time
		var in *string
		var due *time.Time
		if err := rows.Scan(&c.Id, &c.Employee.Id, &c.Employee.EmployeeCode, &c.Employee.DisplayName, &on, &out, &c.AcknowledgedAt, &back, &in, &c.ReturnNote, &due); err != nil {
			return d, err
		}
		c.DueOn = dateOf(due)
		c.AssignedOn, c.ConditionOut = openapi_types.Date{Time: on}, api.HandoverCondition(out)
		if back != nil {
			c.ReturnedOn = &openapi_types.Date{Time: *back}
		}
		if in != nil {
			c.ConditionIn = module.Ptr(api.ReturnCondition(*in))
		}
		d.Custody = append(d.Custody, c)
	}
	return d, rows.Err()
}

func dateOf(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}

// ---- Paging (by a text key and id) ----

type cursor struct {
	K string `json:"k"`
	I string `json:"i"`
	// UX-E-104: a sorted list's place: the order, the value (S) and whether it had none (N).
	B string `json:"b,omitempty"`
	S string `json:"s,omitempty"`
	N bool   `json:"n,omitempty"`
}

// assetSorts are the list's orders (UX-E-104, D-79), each a text key; dates as ISO text sort as dates.
var assetSorts = map[api.AssetSort]string{
	api.AssetSortName:         `lower(a.name)`,
	api.AssetSortCategory:     `a.category`,
	api.AssetSortStatus:       `a.status`,
	api.AssetSortHolder:       `lower(` + displayName + `)`,
	api.AssetSortPurchaseDate: `to_char(a.purchase_date, 'YYYY-MM-DD')`,
	api.AssetSortWarrantyEnd:  `to_char(a.warranty_end, 'YYYY-MM-DD')`,
}

func decodeCursor(s *string) (*cursor, error) {
	if s == nil {
		return nil, nil
	}
	b, err := base64.RawURLEncoding.DecodeString(*s)
	var c cursor
	var id openapi_types.UUID
	if err != nil || json.Unmarshal(b, &c) != nil || id.UnmarshalText([]byte(c.I)) != nil {
		return nil, module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
	}
	return &c, nil
}

func encodeCursor(k, id string) *string {
	b, _ := json.Marshal(cursor{K: k, I: id})
	return module.Ptr(base64.RawURLEncoding.EncodeToString(b))
}

func limitOf(l *int) int {
	if l == nil || *l < 1 {
		return 25
	}
	return min(*l, 100)
}

// ---- Inventory ----

func (h *Handlers) ListAssets(ctx context.Context, req api.ListAssetsRequestObject) (api.ListAssetsResponseObject, error) {
	out := api.AssetPage{Data: []api.Asset{}}
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		where := []string{inReach}
		var args []any
		if p.BranchId != nil {
			args = append(args, *p.BranchId)
			where = append(where, fmt.Sprintf("a.branch_id = $%d", len(args)))
		}
		if p.Status != nil {
			args = append(args, string(*p.Status))
			where = append(where, fmt.Sprintf("a.status = $%d", len(args)))
		}
		if p.Category != nil {
			args = append(args, string(*p.Category))
			where = append(where, fmt.Sprintf("a.category = $%d", len(args)))
		}
		if p.Q != nil && strings.TrimSpace(*p.Q) != "" {
			args = append(args, "%"+strings.NewReplacer(`\`, `\\`, "%", `\%`, "_", `\_`).Replace(strings.TrimSpace(*p.Q))+"%")
			n := len(args)
			where = append(where, fmt.Sprintf("(a.tag ILIKE $%d OR a.name ILIKE $%d OR a.serial_number ILIKE $%d OR %s ILIKE $%d)", n, n, n, displayName, n))
		}
		c, err := decodeCursor(p.Cursor)
		if err != nil {
			return err
		}
		// UX-E-104 (D-79): another order, by a text key with the devices without one last, then the
		// tag; the tag descending when the order is.
		if p.Sort != nil && !p.Sort.Valid() {
			return module.Invalid("/sort", "invalid", "Sort by tag, name, category, status, holder, purchaseDate or warrantyEnd.")
		}
		if p.Dir != nil && !p.Dir.Valid() {
			return module.Invalid("/dir", "invalid", "Give asc or desc.")
		}
		desc := p.Dir != nil && *p.Dir == "desc"
		by, key := api.AssetSortTag, ""
		if p.Sort != nil && *p.Sort != api.AssetSortTag {
			by, key = *p.Sort, assetSorts[*p.Sort]
		}
		order := ` ORDER BY a.tag, a.id`
		if desc {
			order = ` ORDER BY a.tag DESC, a.id DESC`
		}
		if key != "" {
			order = fmt.Sprintf(` ORDER BY (%s) IS NULL, %s%s, a.tag, a.id`, key, key, map[bool]string{true: " DESC", false: ""}[desc])
		}
		if c != nil {
			if c.B != "" && c.B != string(by) || c.B == "" && key != "" {
				return module.Invalid("/cursor", "invalid", "The page cursor is for another order.")
			}
			args = append(args, c.K, c.I)
			t, i := len(args)-1, len(args)
			switch {
			case key == "" && desc:
				where = append(where, fmt.Sprintf("(a.tag, a.id) < ($%d, $%d::uuid)", t, i))
			case key == "":
				where = append(where, fmt.Sprintf("(a.tag, a.id) > ($%d, $%d::uuid)", t, i))
			case c.N:
				// The page ended among the devices without the value: those after it by tag.
				where = append(where, fmt.Sprintf("((%s) IS NULL AND (a.tag, a.id) > ($%d, $%d::uuid))", key, t, i))
			default:
				args = append(args, c.S)
				v, cmp := len(args), map[bool]string{true: "<", false: ">"}[desc]
				where = append(where, fmt.Sprintf("((%s) IS NULL OR %s %s $%d OR (%s = $%d AND (a.tag, a.id) > ($%d, $%d::uuid)))", key, key, cmp, v, key, v, t, i))
			}
		}
		limit := limitOf(p.Limit)
		args = append(args, limit+1)
		q := `SELECT ` + assetCols
		if key != "" {
			q += `, ` + key
		} else {
			q += `, NULL::text`
		}
		q += assetFrom
		if len(where) > 0 {
			q += ` WHERE ` + strings.Join(where, " AND ")
		}
		q += fmt.Sprintf(order+` LIMIT $%d`, len(args))
		rows, err := tx.Query(ctx, q, args...)
		if err != nil {
			return err
		}
		defer rows.Close()
		var keys []*string
		for rows.Next() {
			var k *string
			a, err := scanAsset(rows, &k)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, a)
			keys = append(keys, k)
		}
		if err := rows.Err(); err != nil {
			return err
		}
		out.Page.Limit = limit
		if len(out.Data) > limit {
			last := out.Data[limit-1]
			out.Data = out.Data[:limit]
			if key == "" {
				out.Page.NextCursor = encodeCursor(last.Tag, last.Id.String())
			} else {
				next := cursor{K: last.Tag, I: last.Id.String(), B: string(by), N: keys[limit-1] == nil}
				if keys[limit-1] != nil {
					next.S = *keys[limit-1]
				}
				b, _ := json.Marshal(next)
				out.Page.NextCursor = module.Ptr(base64.RawURLEncoding.EncodeToString(b))
			}
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAssets200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetAsset(ctx context.Context, req api.GetAssetRequestObject) (api.GetAssetResponseObject, error) {
	var out api.AssetDetail
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		if err := reachAsset(ctx, tx, req.AssetId, false); err != nil {
			return err
		}
		var err error
		if out, err = readDetail(ctx, tx, req.AssetId); err != nil || out.Holder == nil {
			return err
		}
		out.HolderExit, err = holderExit(ctx, tx, req.AssetId, out.Holder.Id)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.GetAsset200JSONResponse{Body: out}, nil
}

// holderExit is the holder's open exit (UX-E-110; D-78 (5)), only for a caller who manages it
// (exits.manage covering the holder, never their own), with whether a recovery for this device is in
// force on it; nil otherwise. The asset page links to it to initiate recovery.
func holderExit(ctx context.Context, tx db.Tx, asset, holder openapi_types.UUID) (*struct {
	Id       openapi_types.UUID `json:"id"`
	Recovery bool               `json:"recovery"`
}, error) {
	out := &struct {
		Id       openapi_types.UUID `json:"id"`
		Recovery bool               `json:"recovery"`
	}{}
	err := tx.QueryRow(ctx, `SELECT c.id, EXISTS (SELECT 1 FROM exit_asset_recoveries x JOIN asset_custody k ON k.tenant_id = x.tenant_id AND k.id = x.custody_id
			WHERE x.exit_case_id = c.id AND x.status = 'active' AND k.asset_id = $1)
		FROM exit_cases c
		WHERE c.employee_id = $2 AND c.status IN ('submitted', 'accepted', 'confirmed', 'clearing', 'settling')
		  AND app.bound_user_covers_employee('exits.manage', c.employee_id) AND NOT app.bound_user_is_employee(c.employee_id)
		ORDER BY c.created_at DESC LIMIT 1`, asset, holder).Scan(&out.Id, &out.Recovery)
	if errors.Is(err, pgx.ErrNoRows) {
		return nil, nil
	}
	return out, err
}

var tagPattern = regexp.MustCompile(`^[A-Z0-9][A-Z0-9-]{1,19}$`)

type assetIn struct {
	tag, cat, name             string
	serial, value, vendor, nts *string
	bought, warranty, refresh  *time.Time
}

func trimmed(s *string) *string {
	if s == nil {
		return nil
	}
	t := strings.TrimSpace(*s)
	if t == "" {
		return nil
	}
	return &t
}

func checkAsset(ctx context.Context, tx db.Tx, in api.AssetWrite, except *openapi_types.UUID) (assetIn, error) {
	v := assetIn{tag: strings.ToUpper(strings.TrimSpace(in.Tag)), cat: string(in.Category), name: strings.TrimSpace(in.Name),
		serial: trimmed(in.SerialNumber), value: trimmed(in.PurchaseValue), vendor: trimmed(in.Vendor), nts: trimmed(in.Notes)}
	if !tagPattern.MatchString(v.tag) {
		return v, module.Invalid("/tag", "invalid", "Use capitals, digits and hyphens, like LAP-0042.")
	}
	if v.name == "" {
		return v, module.Invalid("/name", "required", "Name the device.")
	}
	if in.PurchaseDate != nil {
		v.bought = &in.PurchaseDate.Time
	}
	if in.WarrantyEnd != nil {
		v.warranty = &in.WarrantyEnd.Time
	}
	if v.bought != nil && v.warranty != nil && v.warranty.Before(*v.bought) {
		return v, module.Invalid("/warrantyEnd", "before_purchase", "The warranty ends on or after the purchase date.")
	}
	if in.RefreshOn != nil {
		v.refresh = &in.RefreshOn.Time
	}
	if v.bought != nil && v.refresh != nil && v.refresh.Before(*v.bought) {
		return v, module.Invalid("/refreshOn", "before_purchase", "The refresh date is on or after the purchase date.")
	}
	var taken bool
	if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM assets WHERE tag = $1 AND ($2::uuid IS NULL OR id <> $2))`, v.tag, except).Scan(&taken); err != nil {
		return v, err
	}
	if taken {
		return v, module.Conflict("tag_taken", "Another device already has this tag.")
	}
	return v, nil
}

func (h *Handlers) CreateAsset(ctx context.Context, req api.CreateAssetRequestObject) (api.CreateAssetResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.AssetDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := branchFor(ctx, tx, req.Body.BranchId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('asset-tags:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		v, err := checkAsset(ctx, tx, *req.Body, nil)
		if err != nil {
			return err
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO assets (tenant_id, tag, category, name, serial_number, purchase_date, purchase_value, vendor, warranty_end, notes, branch_id, refresh_on)
			VALUES ($1, $2, $3, $4, $5, $6, $7::numeric, $8, $9, $10, $11, $12) RETURNING id`,
			b.TenantID, v.tag, v.cat, v.name, v.serial, v.bought, v.value, v.vendor, v.warranty, v.nts, req.Body.BranchId, v.refresh).Scan(&id); err != nil {
			return err
		}
		if req.Body.Status != nil && *req.Body.Status != api.AssetWriteStatusInStock {
			if _, err := tx.Exec(ctx, `UPDATE assets SET status = $2 WHERE id = $1`, id, string(*req.Body.Status)); err != nil {
				return err
			}
		}
		if out, err = readDetail(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset.created", "asset", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateAsset201JSONResponse{Body: out, Headers: api.CreateAsset201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/assets/%s", out.Id)}}, nil
}

func (h *Handlers) ReplaceAsset(ctx context.Context, req api.ReplaceAssetRequestObject) (api.ReplaceAssetResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	var out api.AssetDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := reachAsset(ctx, tx, req.AssetId, true); err != nil {
			return err
		}
		if err := branchFor(ctx, tx, req.Body.BranchId); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('asset-tags:' || $1::text, 0))`, b.TenantID); err != nil {
			return err
		}
		status, err := lockAsset(ctx, tx, req.AssetId)
		if err != nil {
			return err
		}
		v, err := checkAsset(ctx, tx, *req.Body, &req.AssetId)
		if err != nil {
			return err
		}
		next := status
		if req.Body.Status != nil {
			if status == "assigned" && string(*req.Body.Status) != status {
				return module.Conflict("asset_assigned", "Someone holds this device: record its return first.")
			}
			next = string(*req.Body.Status)
		}
		if _, err := tx.Exec(ctx, `UPDATE assets SET tag = $2, category = $3, name = $4, serial_number = $5, purchase_date = $6, purchase_value = $7::numeric,
			vendor = $8, warranty_end = $9, notes = $10, status = $11, branch_id = $12, refresh_on = $13 WHERE id = $1`,
			req.AssetId, v.tag, v.cat, v.name, v.serial, v.bought, v.value, v.vendor, v.warranty, v.nts, next, req.Body.BranchId, v.refresh); err != nil {
			return err
		}
		if out, err = readDetail(ctx, tx, req.AssetId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset.updated", "asset", req.AssetId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReplaceAsset200JSONResponse{Body: out}, nil
}

// ---- Custody ----

func (h *Handlers) AssignAsset(ctx context.Context, req api.AssignAssetRequestObject) (api.AssignAssetResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AssetDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := reachAsset(ctx, tx, req.AssetId, true); err != nil {
			return err
		}
		status, err := lockAsset(ctx, tx, req.AssetId)
		if err != nil {
			return err
		}
		if status != "in_stock" {
			return module.Conflict("not_in_stock", "Only a device in stock can be handed over.")
		}
		if err := checkHolder(ctx, tx, in.EmployeeId, in.AssignedOn, "/assignedOn"); err != nil {
			return err
		}
		id, err := handOver(ctx, tx, b, req.AssetId, in.EmployeeId, in.AssignedOn, string(in.Condition), in.DueOn)
		if err != nil {
			return err
		}
		if out, err = readDetail(ctx, tx, req.AssetId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset.assigned", "asset_custody", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AssignAsset200JSONResponse{Body: out}, nil
}

func (h *Handlers) ReturnAsset(ctx context.Context, req api.ReturnAssetRequestObject) (api.ReturnAssetResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AssetDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := reachAsset(ctx, tx, req.AssetId, true); err != nil {
			return err
		}
		if _, err := lockAsset(ctx, tx, req.AssetId); err != nil {
			return err
		}
		var id openapi_types.UUID
		var on time.Time
		err := tx.QueryRow(ctx, `SELECT id, assigned_on FROM asset_custody WHERE asset_id = $1 AND returned_on IS NULL`, req.AssetId).Scan(&id, &on)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Conflict("not_assigned", "Nobody holds this device.")
		}
		if err != nil {
			return err
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.ReturnedOn.Before(on) || in.ReturnedOn.After(today) {
			return module.Invalid("/returnedOn", "out_of_range", "The return date is from the handover date to today.")
		}
		if in.Condition == api.ReturnConditionLost && in.NextStatus != api.AssetReturnNextStatusRetired {
			return module.Invalid("/nextStatus", "lost", "A lost device is retired.")
		}
		// Loss or damage is recorded with a note and handled by HR case by case, never a deduction (AST-005;
		// owner decision 2026-12-16 item 16).
		if (in.Condition == api.ReturnConditionLost || in.Condition == api.ReturnConditionDamaged) && trimmed(in.Note) == nil {
			return module.Invalid("/note", "required", "Say what happened: loss or damage is recorded with a note.")
		}
		if _, err := tx.Exec(ctx, `UPDATE asset_custody SET returned_on = $2, condition_in = $3, return_note = $4 WHERE id = $1`,
			id, in.ReturnedOn.Time, string(in.Condition), trimmed(in.Note)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE assets SET status = $2 WHERE id = $1`, req.AssetId, string(in.NextStatus)); err != nil {
			return err
		}
		var holder string
		if err := tx.QueryRow(ctx, `SELECT employee_id::text FROM asset_custody WHERE id = $1`, id).Scan(&holder); err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "asset.returned", Employees: []string{holder}, Email: true}); err != nil {
			return err
		}
		if out, err = readDetail(ctx, tx, req.AssetId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset.returned", "asset_custody", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ReturnAsset200JSONResponse{Body: out}, nil
}

// checkHolder checks who receives a device and when: a current employee (422 unknown), not the
// caller (422 self), on a day neither in the future nor before they joined (422 on field).
func checkHolder(ctx context.Context, tx db.Tx, employee openapi_types.UUID, on openapi_types.Date, field string) error {
	var joined time.Time
	var self bool
	err := tx.QueryRow(ctx, `SELECT e.joining_date, app.bound_user_is_employee(e.id) FROM employees e WHERE e.id = $1 AND e.status <> 'exited'`, employee).Scan(&joined, &self)
	if errors.Is(err, pgx.ErrNoRows) {
		return module.Invalid("/employeeId", "unknown", "Choose a current employee.")
	}
	if err != nil {
		return err
	}
	if self {
		return module.Invalid("/employeeId", "self", "Ask another IT administrator to hand a device to you.")
	}
	today, err := leave.BusinessDate(ctx, tx)
	if err != nil {
		return err
	}
	if on.After(today) {
		return module.Invalid(field, "future", "The handover date is today or earlier.")
	}
	if on.Before(joined) {
		return module.Invalid(field, "before_joining", "The handover date is on or after their joining date.")
	}
	return nil
}

// handOver opens a handover, with the day it is due back if any (Z-37a, D-27 (4)), marks the
// device assigned and tells the holder.
func handOver(ctx context.Context, tx db.Tx, b db.Binding, asset, employee openapi_types.UUID, on openapi_types.Date, cond string, due *openapi_types.Date) (openapi_types.UUID, error) {
	var id openapi_types.UUID
	var dueOn *time.Time
	if due != nil {
		if due.Before(on.Time) {
			return id, module.Invalid("/dueOn", "before_handover", "The device is due back on or after the handover date.")
		}
		dueOn = &due.Time
	}
	if err := tx.QueryRow(ctx, `INSERT INTO asset_custody (tenant_id, asset_id, employee_id, assigned_on, condition_out, due_on) VALUES ($1, $2, $3, $4, $5, $6) RETURNING id`,
		b.TenantID, asset, employee, on.Time, cond, dueOn).Scan(&id); err != nil {
		return id, err
	}
	if _, err := tx.Exec(ctx, `UPDATE assets SET status = 'assigned' WHERE id = $1`, asset); err != nil {
		return id, err
	}
	return id, module.Notify(ctx, tx, module.Notice{Type: "asset.assigned", Employees: []string{employee.String()}, Email: true})
}

// TransferAsset hands a device straight from its holder to someone else (Z-37a, D-27 (2)): the open
// handover closes on the day in the condition given, and a new one opens for the new holder.
func (h *Handlers) TransferAsset(ctx context.Context, req api.TransferAssetRequestObject) (api.TransferAssetResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AssetDetail
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		if err := reachAsset(ctx, tx, req.AssetId, true); err != nil {
			return err
		}
		if _, err := lockAsset(ctx, tx, req.AssetId); err != nil {
			return err
		}
		var open, holder openapi_types.UUID
		var since time.Time
		err := tx.QueryRow(ctx, `SELECT id, employee_id, assigned_on FROM asset_custody WHERE asset_id = $1 AND returned_on IS NULL`, req.AssetId).Scan(&open, &holder, &since)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.Conflict("not_assigned", "Nobody holds this device: hand it over instead.")
		}
		if err != nil {
			return err
		}
		if holder == in.EmployeeId {
			return module.Invalid("/employeeId", "same_holder", "They already hold this device.")
		}
		today, err := leave.BusinessDate(ctx, tx)
		if err != nil {
			return err
		}
		if in.TransferredOn.Before(since) || in.TransferredOn.After(today) {
			return module.Invalid("/transferredOn", "out_of_range", "The transfer date is from the present handover to today.")
		}
		if err := checkHolder(ctx, tx, in.EmployeeId, in.TransferredOn, "/transferredOn"); err != nil {
			return err
		}
		// A handover's condition is new, good, fair or damaged; a return's is good, fair, damaged or
		// lost: a device passed on as new comes back good.
		back := string(in.Condition)
		if back == "new" {
			back = "good"
		}
		if _, err := tx.Exec(ctx, `UPDATE asset_custody SET returned_on = $2, condition_in = $3, return_note = $4 WHERE id = $1`,
			open, in.TransferredOn.Time, back, trimmed(in.Note)); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE assets SET status = 'in_stock' WHERE id = $1`, req.AssetId); err != nil {
			return err
		}
		id, err := handOver(ctx, tx, b, req.AssetId, in.EmployeeId, in.TransferredOn, string(in.Condition), in.DueOn)
		if err != nil {
			return err
		}
		if err := module.Notify(ctx, tx, module.Notice{Type: "asset.transferred", Employees: []string{holder.String()}, Email: true}); err != nil {
			return err
		}
		if out, err = readDetail(ctx, tx, req.AssetId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset.transferred", "asset_custody", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.TransferAsset200JSONResponse{Body: out}, nil
}

// ---- Held devices: a manager's team (D-01) and a profile's Assets tab (Z-37a, D-27 (5)) ----

func readHeld(ctx context.Context, tx db.Tx, where string, args ...any) ([]api.HeldAsset, error) {
	rows, err := tx.Query(ctx, `SELECT c.id, e.id, e.employee_code, `+displayName+`, a.id, a.tag, a.name, a.category, c.assigned_on, c.condition_out,
		c.acknowledged_at, c.due_on
		FROM asset_custody c
		JOIN assets a ON a.tenant_id = c.tenant_id AND a.id = c.asset_id
		JOIN employees e ON e.tenant_id = c.tenant_id AND e.id = c.employee_id
		WHERE c.returned_on IS NULL AND `+where+` ORDER BY `+displayName+`, a.tag`, args...)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.HeldAsset{}
	for rows.Next() {
		var x api.HeldAsset
		var on time.Time
		var cat, cond string
		var due *time.Time
		if err := rows.Scan(&x.CustodyId, &x.Employee.Id, &x.Employee.EmployeeCode, &x.Employee.DisplayName, &x.Asset.Id, &x.Asset.Tag, &x.Asset.Name, &cat,
			&on, &cond, &x.AcknowledgedAt, &due); err != nil {
			return nil, err
		}
		x.Asset.Category, x.AssignedOn, x.ConditionOut, x.DueOn = api.AssetCategory(cat), openapi_types.Date{Time: on}, api.HandoverCondition(cond), dateOf(due)
		out = append(out, x)
	}
	return out, rows.Err()
}

func (h *Handlers) ListTeamAssets(ctx context.Context, _ api.ListTeamAssetsRequestObject) (api.ListTeamAssetsResponseObject, error) {
	out := api.HeldAssetList{Data: []api.HeldAsset{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		out.Data, err = readHeld(ctx, tx, `app.bound_user_manages_employee(c.employee_id)`)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListTeamAssets200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListEmployeeAssets(ctx context.Context, req api.ListEmployeeAssetsRequestObject) (api.ListEmployeeAssetsResponseObject, error) {
	out := api.HeldAssetList{Data: []api.HeldAsset{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var ok bool
		if err := tx.QueryRow(ctx, `SELECT app.bound_user_is_employee($1) OR app.bound_user_manages_employee($1)
			OR app.bound_user_covers_employee('assets.view', $1) OR app.bound_user_covers_employee('assets.manage', $1)
			OR app.bound_user_all_scope('assets.view') OR app.bound_user_all_scope('assets.manage')`, req.EmployeeId).Scan(&ok); err != nil {
			return err
		}
		if !ok {
			return module.NotFound()
		}
		// Row security keeps the devices in the caller's reach: their own, their report's, or in a
		// branch their asset grant covers.
		var err error
		out.Data, err = readHeld(ctx, tx, `c.employee_id = $1`, req.EmployeeId)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListEmployeeAssets200JSONResponse{Body: out}, nil
}

// ---- My devices ----

func readMine(ctx context.Context, tx db.Tx, me openapi_types.UUID, custody *openapi_types.UUID) ([]api.MyAsset, error) {
	rows, err := tx.Query(ctx, `SELECT c.id, a.id, c.assigned_on, c.condition_out, c.acknowledged_at, c.due_on FROM asset_custody c
		JOIN assets a ON a.tenant_id = c.tenant_id AND a.id = c.asset_id
		WHERE c.employee_id = $1 AND c.returned_on IS NULL AND ($2::uuid IS NULL OR c.id = $2) ORDER BY c.assigned_on DESC, a.tag`, me, custody)
	if err != nil {
		return nil, err
	}
	type row struct {
		m     api.MyAsset
		asset openapi_types.UUID
	}
	var rs []row
	for rows.Next() {
		var r row
		var on time.Time
		var cond string
		var due *time.Time
		if err := rows.Scan(&r.m.CustodyId, &r.asset, &on, &cond, &r.m.AcknowledgedAt, &due); err != nil {
			rows.Close()
			return nil, err
		}
		r.m.DueOn = dateOf(due)
		r.m.AssignedOn, r.m.ConditionOut = openapi_types.Date{Time: on}, api.HandoverCondition(cond)
		rs = append(rs, r)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return nil, err
	}
	out := []api.MyAsset{}
	for _, r := range rs {
		a, err := readAsset(ctx, tx, r.asset)
		if err != nil {
			return nil, err
		}
		r.m.Asset = a
		out = append(out, r.m)
	}
	return out, nil
}

func (h *Handlers) ListMyAssets(ctx context.Context, _ api.ListMyAssetsRequestObject) (api.ListMyAssetsResponseObject, error) {
	out := api.MyAssetList{Data: []api.MyAsset{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		out.Data, err = readMine(ctx, tx, me, nil)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyAssets200JSONResponse{Body: out}, nil
}

func (h *Handlers) AcknowledgeMyAsset(ctx context.Context, req api.AcknowledgeMyAssetRequestObject) (api.AcknowledgeMyAssetResponseObject, error) {
	var out api.MyAsset
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var ack *time.Time
		err = tx.QueryRow(ctx, `SELECT acknowledged_at FROM asset_custody WHERE id = $1 AND employee_id = $2 AND returned_on IS NULL FOR UPDATE`, req.CustodyId, me).Scan(&ack)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if ack != nil {
			return module.Conflict("already_acknowledged", "You already acknowledged this device.")
		}
		if _, err := tx.Exec(ctx, `UPDATE asset_custody SET acknowledged_at = now() WHERE id = $1`, req.CustodyId); err != nil {
			return err
		}
		mine, err := readMine(ctx, tx, me, &req.CustodyId)
		if err != nil {
			return err
		}
		if len(mine) != 1 {
			return module.NotFound()
		}
		out = mine[0]
		return audit(ctx, tx, b, "asset.acknowledged", "asset_custody", req.CustodyId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AcknowledgeMyAsset200JSONResponse{Body: out}, nil
}

// ---- Requests ----

// D-78 (9), D-80 (12): when it closed, its last SLA day, the loaner asked for and the one handed
// over (its custody's due date the return-by date; overdue when still out after it).
const requestCols = `r.id, e.id, e.employee_code, ` + displayName + `, r.kind, a.id, a.tag, a.name, a.category, r.details, r.urgency, r.status,
	r.resolution_note, r.created_at, r.updated_at, r.closed_at, app.asset_request_due(r.kind, r.created_at), r.loaner_wanted,
	la.id, la.tag, la.name, la.category, lc.due_on, lc.returned_on,
	coalesce(lc.returned_on IS NULL AND lc.due_on < (now() AT TIME ZONE (SELECT t.timezone FROM tenants t WHERE t.id = r.tenant_id))::date, false)
	FROM asset_requests r
	JOIN employees e ON e.tenant_id = r.tenant_id AND e.id = r.employee_id
	LEFT JOIN assets a ON a.tenant_id = r.tenant_id AND a.id = r.asset_id
	LEFT JOIN asset_custody lc ON lc.tenant_id = r.tenant_id AND lc.id = r.loaner_custody_id
	LEFT JOIN assets la ON la.tenant_id = lc.tenant_id AND la.id = lc.asset_id`

func scanRequest(row pgx.Row) (api.AssetRequest, error) {
	var r api.AssetRequest
	var kind, urgency, status string
	var aid *openapi_types.UUID
	var tag, name, cat *string
	var due, lDue, lBack *time.Time
	var lid *openapi_types.UUID
	var lTag, lName, lCat *string
	var overdue bool
	if err := row.Scan(&r.Id, &r.Employee.Id, &r.Employee.EmployeeCode, &r.Employee.DisplayName, &kind, &aid, &tag, &name, &cat, &r.Details, &urgency, &status,
		&r.ResolutionNote, &r.CreatedAt, &r.UpdatedAt, &r.ClosedAt, &due, &r.LoanerWanted, &lid, &lTag, &lName, &lCat, &lDue, &lBack, &overdue); err != nil {
		return r, err
	}
	if due != nil {
		r.DueOn = &openapi_types.Date{Time: *due}
	}
	if lid != nil && lTag != nil && lDue != nil {
		r.Loaner = &api.AssetLoaner{Asset: api.AssetRef{Id: *lid, Tag: *lTag, Name: *lName, Category: api.AssetCategory(*lCat)},
			ReturnBy: openapi_types.Date{Time: *lDue}, Overdue: overdue}
		if lBack != nil {
			r.Loaner.ReturnedOn = &openapi_types.Date{Time: *lBack}
		}
	}
	r.Kind, r.Urgency, r.Status = api.AssetRequestKind(kind), api.Urgency(urgency), api.AssetRequestStatus(status)
	if aid != nil && tag != nil {
		r.Asset = &api.AssetRef{Id: *aid, Tag: *tag, Name: *name, Category: api.AssetCategory(*cat)}
	}
	return r, nil
}

func readRequest(ctx context.Context, tx db.Tx, id openapi_types.UUID) (api.AssetRequest, error) {
	r, err := scanRequest(tx.QueryRow(ctx, `SELECT `+requestCols+` WHERE r.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return r, module.NotFound()
	}
	return r, err
}

func pageRequests(ctx context.Context, tx db.Tx, where []string, args []any, cur *string, lim *int) (api.AssetRequestPage, error) {
	out := api.AssetRequestPage{Data: []api.AssetRequest{}}
	c, err := decodeCursor(cur)
	if err != nil {
		return out, err
	}
	if c != nil {
		if _, err := time.Parse(time.RFC3339Nano, c.K); err != nil {
			return out, module.Invalid("/cursor", "invalid", "The page cursor is not valid.")
		}
		args = append(args, c.K, c.I)
		where = append(where, fmt.Sprintf("(r.created_at, r.id) < ($%d::timestamptz, $%d::uuid)", len(args)-1, len(args)))
	}
	limit := limitOf(lim)
	args = append(args, limit+1)
	q := `SELECT ` + requestCols
	if len(where) > 0 {
		q += ` WHERE ` + strings.Join(where, " AND ")
	}
	q += fmt.Sprintf(` ORDER BY r.created_at DESC, r.id DESC LIMIT $%d`, len(args))
	rows, err := tx.Query(ctx, q, args...)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		r, err := scanRequest(rows)
		if err != nil {
			return out, err
		}
		out.Data = append(out.Data, r)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Page.Limit = limit
	if len(out.Data) > limit {
		last := out.Data[limit-1]
		out.Data = out.Data[:limit]
		out.Page.NextCursor = encodeCursor(last.CreatedAt.Format(time.RFC3339Nano), last.Id.String())
	}
	return out, nil
}

func (h *Handlers) ListMyAssetRequests(ctx context.Context, req api.ListMyAssetRequestsRequestObject) (api.ListMyAssetRequestsResponseObject, error) {
	var out api.AssetRequestPage
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		if out, err = pageRequests(ctx, tx, []string{"r.employee_id = $1"}, []any{me}, req.Params.Cursor, req.Params.Limit); err != nil {
			return err
		}
		out.Sla, err = requestSla(ctx, tx)
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListMyAssetRequests200JSONResponse{Body: out}, nil
}

func (h *Handlers) CreateAssetRequest(ctx context.Context, req api.CreateAssetRequestRequestObject) (api.CreateAssetRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AssetRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		details := strings.TrimSpace(in.Details)
		if details == "" {
			return module.Invalid("/details", "required", "Say what you need.")
		}
		urgency := api.Normal
		if in.Urgency != nil {
			urgency = *in.Urgency
		}
		var asset *openapi_types.UUID
		if in.Kind == api.AssetRequestKindNewItem {
			if in.AssetId != nil {
				return module.Invalid("/assetId", "not_expected", "A new item has no device yet.")
			}
		} else {
			if in.AssetId == nil {
				return module.Invalid("/assetId", "required", "Choose the device.")
			}
			var held bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM asset_custody WHERE asset_id = $1 AND employee_id = $2 AND returned_on IS NULL)`, *in.AssetId, me).Scan(&held); err != nil {
				return err
			}
			if !held {
				return module.Invalid("/assetId", "not_held", "Choose a device you hold.")
			}
			asset = in.AssetId
		}
		// D-80 (12): a loaner is asked for with a repair only.
		loaner := in.LoanerWanted != nil && *in.LoanerWanted
		if loaner && in.Kind != api.AssetRequestKindRepair {
			return module.Invalid("/loanerWanted", "repairs_only", "A loaner comes with a repair only.")
		}
		var id openapi_types.UUID
		if err := tx.QueryRow(ctx, `INSERT INTO asset_requests (tenant_id, employee_id, kind, asset_id, details, urgency, loaner_wanted) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING id`,
			b.TenantID, me, string(in.Kind), asset, details, string(urgency), loaner).Scan(&id); err != nil {
			return err
		}
		if out, err = readRequest(ctx, tx, id); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset_request.created", "asset_request", id.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CreateAssetRequest201JSONResponse{Body: out, Headers: api.CreateAssetRequest201ResponseHeaders{
		ETag: module.Ptr(fmt.Sprintf(`"%s"`, out.Id)), Location: module.Location("/me/asset-requests/%s", out.Id)}}, nil
}

func (h *Handlers) CancelMyAssetRequest(ctx context.Context, req api.CancelMyAssetRequestRequestObject) (api.CancelMyAssetRequestResponseObject, error) {
	var out api.AssetRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		me, err := leave.OwnEmployee(ctx, tx, b)
		if err != nil {
			return err
		}
		var status string
		err = tx.QueryRow(ctx, `SELECT status FROM asset_requests WHERE id = $1 AND employee_id = $2 FOR UPDATE`, req.RequestId, me).Scan(&status)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if status != "submitted" {
			return module.Conflict("not_cancellable", "IT has already picked this request up, so it can't be cancelled.")
		}
		if _, err := tx.Exec(ctx, `UPDATE asset_requests SET status = 'cancelled' WHERE id = $1`, req.RequestId); err != nil {
			return err
		}
		if out, err = readRequest(ctx, tx, req.RequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset_request.cancelled", "asset_request", req.RequestId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.CancelMyAssetRequest200JSONResponse{Body: out}, nil
}

func (h *Handlers) ListAssetRequests(ctx context.Context, req api.ListAssetRequestsRequestObject) (api.ListAssetRequestsResponseObject, error) {
	var out api.AssetRequestPage
	p := req.Params
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAssetView(ctx, tx); err != nil {
			return err
		}
		where := []string{`(app.bound_user_covers_employee('assets.view', r.employee_id) OR app.bound_user_covers_employee('assets.manage', r.employee_id))`}
		var args []any
		// The stages asked for: status, statuses, or both as one set (none: every stage).
		stages := []string{}
		if p.Status != nil {
			stages = append(stages, string(*p.Status))
		}
		if p.Statuses != nil {
			for _, s := range *p.Statuses {
				if !s.Valid() {
					return module.Invalid("/statuses", "invalid", "Choose stages from the list.")
				}
				stages = append(stages, string(s))
			}
		}
		if len(stages) > 0 {
			args = append(args, stages)
			where = append(where, fmt.Sprintf("r.status = ANY ($%d::text[])", len(args)))
		}
		var err error
		if out, err = pageRequests(ctx, tx, where, args, p.Cursor, p.Limit); err != nil {
			return err
		}
		if out.Sla, err = requestSla(ctx, tx); err != nil {
			return err
		}
		out.StatusCounts, out.KindCounts, err = requestCounts(ctx, tx, stages)
		if err != nil {
			return err
		}
		// The insights do not depend on the filter or the page: the first page carries them.
		if p.Cursor == nil {
			out.Insights, err = requestInsights(ctx, tx)
		}
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.ListAssetRequests200JSONResponse{Body: out}, nil
}

// requestSla is the company's request SLAs in working days (D-78 (9)).
func requestSla(ctx context.Context, tx db.Tx) (api.AssetRequestSla, error) {
	var s api.AssetRequestSla
	err := tx.QueryRow(ctx, `SELECT repair_days, replacement_days FROM app.asset_request_slas()`).Scan(&s.RepairDays, &s.ReplacementDays)
	return s, err
}

// HandOverAssetLoaner is D-80 (12): IT hands an in-stock device to the requester of an open repair
// that asked for a loaner, as their custody due back on the return-by date, and links it once.
func (h *Handlers) HandOverAssetLoaner(ctx context.Context, req api.HandOverAssetLoanerRequestObject) (api.HandOverAssetLoanerResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AssetRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		var status string
		var emp openapi_types.UUID
		var wanted, given, mine, manages bool
		err := tx.QueryRow(ctx, `SELECT status, employee_id, loaner_wanted, loaner_custody_id IS NOT NULL, app.bound_user_is_employee(employee_id),
			app.bound_user_covers_employee('assets.manage', employee_id) FROM asset_requests WHERE id = $1 FOR UPDATE`, req.RequestId).
			Scan(&status, &emp, &wanted, &given, &mine, &manages)
		if errors.Is(err, pgx.ErrNoRows) || mine {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !manages {
			return module.Refuse(httpx.Forbidden())
		}
		switch {
		case !wanted:
			return module.Conflict("no_loaner_asked", "This request did not ask for a loaner.")
		case given:
			return module.Conflict("loaner_given", "A loaner has already been handed over for this request.")
		case status != "submitted" && status != "approved" && status != "with_vendor" && status != "ready":
			return module.Conflict("not_open", "The request is no longer open.")
		}
		today, err := assetToday(ctx, tx)
		if err != nil {
			return err
		}
		if in.ReturnBy.Before(today) {
			return module.Invalid("/returnBy", "past", "The return-by date is today or later.")
		}
		if err := reachAsset(ctx, tx, in.AssetId, true); err != nil {
			return err
		}
		st, err := lockAsset(ctx, tx, in.AssetId)
		if err != nil {
			return err
		}
		if st != "in_stock" {
			return module.Conflict("not_in_stock", "Only a device in stock can be handed over.")
		}
		cond := api.HandoverConditionGood
		if in.Condition != nil {
			cond = *in.Condition
		}
		on := openapi_types.Date{Time: today}
		cid, err := handOver(ctx, tx, b, in.AssetId, emp, on, string(cond), &in.ReturnBy)
		if err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `UPDATE asset_requests SET loaner_custody_id = $2 WHERE id = $1`, req.RequestId, cid); err != nil {
			return err
		}
		if out, err = readRequest(ctx, tx, req.RequestId); err != nil {
			return err
		}
		return audit(ctx, tx, b, "asset_request.loaner_given", "asset_request", req.RequestId.String())
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.HandOverAssetLoaner200JSONResponse{Body: out}, nil
}

// assetToday is the company's today.
func assetToday(ctx context.Context, tx db.Tx) (time.Time, error) {
	var d time.Time
	err := tx.QueryRow(ctx, `SELECT (now() AT TIME ZONE t.timezone)::date FROM tenants t WHERE t.id = app.current_tenant_id()`).Scan(&d)
	return d, err
}

// next lists the stages a request may move to from each stage (IMP-069; X-27 open).
var next = map[string][]string{
	"submitted":   {"approved", "rejected"},
	"approved":    {"with_vendor", "ready", "closed"},
	"with_vendor": {"ready"},
	"ready":       {"closed"},
}

func (h *Handlers) AdvanceAssetRequest(ctx context.Context, req api.AdvanceAssetRequestRequestObject) (api.AdvanceAssetRequestResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	var out api.AssetRequest
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		var err error
		out, err = advanceRequest(ctx, tx, b, req.RequestId, string(in.Status), trimmed(in.Note))
		return err
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.AdvanceAssetRequest200JSONResponse{Body: out}, nil
}

// advanceRequest moves one request to the stage `to`, as advanceAssetRequest describes: the
// caller must cover its requester and not be them, the move must be allowed from where it is,
// and a rejection needs the note. The requester is told; the move is audited.
func advanceRequest(ctx context.Context, tx db.Tx, b db.Binding, id openapi_types.UUID, to string, note *string) (api.AssetRequest, error) {
	var out api.AssetRequest
	var status string
	var mine, manages bool
	err := tx.QueryRow(ctx, `SELECT status, app.bound_user_is_employee(employee_id), app.bound_user_covers_employee('assets.manage', employee_id)
		FROM asset_requests WHERE id = $1 FOR UPDATE`, id).Scan(&status, &mine, &manages)
	if errors.Is(err, pgx.ErrNoRows) || mine {
		return out, module.NotFound()
	}
	if err != nil {
		return out, err
	}
	if !manages {
		return out, module.Refuse(httpx.Forbidden())
	}
	ok := false
	for _, s := range next[status] {
		ok = ok || s == to
	}
	if !ok {
		return out, module.Conflict("bad_stage", fmt.Sprintf("A request that is %s can't move to %s.", strings.ReplaceAll(status, "_", " "), strings.ReplaceAll(to, "_", " ")))
	}
	if to == "rejected" && note == nil {
		return out, module.Invalid("/note", "required", "Say why the request is rejected.")
	}
	// Without a new note the requester keeps the last one IT gave (CL-S13-1 #1).
	if _, err := tx.Exec(ctx, `UPDATE asset_requests SET status = $2, resolution_note = COALESCE($3, resolution_note) WHERE id = $1`, id, to, note); err != nil {
		return out, err
	}
	var requester string
	if err := tx.QueryRow(ctx, `SELECT employee_id::text FROM asset_requests WHERE id = $1`, id).Scan(&requester); err != nil {
		return out, err
	}
	if err := module.Notify(ctx, tx, module.Notice{Type: "asset.request_updated", Employees: []string{requester}, Email: true}); err != nil {
		return out, err
	}
	if out, err = readRequest(ctx, tx, id); err != nil {
		return out, err
	}
	return out, audit(ctx, tx, b, "asset_request.advanced", "asset_request", id.String())
}

// AdvanceAssetRequestsInBulk (UX-E-120; D-79): approves, or rejects with one note, up to 50
// submitted requests, each in its own transaction as one advance; a refusal never stops the rest.
func (h *Handlers) AdvanceAssetRequestsInBulk(ctx context.Context, req api.AdvanceAssetRequestsInBulkRequestObject) (api.AdvanceAssetRequestsInBulkResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("assets: no body")
	}
	in := *req.Body
	to := string(in.Status)
	note := trimmed(in.Note)
	// The whole call is refused up front: a caller without assets.manage, an empty or long list,
	// a stage other than approve or reject, or a rejection without its note.
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAssetManage(ctx, tx); err != nil {
			return err
		}
		switch {
		case to != "approved" && to != "rejected":
			return module.Invalid("/status", "invalid", "Requests are approved or rejected in bulk.")
		case len(in.RequestIds) == 0 || len(in.RequestIds) > 50:
			return module.Invalid("/requestIds", "invalid", "Choose between 1 and 50 requests.")
		case to == "rejected" && note == nil:
			return module.Invalid("/note", "required", "Say why the requests are rejected.")
		}
		return nil
	})
	if pr, ok, err := answer(ctx, err); ok || err != nil {
		return pr, err
	}
	var out api.AssetRequestBulkResult
	out.Data = make([]struct {
		Code      *string                               `json:"code"`
		Message   *string                               `json:"message"`
		Outcome   api.AssetRequestBulkResultDataOutcome `json:"outcome"`
		RequestId openapi_types.UUID                    `json:"requestId"`
	}, len(in.RequestIds))
	for i, id := range in.RequestIds {
		o := &out.Data[i]
		o.RequestId, o.Outcome = id, api.AssetRequestBulkResultDataOutcomeAdvanced
		err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
			_, err := advanceRequest(ctx, tx, b, id, to, note)
			return err
		})
		if err == nil {
			continue
		}
		p, ok, err := module.Respond(ctx, err)
		if !ok {
			// Requests before this one are moved and stay so; the caller sees the failure and reloads.
			return nil, err
		}
		msg := p.P.Title
		if len(p.P.Errors) > 0 {
			msg = p.P.Errors[0].Message
		}
		o.Outcome, o.Code, o.Message = api.AssetRequestBulkResultDataOutcomeRefused, module.Ptr(p.P.Code), module.Ptr(msg)
	}
	return api.AdvanceAssetRequestsInBulk200JSONResponse{Body: out}, nil
}
