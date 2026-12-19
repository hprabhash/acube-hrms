// Account recovery (Z-05; owner decision D-03; v16 11.13, 11.17; KL-18, KL-19, KL-24).
// "Recover user accounts" (users.recovery.manage) changes a sign-in email, resets an
// authenticator or unlinks Google through app.admin_request_account_action: the database checks
// the permission and its branch scope, self, dominance and a restricted actor, makes a request
// for a protected person, ends the person's sessions and trusted browsers and emails them. Ending
// another person's trusted browsers alone is app.admin_revoke_user_devices (users.manage).

package access

import (
	"context"
	"encoding/json"
	"strings"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

const usersRecover = "users.recovery.manage"

func (h *Handlers) RecoverUserAccount(ctx context.Context, req api.RecoverUserAccountRequestObject) (api.RecoverUserAccountResponseObject, error) {
	body := req.Body
	change := map[string]string{}
	switch body.Action {
	case api.AccountRecoveryActionChangeEmail:
		if body.Email == nil || strings.TrimSpace(string(*body.Email)) == "" {
			x, _, err := answer(ctx, module.Invalid("/email", "required", "Enter the new sign-in email."))
			return x, err
		}
		change["email"] = strings.TrimSpace(string(*body.Email))
	case api.AccountRecoveryActionResetAuthenticator, api.AccountRecoveryActionUnlinkGoogle:
		if body.Email != nil {
			x, _, err := answer(ctx, module.Invalid("/email", "not_allowed", "Only an email change takes an address."))
			return x, err
		}
	default:
		x, _, err := answer(ctx, module.Invalid("/action", "invalid", "Choose change_email, reset_authenticator or unlink_google."))
		return x, err
	}
	raw, err := json.Marshal(change)
	if err != nil {
		return nil, err
	}
	var a api.UserAccount
	var refused *httpx.Problem
	var pending *openapi_types.UUID
	err = h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersRecover); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_request_account_action($1, $2, $3::jsonb)`,
			req.UserId, string(body.Action), string(raw)))
		if err != nil {
			return err
		}
		if refused = o.refusal(); refused != nil {
			return nil
		}
		if o.Kind == "pending" {
			pending = o.ID
			return nil
		}
		a, err = loadAccount(ctx, tx, req.UserId)
		return err
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	if pending != nil {
		return api.RecoverUserAccount202JSONResponse{Body: api.PendingRequest{RequestId: *pending, Status: "pending"}}, nil
	}
	return api.RecoverUserAccount200JSONResponse{Body: a}, nil
}

func (h *Handlers) RevokeUserDevices(ctx context.Context, req api.RevokeUserDevicesRequestObject) (api.RevokeUserDevicesResponseObject, error) {
	var refused *httpx.Problem
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := module.Need(ctx, tx, usersManage); err != nil {
			return err
		}
		o, err := scanOutcome(tx.QueryRow(ctx, `SELECT outcome, reason_code, result_id FROM app.admin_revoke_user_devices($1)`, req.UserId))
		if err != nil {
			return err
		}
		refused = o.refusal()
		return nil
	})
	if x, ok, err := answer(ctx, err); ok || err != nil {
		return x, err
	}
	if refused != nil {
		return after(ctx, refused)
	}
	return api.RevokeUserDevices204Response{}, nil
}
