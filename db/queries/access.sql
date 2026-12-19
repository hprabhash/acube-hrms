-- Roles, permissions and branch scope (RBAC, ADR-008).

-- CreateRole, AddRolePermission, AssignRole, AddRoleBranch and RemoveRole are removed
-- (Prompt 06, design 11.5): acube_app is read-only on the role tables from 00008, and
-- role management becomes the delegation functions of migration 00009.

-- name: ListUserGrants :many
-- Everything the policy layer needs for one request: permissions with branch scope.
SELECT rp.permission_code, r.key AS role_key, ur.all_branches,
       coalesce(array_agg(urb.branch_id) FILTER (WHERE urb.branch_id IS NOT NULL), '{}')::uuid[] AS branch_ids
FROM user_roles ur
JOIN roles r ON r.tenant_id = ur.tenant_id AND r.id = ur.role_id
JOIN role_permissions rp ON rp.tenant_id = ur.tenant_id AND rp.role_id = ur.role_id
LEFT JOIN user_role_branches urb ON urb.tenant_id = ur.tenant_id AND urb.user_role_id = ur.id
WHERE ur.tenant_id = @tenant_id AND ur.user_id = @user_id
  AND rp.grant_kind = 'use' -- design 11.5: may_assign never authorizes
GROUP BY rp.permission_code, r.key, ur.all_branches;

-- name: AdminRevokeUserRole :one
-- Design 11.5, 11.8; r5 F.3 typed result (done, refused).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_revoke_user_role(@user_role_id) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminSetUserStatus :one
-- Design 11.1, 11.8, 11.13; r5 F.3 typed result (done, pending for a protected reactivation, refused, conflict no_change); D-06 reason and optional note.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_set_user_status(@user_id, @status, @reason, sqlc.narg(note)) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminGrantUserRole :one
-- Design 11.1, 11.5, 11.7, 11.9, 11.12; r5 F.3 typed result (done, pending, refused, conflict no_change).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_grant_user_role(@user_id, @role_id, @all_branches::boolean, @branch_ids::uuid[]) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminApproveRoleGrant :one
-- Design 11.7; r5 F.3 typed result (done, invalidated, refused approver_ineligible, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_approve_role_grant(@request_id, @role_version::bigint) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminRejectRoleGrant :one
-- Design 11.7; r5 F.3 typed result (done, refused approver_ineligible, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_reject_role_grant(@request_id, @reason::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminCancelRoleGrant :one
-- Design 11.7; r5 F.3 typed result (done, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_cancel_role_grant(@request_id) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminRequestRoleChange :one
-- Design 11.12 B; r5 Part A, F.3 typed result (done, pending, refused, conflict no_change). expected_version comes from If-Match.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_request_role_change(@role_id, @expected_version::bigint, @proposed::jsonb) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminApproveRoleChange :one
-- Design 11.12 B; r5 A4, A8, F.3 typed result (done, invalidated, refused, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_approve_role_change(@request_id, @base_permission_version::bigint) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminRejectRoleChange :one
-- Design 11.12 B; r5 A4-2, A5-5, F.3 typed result (done, refused approver_ineligible, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_reject_role_change(@request_id, @reason::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminCancelRoleChange :one
-- Design 11.12 B; r5 A4-3, F.3 typed result (done, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_cancel_role_change(@request_id) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminRequestAccountAction :one
-- Design 11.13, 11.16 C, 11.17; r5 F.3 typed result (done, pending, refused, conflict no_change).
-- Actions without an approved permission code fail closed (ACB02, IMP-021). The containment
-- actions are for a restricted actor only; refused no_eligible_approver when nobody may approve
-- (IMP-002a, IMP-023).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_request_account_action(@target_user_id, @action::text, sqlc.narg(change)::jsonb) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminApproveAccountAction :one
-- Design 11.13, 11.16 D; r5 F.3 typed result (done, invalidated, refused, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_approve_account_action(@request_id, @target_rights_digest::bytea) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminRejectAccountAction :one
-- Design 11.13; r5 F.3 typed result (done, refused approver_ineligible, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_reject_account_action(@request_id, @reason::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminCancelAccountAction :one
-- Design 11.13; r5 F.3 typed result (done, conflict).
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_cancel_account_action(@request_id) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminRequestCompanySuspension :one
-- Design 11.17 (unit D8b): a restricted actor with no eligible containment approver asks the platform
-- to suspend the company. pending with the request ID; every refusal is the generic ACB04.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_request_company_suspension(@target_user_id::uuid, @reason_code::text) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once

-- name: AdminCancelCompanySuspensionRequest :one
-- Design 11.17 (unit D8b): the requester or another restricted-set member, never the target;
-- conflict already_decided when no longer open.
SELECT (o).outcome::text AS outcome, (o).reason_code::text AS reason_code, (o).result_id::uuid AS result_id FROM (SELECT app.admin_cancel_company_suspension_request(@request_id::uuid) AS o OFFSET 0) AS r; -- OFFSET 0: the call runs exactly once
