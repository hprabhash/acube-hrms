package org

// The company's IP allow-list for sign-in (D-52, owner decision 2026-12-24; ADM-004; IMP-393).
// Who may change it, the second-admin approval, the lockout warning and the enforcement are the
// database's (app.admin_ip_allowlist, app.admin_set_ip_allowlist, app.admin_decide_ip_allowlist_request,
// app.admin_cancel_ip_allowlist_request and the sessions guard, 00244). The API parses the ranges,
// passes the caller's address as the server sees it behind its trusted proxies, and words the
// outcomes.

import (
	"context"
	"fmt"
	"net/http"
	"net/netip"
	"strconv"
	"strings"
	"time"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// caller is the request's client address behind the trusted proxies; invalid when unknown.
func (h *Handlers) caller(ctx context.Context) netip.Addr {
	_, r, ok := httpx.Exchange(ctx)
	if !ok {
		return netip.Addr{}
	}
	return ratelimit.ClientAddr(r.RemoteAddr, r.Header.Values("X-Forwarded-For"), h.Auth.TrustedProxies)
}

func addrArg(a netip.Addr) any {
	if !a.IsValid() {
		return nil
	}
	return a.String()
}

func ipETag(v int) *string { return module.Ptr(`"` + strconv.Itoa(v) + `"`) }

// ipVersion reads an If-Match written by ipETag; a malformed one is stale (412).
func ipVersion(ifMatch string) (int, error) {
	n, err := strconv.Atoi(strings.Trim(strings.TrimPrefix(strings.TrimSpace(ifMatch), "W/"), `"`))
	if err != nil || n <= 0 {
		return 0, module.Refuse(httpx.StaleVersion())
	}
	return n, nil
}

// parseRanges reads each entry as a CIDR block or a bare address (one host), masked; a bad or
// repeated entry names its index.
func parseRanges(in []string) ([]string, error) {
	out := make([]string, 0, len(in))
	seen := map[string]bool{}
	for i, s := range in {
		s = strings.TrimSpace(s)
		var p netip.Prefix
		var err error
		if strings.Contains(s, "/") {
			p, err = netip.ParsePrefix(s)
		} else {
			var a netip.Addr
			if a, err = netip.ParseAddr(s); err == nil {
				p = netip.PrefixFrom(a, a.BitLen())
			}
		}
		ptr := fmt.Sprintf("/ranges/%d", i)
		if err != nil || p.Addr().Zone() != "" {
			return nil, module.Invalid(ptr, "invalid", "Enter an address or block such as 198.51.100.0/24 or 2001:db8::/32.")
		}
		p = p.Masked()
		if seen[p.String()] {
			return nil, module.Invalid(ptr, "duplicate", "This range is already in the list.")
		}
		seen[p.String()] = true
		out = append(out, p.String())
	}
	return out, nil
}

func readIPAllowlist(ctx context.Context, tx db.Tx, caller netip.Addr) (api.IpAllowlist, int, error) {
	var out api.IpAllowlist
	var version int
	var reqID *openapi_types.UUID
	var status, by *string
	var reqRanges []netip.Prefix
	var mine *bool
	var at, exp *time.Time
	var ranges []netip.Prefix
	err := tx.QueryRow(ctx, `SELECT enabled, ranges, revision, updated_at, caller_allowed, request_id, request_status, request_ranges,
			requested_by_name, requested_by_me, requested_at, expires_at, second_admin_available
		FROM app.admin_ip_allowlist($1::inet)`, addrArg(caller)).
		Scan(&out.Enabled, &ranges, &version, &out.UpdatedAt, &out.CallerAllowed, &reqID, &status, &reqRanges, &by, &mine, &at, &exp, &out.SecondAdminAvailable)
	if err != nil {
		return out, 0, err
	}
	out.Ranges = prefixes(ranges)
	if caller.IsValid() {
		out.CallerAddress = module.Ptr(caller.String())
	}
	if reqID != nil {
		out.Request = &api.IpAllowlistRequest{Id: *reqID, Status: api.IpAllowlistRequestStatus(*status), Ranges: prefixes(reqRanges),
			RequestedBy: by, RequestedByMe: mine != nil && *mine, RequestedAt: *at, ExpiresAt: *exp}
	}
	return out, version, nil
}

func prefixes(in []netip.Prefix) []string {
	out := make([]string, 0, len(in))
	for _, p := range in {
		out = append(out, p.String())
	}
	return out
}

// ipOutcome words a typed outcome of the allow-list functions.
func ipOutcome(kind string, code *string) error {
	if kind != "conflict" || code == nil {
		return nil
	}
	switch *code {
	case "would_lock_you_out":
		return module.Conflict("would_lock_you_out", "Your current address isn't in the list, so you couldn't sign in again from here once it is on.")
	case "request_open":
		return module.Conflict("request_open", "A request to turn the list on is already waiting for a second org admin.")
	case "no_second_admin":
		return module.Conflict("no_second_admin", "Turning the list on needs a second org admin to approve it. Add one first.")
	case "own_request":
		return module.Conflict("own_request", "Another org admin must approve your own request.")
	case "already_decided":
		return module.Conflict("already_decided", "This request was already decided or has expired.")
	}
	return module.Conflict(*code, "This change can't be made now.")
}

// GetIpAllowlist implements getIpAllowlist.
func (h *Handlers) GetIpAllowlist(ctx context.Context, _ api.GetIpAllowlistRequestObject) (api.GetIpAllowlistResponseObject, error) {
	var out api.IpAllowlist
	var v int
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, settingsView); err != nil {
			return err
		}
		var err error
		out, v, err = readIPAllowlist(ctx, tx, h.caller(ctx))
		if db.SQLState(err) == db.StateNotPermitted {
			return module.Refuse(httpx.Forbidden())
		}
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.GetIpAllowlist200JSONResponse{Body: out, Headers: api.GetIpAllowlist200ResponseHeaders{ETag: ipETag(v)}}, nil
}

