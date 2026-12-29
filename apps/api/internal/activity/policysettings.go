package activity

// Policy settings (IMP-152; owner directives of 2026-12-16): every settings store is an area with
// its version history and source, an org admin's lock with a reason, and the last day of the closed
// periods that used it. The stores keep their own handlers; the database records the versions and
// refuses a locked area's writes (ACB11, translated to 409 setting_locked by module.Translate).

import (
	"context"
	"encoding/json"
	"errors"
	"strings"
	"time"
	"unicode/utf8"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// readPolicySettings lists the areas the caller may see (all of them for an org admin, otherwise
// those whose owning permission the caller holds across all branches), or the one named.
func readPolicySettings(ctx context.Context, tx db.Tx, only string) ([]api.PolicySetting, error) {
	// Each permission is checked once per statement (performance follow-up 3): the admin check as a
	// scalar subquery, and each owning permission once (the areas share a dozen), not once per area.
	rows, err := tx.Query(ctx, `WITH owners AS MATERIALIZED (SELECT p.code, app.bound_user_all_scope(p.code) AS holds
			FROM (SELECT DISTINCT owner_permission AS code FROM app.policy_setting_areas) p)
		SELECT a.key, a.title, a.statutory, a.schedulable, a.screen_path, a.default_source,
			(SELECT app.bound_user_all_scope('organization.settings.manage')), o.holds,
			coalesce(v.version, 0), v.effective_from, v.source, vu.display_name, v.changed_at,
			l.reason, lu.display_name, l.locked_at, app.policy_closed_through(a.key)
		FROM app.policy_setting_areas a
		JOIN owners o ON o.code = a.owner_permission
		LEFT JOIN LATERAL (SELECT x.version, x.effective_from, x.source, x.changed_by, x.changed_at FROM policy_setting_versions x
			WHERE x.tenant_id = app.current_tenant_id() AND x.area = a.key ORDER BY x.version DESC LIMIT 1) v ON true
		LEFT JOIN users vu ON vu.id = v.changed_by
		LEFT JOIN policy_setting_locks l ON l.tenant_id = app.current_tenant_id() AND l.area = a.key AND l.unlocked_at IS NULL
		LEFT JOIN users lu ON lu.id = l.locked_by
		WHERE $1 = '' OR a.key = $1
		ORDER BY a.sort_order`, only)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []api.PolicySetting{}
	for rows.Next() {
		var p api.PolicySetting
		var key, defaultSource string
		var admin, owner bool
		var from, closed *time.Time
		var source, lockReason, lockedBy *string
		var lockedAt *time.Time
		if err := rows.Scan(&key, &p.Title, &p.Statutory, &p.Schedulable, &p.ScreenPath, &defaultSource, &admin, &owner,
			&p.Version, &from, &source, &p.ChangedBy, &p.ChangedAt, &lockReason, &lockedBy, &lockedAt, &closed); err != nil {
			return nil, err
		}
		if !admin && !owner {
			continue
		}
		p.Area = api.PolicySettingArea(key)
		p.Source = defaultSource
		if source != nil {
			p.Source = *source
		}
		p.EffectiveFrom, p.ClosedThrough = dateOf(from), dateOf(closed)
		if p.ChangedAt != nil {
			p.ChangedAt = module.Ptr(p.ChangedAt.UTC())
		}
		if lockReason != nil && lockedAt != nil {
			p.Lock = &api.PolicySettingLock{Reason: *lockReason, LockedAt: lockedAt.UTC()}
			if lockedBy != nil {
				p.Lock.LockedBy = *lockedBy
			}
		}
		p.CanEdit, p.CanLock = owner && p.Lock == nil, admin
		out = append(out, p)
	}
	return out, rows.Err()
}

func dateOf(t *time.Time) *openapi_types.Date {
	if t == nil {
		return nil
	}
	return &openapi_types.Date{Time: *t}
}

func (h *Handlers) ListPolicySettings(ctx context.Context, _ api.ListPolicySettingsRequestObject) (api.ListPolicySettingsResponseObject, error) {
	var out []api.PolicySetting
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		var err error
		if out, err = readPolicySettings(ctx, tx, ""); err != nil {
			return err
		}
		if len(out) == 0 {
			return module.Refuse(httpx.Forbidden())
		}
		return nil
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListPolicySettings200JSONResponse{Body: api.PolicySettingList{Data: out}}, nil
}

func (h *Handlers) ListPolicySettingVersions(ctx context.Context, req api.ListPolicySettingVersionsRequestObject) (api.ListPolicySettingVersionsResponseObject, error) {
	out := api.PolicySettingVersionList{Data: []api.PolicySettingVersion{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		seen, err := readPolicySettings(ctx, tx, string(req.Area))
		if err != nil {
			return err
		}
		if len(seen) == 0 {
			return module.NotFound()
		}
		rows, err := tx.Query(ctx, `SELECT v.version, v.effective_from, v.source, u.display_name, v.changed_at, v.value
			FROM policy_setting_versions v LEFT JOIN users u ON u.id = v.changed_by
			WHERE v.tenant_id = app.current_tenant_id() AND v.area = $1 ORDER BY v.version DESC`, string(req.Area))
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			var v api.PolicySettingVersion
			var from *time.Time
			var raw []byte
			if err := rows.Scan(&v.Version, &from, &v.Source, &v.ChangedBy, &v.ChangedAt, &raw); err != nil {
				return err
			}
			if err := json.Unmarshal(raw, &v.Values); err != nil {
				return err
			}
			v.EffectiveFrom, v.ChangedAt = dateOf(from), v.ChangedAt.UTC()
			out.Data = append(out.Data, v)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListPolicySettingVersions200JSONResponse{Body: out}, nil
}

// lockReason reads a lock or unlock reason: 3 to 500 characters once trimmed.
func lockReason(b *api.PolicySettingReason) (string, error) {
	if b == nil {
		return "", errors.New("policy settings: no body")
	}
	r := strings.TrimSpace(b.Reason)
	if n := utf8.RuneCountInString(r); n < 3 || n > 500 {
		return "", module.Invalid("/reason", "length", "Give a reason of 3 to 500 characters.")
	}
	return r, nil
}

// setLock locks or unlocks an area (org admins only) and answers the area as it now stands.
func (h *Handlers) setLock(ctx context.Context, area api.PolicySettingArea, body *api.PolicySettingReason, lock bool) (api.PolicySetting, error) {
	var out api.PolicySetting
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needAllSettings(ctx, tx); err != nil {
			return err
		}
		reason, err := lockReason(body)
		if err != nil {
			return err
		}
		fn, refused, code, title := "app.unlock_policy_setting", "not_locked", "not_locked", "This setting is not locked"
		if lock {
			fn, refused, code, title = "app.lock_policy_setting", "already_locked", "already_locked", "This setting is already locked"
		}
		var outcome string
		if err := tx.QueryRow(ctx, `SELECT `+fn+`($1, $2)`, string(area), reason).Scan(&outcome); err != nil {
			return err
		}
		if outcome == refused {
			return module.Conflict(code, title)
		}
		items, err := readPolicySettings(ctx, tx, string(area))
		if err != nil {
			return err
		}
		if len(items) != 1 {
			return module.NotFound()
		}
		out = items[0]
		return nil
	})
	return out, err
}

func (h *Handlers) LockPolicySetting(ctx context.Context, req api.LockPolicySettingRequestObject) (api.LockPolicySettingResponseObject, error) {
	s, err := h.setLock(ctx, req.Area, req.Body, true)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.LockPolicySetting200JSONResponse{Body: s}, nil
}

func (h *Handlers) UnlockPolicySetting(ctx context.Context, req api.UnlockPolicySettingRequestObject) (api.UnlockPolicySettingResponseObject, error) {
	s, err := h.setLock(ctx, req.Area, req.Body, false)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UnlockPolicySetting200JSONResponse{Body: s}, nil
}
