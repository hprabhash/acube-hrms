package org

// Master data (IMP-144, ORG-006): the lists of values used in forms. Editable lists hold each
// company's values (master_values), added, renamed with history and hidden, never deleted;
// fixed lists mirror a database value set and are read-only. The help desk routing is read-only
// too: each queue's handlers come from Roles. Reads need organization.structure.view; writes
// need organization.structure.manage through a grant for all branches, in the API and again in
// the database (00067).

import (
	"context"
	"encoding/json"
	"errors"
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

// suggestedSource names where the editable lists' suggestions come from.
const suggestedSource = "Provisional default (design Organisation.dc.html, sample values)"

// needManageAll refuses with 403 unless the caller may manage the structure for all branches.
func needManageAll(ctx context.Context, tx db.Tx) error {
	if err := module.Need(ctx, tx, structureManage); err != nil {
		return err
	}
	var all bool
	if err := tx.QueryRow(ctx, `SELECT app.bound_user_all_scope($1)`, structureManage).Scan(&all); err != nil {
		return err
	}
	if !all {
		return module.Refuse(httpx.Forbidden())
	}
	return nil
}

type listRow struct {
	v         api.MasterList
	fixed     []struct{ Code, Label string }
	suggested []string
}

const listCols = `l.list_key, l.group_name, l.name, l.description, l.editable, l.fixed_note, l.fixed_values, l.suggested,
	(SELECT count(*)::int FROM master_values v WHERE v.list_key = l.list_key),
	(SELECT count(*)::int FROM master_values v WHERE v.list_key = l.list_key AND NOT v.active)`

func scanList(row pgx.Row) (listRow, error) {
	var l listRow
	var key string
	var fixed []byte
	err := row.Scan(&key, &l.v.Group, &l.v.Name, &l.v.Description, &l.v.Editable, &l.v.FixedNote, &fixed, &l.suggested, &l.v.Values, &l.v.Hidden)
	if err != nil {
		return l, err
	}
	l.v.Key = api.MasterListKey(key)
	if fixed != nil {
		if err := json.Unmarshal(fixed, &l.fixed); err != nil {
			return l, err
		}
		l.v.Values = len(l.fixed)
	}
	return l, nil
}

func loadList(ctx context.Context, tx db.Tx, key api.MasterListKey) (listRow, error) {
	l, err := scanList(tx.QueryRow(ctx, `SELECT `+listCols+` FROM app.master_lists l WHERE l.list_key = $1`, string(key)))
	if errors.Is(err, pgx.ErrNoRows) {
		return l, module.NotFound()
	}
	return l, err
}

func (h *Handlers) ListMasterLists(ctx context.Context, _ api.ListMasterListsRequestObject) (api.ListMasterListsResponseObject, error) {
	out := api.MasterLists{Data: []api.MasterList{}, Routing: []api.HelpdeskRoute{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+listCols+` FROM app.master_lists l ORDER BY l.position`)
		if err != nil {
			return err
		}
		for rows.Next() {
			l, err := scanList(rows)
			if err != nil {
				rows.Close()
				return err
			}
			out.Data = append(out.Data, l.v)
		}
		rows.Close()
		if err := rows.Err(); err != nil {
			return err
		}
		routes := []api.HelpdeskRoute{{Queue: "it", Category: "IT"}, {Queue: "hr", Category: "HR"}, {Queue: "payroll", Category: "Payroll"}, {Queue: "facilities", Category: "Facilities"}, {Queue: "reports", Category: "Reports"}}
		at := map[string]int{}
		for i := range routes {
			routes[i].Handlers = []api.HelpdeskHandler{}
			at[string(routes[i].Queue)] = i
		}
		hr, err := tx.Query(ctx, `SELECT queue, user_id, display_name, all_branches FROM app.helpdesk_queue_handlers()`)
		if err != nil {
			return err
		}
		defer hr.Close()
		for hr.Next() {
			var q string
			var x api.HelpdeskHandler
			if err := hr.Scan(&q, &x.UserId, &x.Name, &x.AllBranches); err != nil {
				return err
			}
			if i, ok := at[q]; ok {
				routes[i].Handlers = append(routes[i].Handlers, x)
			}
		}
		out.Routing = routes
		return hr.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMasterLists200JSONResponse{Body: out}, nil
}

const valueCols = `id, list_key, label, active, sort_order, updated_at`

func scanValue(row pgx.Row) (api.MasterValue, string, time.Time, error) {
	var v api.MasterValue
	var id openapi_types.UUID
	var key string
	var at time.Time
	err := row.Scan(&id, &key, &v.Label, &v.Active, &v.SortOrder, &at)
	v.Id, v.Version = &id, module.Ptr(module.ETag(at))
	return v, key, at, err
}

// listValues answers a list's values: the company's for an editable list (in order, filtered by
// status), the codes for a fixed one.
func listValues(ctx context.Context, tx db.Tx, key api.MasterListKey, status *api.ActiveStatus) (api.MasterValues, error) {
	l, err := loadList(ctx, tx, key)
	if err != nil {
		return api.MasterValues{}, err
	}
	out := api.MasterValues{List: l.v, Data: []api.MasterValue{}}
	if !l.v.Editable {
		for i, f := range l.fixed {
			if status != nil && *status == api.ActiveStatusInactive {
				break
			}
			out.Data = append(out.Data, api.MasterValue{Code: module.Ptr(f.Code), Label: f.Label, Active: true, SortOrder: i})
		}
		return out, nil
	}
	rows, err := tx.Query(ctx, `SELECT `+valueCols+` FROM master_values
		WHERE list_key = $1 AND ($2::text IS NULL OR active = ($2 = 'active')) ORDER BY sort_order, lower(label), id`, string(key), statusArg(status))
	if err != nil {
		return out, err
	}
	defer rows.Close()
	have := map[string]bool{}
	for rows.Next() {
		v, _, _, err := scanValue(rows)
		if err != nil {
			return out, err
		}
		out.Data = append(out.Data, v)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	// Suggestions count against every value, hidden ones included.
	all, err := tx.Query(ctx, `SELECT lower(label) FROM master_values WHERE list_key = $1`, string(key))
	if err != nil {
		return out, err
	}
	defer all.Close()
	for all.Next() {
		var s string
		if err := all.Scan(&s); err != nil {
			return out, err
		}
		have[s] = true
	}
	missing := 0
	for _, s := range l.suggested {
		if !have[strings.ToLower(s)] {
			missing++
		}
	}
	out.Suggested = &api.MasterSuggestions{Source: suggestedSource, Values: l.suggested, Missing: missing}
	return out, all.Err()
}

func (h *Handlers) ListMasterValues(ctx context.Context, req api.ListMasterValuesRequestObject) (api.ListMasterValuesResponseObject, error) {
	var out api.MasterValues
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		var err error
		out, err = listValues(ctx, tx, req.ListKey, req.Params.Status)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListMasterValues200JSONResponse{Body: out}, nil
}

// insertValue adds label at the end of the list; a taken label is 422 at /label.
func insertValue(ctx context.Context, tx db.Tx, b db.Binding, key api.MasterListKey, label string) (api.MasterValue, time.Time, error) {
	if _, err := tx.Exec(ctx, `SAVEPOINT v`); err != nil {
		return api.MasterValue{}, time.Time{}, err
	}
	v, _, at, err := scanValue(tx.QueryRow(ctx, `INSERT INTO master_values (tenant_id, list_key, label, sort_order)
		VALUES ($1::uuid, $2, btrim($3), (SELECT coalesce(max(sort_order) + 1, 0) FROM master_values WHERE list_key = $2))
		RETURNING `+valueCols, b.TenantID, string(key), label))
	switch db.SQLState(err) {
	case db.StateUnique:
		return v, at, module.Invalid("/label", "duplicate", "This value is already in the list.")
	case db.StateCheck:
		return v, at, module.Invalid("/label", "invalid", "Give a value of 1 to 80 characters.")
	}
	if err != nil {
		return v, at, err
	}
	_, err = tx.Exec(ctx, `RELEASE SAVEPOINT v`)
	return v, at, err
}

func (h *Handlers) CreateMasterValue(ctx context.Context, req api.CreateMasterValueRequestObject) (api.CreateMasterValueResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var v api.MasterValue
	var at time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		l, err := loadList(ctx, tx, req.ListKey)
		if err != nil {
			return err
		}
		if !l.v.Editable {
			return module.Invalid("", "fixed_list", "This list is set by the system and cannot be changed here.")
		}
		if strings.TrimSpace(req.Body.Label) == "" {
			return module.Invalid("/label", "required", "Give a value.")
		}
		v, at, err = insertValue(ctx, tx, b, req.ListKey, req.Body.Label)
		if err != nil {
			return err
		}
		return db.RecordAuditDetails(ctx, tx, b, "organization.list_value_added", "master_value", v.Id.String(), httpx.RequestIDFrom(ctx),
			map[string]string{"list": string(req.ListKey), "label": v.Label})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CreateMasterValue201JSONResponse{Body: v, Headers: api.CreateMasterValue201ResponseHeaders{
		ETag: module.Ptr(module.ETag(at)), Location: module.Location("/master-values/%s", v.Id)}}, nil
}

func (h *Handlers) AddSuggestedMasterValues(ctx context.Context, req api.AddSuggestedMasterValuesRequestObject) (api.AddSuggestedMasterValuesResponseObject, error) {
	var out api.MasterValues
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		l, err := loadList(ctx, tx, req.ListKey)
		if err != nil {
			return err
		}
		if !l.v.Editable {
			return module.Invalid("", "fixed_list", "This list is set by the system and has no suggestions.")
		}
		// One company at a time adds to a list, so two clicks cannot add the same value twice.
		if _, err := tx.Exec(ctx, `SELECT pg_advisory_xact_lock(hashtextextended('master_values:' || $1::text || ':' || $2::text, 0))`, b.TenantID, string(req.ListKey)); err != nil {
			return err
		}
		added := 0
		for _, s := range l.suggested {
			var taken bool
			if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM master_values WHERE list_key = $1 AND lower(label) = lower($2))`, string(req.ListKey), s).Scan(&taken); err != nil {
				return err
			}
			if taken {
				continue
			}
			if _, _, err := insertValue(ctx, tx, b, req.ListKey, s); err != nil {
				return err
			}
			added++
		}
		if err := db.RecordAuditDetails(ctx, tx, b, "organization.list_values_suggested_added", "master_list", "", httpx.RequestIDFrom(ctx),
			map[string]string{"list": string(req.ListKey), "added": strconv.Itoa(added)}); err != nil {
			return err
		}
		out, err = listValues(ctx, tx, req.ListKey, nil)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.AddSuggestedMasterValues200JSONResponse{Body: out}, nil
}

func (h *Handlers) GetMasterValue(ctx context.Context, req api.GetMasterValueRequestObject) (api.GetMasterValueResponseObject, error) {
	var out api.MasterValueDetail
	var at time.Time
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := module.Need(ctx, tx, structureView); err != nil {
			return err
		}
		v, key, t, err := scanValue(tx.QueryRow(ctx, `SELECT `+valueCols+` FROM master_values WHERE id = $1`, req.ValueId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		out = api.MasterValueDetail{List: api.MasterListKey(key), Value: v, History: []api.MasterValueLabel{}}
		at = t
		rows, err := tx.Query(ctx, `SELECT label, valid_from, valid_to FROM master_value_labels WHERE value_id = $1 ORDER BY valid_from, id`, req.ValueId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var x api.MasterValueLabel
			if err := rows.Scan(&x.Label, &x.ValidFrom, &x.ValidTo); err != nil {
				return err
			}
			out.History = append(out.History, x)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetMasterValue200JSONResponse{Body: out, Headers: api.GetMasterValue200ResponseHeaders{ETag: module.Ptr(module.ETag(at))}}, nil
}

func (h *Handlers) UpdateMasterValue(ctx context.Context, req api.UpdateMasterValueRequestObject) (api.UpdateMasterValueResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("org: no body")
	}
	var v api.MasterValue
	var at time.Time
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		version, err := module.Version(req.Params.IfMatch)
		if err != nil {
			return err
		}
		cur, _, curAt, err := scanValue(tx.QueryRow(ctx, `SELECT `+valueCols+` FROM master_values WHERE id = $1 FOR NO KEY UPDATE`, req.ValueId))
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		if !curAt.Equal(version) {
			return module.Refuse(httpx.StaleVersion())
		}
		label, active := cur.Label, cur.Active
		if req.Body.Label != nil {
			if strings.TrimSpace(*req.Body.Label) == "" {
				return module.Invalid("/label", "required", "Give a value.")
			}
			label = strings.TrimSpace(*req.Body.Label)
		}
		if req.Body.Active != nil {
			active = *req.Body.Active
		}
		if _, err := tx.Exec(ctx, `SAVEPOINT v`); err != nil {
			return err
		}
		v, _, at, err = scanValue(tx.QueryRow(ctx, `UPDATE master_values SET label = $2, active = $3 WHERE id = $1 RETURNING `+valueCols, req.ValueId, label, active))
		switch db.SQLState(err) {
		case db.StateUnique:
			return module.Invalid("/label", "duplicate", "This value is already in the list.")
		case db.StateCheck:
			return module.Invalid("/label", "invalid", "Give a value of 1 to 80 characters.")
		}
		if err != nil {
			return err
		}
		id := req.ValueId.String()
		if label != cur.Label {
			if err := db.RecordAuditDetails(ctx, tx, b, "organization.list_value_renamed", "master_value", id, httpx.RequestIDFrom(ctx),
				map[string]string{"before": cur.Label, "after": label}); err != nil {
				return err
			}
		}
		if active != cur.Active {
			action := "organization.list_value_shown"
			if !active {
				action = "organization.list_value_hidden"
			}
			if err := db.RecordAuditDetails(ctx, tx, b, action, "master_value", id, httpx.RequestIDFrom(ctx), map[string]string{"label": label}); err != nil {
				return err
			}
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UpdateMasterValue200JSONResponse{Body: v, Headers: api.UpdateMasterValue200ResponseHeaders{ETag: module.Ptr(module.ETag(at))}}, nil
}