// UpdateIpAllowlist implements updateIpAllowlist.
func (h *Handlers) UpdateIpAllowlist(ctx context.Context, req api.UpdateIpAllowlistRequestObject) (api.UpdateIpAllowlistResponseObject, error) {
	if req.Body == nil {
		return nil, fmt.Errorf("org: no body")
	}
	var out api.IpAllowlist
	var v int
	var pending bool
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, settingsManage); err != nil {
			return err
		}
		version, err := ipVersion(req.Params.IfMatch)
		if err != nil {
			return err
		}
		ranges, err := parseRanges(req.Body.Ranges)
		if err != nil {
			return err
		}
		if req.Body.Enabled && len(ranges) == 0 {
			return module.Invalid("/ranges", "required", "Add at least one address or range before turning the list on.")
		}
		caller := h.caller(ctx)
		accept := req.Body.AcceptSelfLockout != nil && *req.Body.AcceptSelfLockout
		var kind string
		var code *string
		err = tx.QueryRow(ctx, `SELECT (o).outcome, (o).reason_code FROM (SELECT app.admin_set_ip_allowlist($1::cidr[], $2, $3, $4::inet, $5) AS o OFFSET 0) AS r`,
			ranges, req.Body.Enabled, version, addrArg(caller), accept).Scan(&kind, &code)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			return module.Refuse(httpx.Refused("org_admins_only", "Only an org admin can change the IP allow-list."))
		default:
			return err
		}
		if err := ipOutcome(kind, code); err != nil {
			return err
		}
		pending = kind == "pending"
		out, v, err = readIPAllowlist(ctx, tx, caller)
		return err
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	if pending {
		return api.UpdateIpAllowlist202JSONResponse{Body: out, Headers: api.UpdateIpAllowlist202ResponseHeaders{ETag: ipETag(v)}}, nil
	}
	return api.UpdateIpAllowlist200JSONResponse{Body: out, Headers: api.UpdateIpAllowlist200ResponseHeaders{ETag: ipETag(v)}}, nil
}

// decideIP approves or rejects a request and reads the list back.
func (h *Handlers) decideIP(ctx context.Context, id openapi_types.UUID, approve, accept bool) (api.IpAllowlist, int, error) {
	var out api.IpAllowlist
	var v int
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, settingsManage); err != nil {
			return err
		}
		caller := h.caller(ctx)
		var kind string
		var code *string
		err := tx.QueryRow(ctx, `SELECT (o).outcome, (o).reason_code FROM (SELECT app.admin_decide_ip_allowlist_request($1, $2, $3::inet, $4) AS o OFFSET 0) AS r`,
			id, approve, addrArg(caller), accept).Scan(&kind, &code)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			return module.NotFound()
		default:
			return err
		}
		if err := ipOutcome(kind, code); err != nil {
			return err
		}
		out, v, err = readIPAllowlist(ctx, tx, caller)
		return err
	})
	return out, v, err
}

// ApproveIpAllowlistRequest implements approveIpAllowlistRequest.
func (h *Handlers) ApproveIpAllowlistRequest(ctx context.Context, req api.ApproveIpAllowlistRequestRequestObject) (api.ApproveIpAllowlistRequestResponseObject, error) {
	accept := req.Body != nil && req.Body.AcceptSelfLockout != nil && *req.Body.AcceptSelfLockout
	out, v, err := h.decideIP(ctx, req.RequestId, true, accept)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ApproveIpAllowlistRequest200JSONResponse{Body: out, Headers: api.ApproveIpAllowlistRequest200ResponseHeaders{ETag: ipETag(v)}}, nil
}

// RejectIpAllowlistRequest implements rejectIpAllowlistRequest.
func (h *Handlers) RejectIpAllowlistRequest(ctx context.Context, req api.RejectIpAllowlistRequestRequestObject) (api.RejectIpAllowlistRequestResponseObject, error) {
	out, v, err := h.decideIP(ctx, req.RequestId, false, false)
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RejectIpAllowlistRequest200JSONResponse{Body: out, Headers: api.RejectIpAllowlistRequest200ResponseHeaders{ETag: ipETag(v)}}, nil
}

// CancelIpAllowlistRequest implements cancelIpAllowlistRequest.
func (h *Handlers) CancelIpAllowlistRequest(ctx context.Context, req api.CancelIpAllowlistRequestRequestObject) (api.CancelIpAllowlistRequestResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.NeedAllBranches(ctx, tx, settingsManage); err != nil {
			return err
		}
		var kind string
		var code *string
		err := tx.QueryRow(ctx, `SELECT (o).outcome, (o).reason_code FROM (SELECT app.admin_cancel_ip_allowlist_request($1) AS o OFFSET 0) AS r`, req.RequestId).Scan(&kind, &code)
		switch db.SQLState(err) {
		case "":
		case db.StateNotPermitted:
			return module.NotFound()
		default:
			return err
		}
		return ipOutcome(kind, code)
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.CancelIpAllowlistRequest204Response{}, nil
}

func (x problem) VisitGetIpAllowlistResponse(w http.ResponseWriter) error    { return x.Write(w) }
func (x problem) VisitUpdateIpAllowlistResponse(w http.ResponseWriter) error { return x.Write(w) }
func (x problem) VisitApproveIpAllowlistRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitRejectIpAllowlistRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
func (x problem) VisitCancelIpAllowlistRequestResponse(w http.ResponseWriter) error {
	return x.Write(w)
}
