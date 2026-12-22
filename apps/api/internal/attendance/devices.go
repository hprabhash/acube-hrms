package attendance

// Z-33b (owner decision D-22, 2026-12-20): the biometric device base, switched off by default per
// company. HR registers devices (a branch and the serial; the secret is shown once and only its hash
// kept), maps each device's user IDs to employees, and retires devices. The devices push through
// internal/devices; a device is offline after 15 minutes without a push.

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"errors"
	"regexp"
	"strings"

	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

var (
	serialPattern     = regexp.MustCompile(`^[A-Za-z0-9_-]{4,40}$`)
	deviceUserPattern = regexp.MustCompile(`^[0-9A-Za-z]{1,24}$`)
)

const deviceCols = `d.id, d.name, d.serial, d.branch_id, b.name, d.status,
	CASE WHEN d.last_push_at IS NULL THEN 'never' WHEN d.last_push_at > now() - interval '15 minutes' THEN 'online' ELSE 'offline' END,
	d.last_push_at, (SELECT count(*) FROM attendance_device_users m WHERE m.device_id = d.id), d.created_at
	FROM attendance_devices d JOIN branches b ON b.tenant_id = d.tenant_id AND b.id = d.branch_id`

func scanDevice(row pgx.Row) (api.AttendanceDevice, error) {
	var d api.AttendanceDevice
	var status, conn string
	err := row.Scan(&d.Id, &d.Name, &d.Serial, &d.BranchId, &d.BranchName, &status, &conn, &d.LastPushAt, &d.MappedUsers, &d.CreatedAt)
	d.Status, d.Connection = api.AttendanceDeviceStatus(status), api.AttendanceDeviceConnection(conn)
	if d.LastPushAt != nil {
		d.LastPushAt = module.Ptr(d.LastPushAt.UTC())
	}
	d.CreatedAt = d.CreatedAt.UTC()
	return d, err
}

func readDevice(ctx context.Context, tx db.Tx, id any) (api.AttendanceDevice, error) {
	d, err := scanDevice(tx.QueryRow(ctx, `SELECT `+deviceCols+` WHERE d.id = $1`, id))
	if errors.Is(err, pgx.ErrNoRows) {
		return d, module.NotFound()
	}
	return d, err
}

func (h *Handlers) ListAttendanceDevices(ctx context.Context, _ api.ListAttendanceDevicesRequestObject) (api.ListAttendanceDevicesResponseObject, error) {
	out := api.AttendanceDeviceList{Data: []api.AttendanceDevice{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		if err := tx.QueryRow(ctx, `SELECT devices_enabled FROM attendance_settings WHERE tenant_id = app.current_tenant_id()`).Scan(&out.DevicesEnabled); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+deviceCols+` ORDER BY d.status, d.created_at DESC, d.id`)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			d, err := scanDevice(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, d)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListAttendanceDevices200JSONResponse{Body: out}, nil
}

func (h *Handlers) RegisterAttendanceDevice(ctx context.Context, req api.RegisterAttendanceDeviceRequestObject) (api.RegisterAttendanceDeviceResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	in := *req.Body
	var out api.AttendanceDeviceRegistered
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		name := strings.TrimSpace(in.Name)
		if name == "" || len([]rune(name)) > 80 {
			return module.Invalid("/name", "required", "Give the device a name of up to 80 characters.")
		}
		if !serialPattern.MatchString(in.Serial) {
			return module.Invalid("/serial", "invalid", "Give the serial number the device shows: 4 to 40 letters, digits, - or _.")
		}
		var branch string
		err := tx.QueryRow(ctx, `SELECT name FROM branches WHERE id = $1 AND status = 'active'`, in.BranchId).Scan(&branch)
		if errors.Is(err, pgx.ErrNoRows) {
			return module.NotFound()
		}
		if err != nil {
			return err
		}
		var taken bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM attendance_devices WHERE serial = $1 AND status = 'active')`, in.Serial).Scan(&taken); err != nil {
			return err
		}
		if taken {
			return module.Conflict("serial_taken", "An active device already has this serial number. Retire it first.")
		}
		raw := make([]byte, 32)
		if _, err := rand.Read(raw); err != nil {
			return err
		}
		secret := base64.RawURLEncoding.EncodeToString(raw)
		var id string
		if err := tx.QueryRow(ctx, `INSERT INTO attendance_devices (tenant_id, branch_id, name, serial, key_hash) VALUES ($1, $2, $3, $4, $5) RETURNING id`,
			b.TenantID, in.BranchId, name, in.Serial, devices.KeyHash(secret)).Scan(&id); err != nil {
			var pe *pgconn.PgError
			if errors.As(err, &pe) && pe.Code == "23505" {
				return module.Conflict("serial_taken", "An active device already has this serial number. Retire it first.")
			}
			return err
		}
		d, err := readDevice(ctx, tx, id)
		if err != nil {
			return err
		}
		out = api.AttendanceDeviceRegistered{Device: d, Secret: secret, PushPath: devices.Path + "/" + secret}
		return auditDetails(ctx, tx, b, "attendance.device_registered", "attendance_device", id,
			map[string]string{"name": name, "serial": in.Serial, "branchId": in.BranchId.String()})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RegisterAttendanceDevice201JSONResponse{Body: out}, nil
}

func (h *Handlers) RetireAttendanceDevice(ctx context.Context, req api.RetireAttendanceDeviceRequestObject) (api.RetireAttendanceDeviceResponseObject, error) {
	var out api.AttendanceDevice
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		d, err := readDevice(ctx, tx, req.DeviceId)
		if err != nil {
			return err
		}
		if d.Status == api.AttendanceDeviceStatusRetired {
			return module.Conflict("device_retired", "This device is already retired.")
		}
		if _, err := tx.Exec(ctx, `UPDATE attendance_devices SET status = 'retired' WHERE id = $1`, req.DeviceId); err != nil {
			return err
		}
		if out, err = readDevice(ctx, tx, req.DeviceId); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "attendance.device_retired", "attendance_device", req.DeviceId.String(), map[string]string{"serial": d.Serial})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.RetireAttendanceDevice200JSONResponse{Body: out}, nil
}

const deviceUserCols = `m.device_user_id, m.employee_id, e.employee_code, ` + displayName + `
	FROM attendance_device_users m JOIN employees e ON e.tenant_id = m.tenant_id AND e.id = m.employee_id`

func scanDeviceUser(row pgx.Row) (api.DeviceUser, error) {
	var u api.DeviceUser
	err := row.Scan(&u.DeviceUserId, &u.EmployeeId, &u.EmployeeCode, &u.DisplayName)
	return u, err
}

func (h *Handlers) ListDeviceUsers(ctx context.Context, req api.ListDeviceUsersRequestObject) (api.ListDeviceUsersResponseObject, error) {
	out := api.DeviceUserList{Data: []api.DeviceUser{}}
	err := h.Read(ctx, func(ctx context.Context, tx db.Tx, _ db.Binding) error {
		if err := needRead(ctx, tx); err != nil {
			return err
		}
		if _, err := readDevice(ctx, tx, req.DeviceId); err != nil {
			return err
		}
		rows, err := tx.Query(ctx, `SELECT `+deviceUserCols+` WHERE m.device_id = $1 ORDER BY length(m.device_user_id), m.device_user_id`, req.DeviceId)
		if err != nil {
			return err
		}
		defer rows.Close()
		for rows.Next() {
			u, err := scanDeviceUser(rows)
			if err != nil {
				return err
			}
			out.Data = append(out.Data, u)
		}
		return rows.Err()
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.ListDeviceUsers200JSONResponse{Body: out}, nil
}

func (h *Handlers) MapDeviceUser(ctx context.Context, req api.MapDeviceUserRequestObject) (api.MapDeviceUserResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("attendance: no body")
	}
	var out api.DeviceUser
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		if !deviceUserPattern.MatchString(req.DeviceUser) {
			return module.Invalid("/deviceUserId", "invalid", "A device user ID is 1 to 24 letters or digits.")
		}
		d, err := readDevice(ctx, tx, req.DeviceId)
		if err != nil {
			return err
		}
		if d.Status == api.AttendanceDeviceStatusRetired {
			return module.Conflict("device_retired", "This device is retired.")
		}
		var exists bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM employees WHERE id = $1)`, req.Body.EmployeeId).Scan(&exists); err != nil {
			return err
		}
		if !exists {
			return module.NotFound()
		}
		var other bool
		if err := tx.QueryRow(ctx, `SELECT EXISTS (SELECT 1 FROM attendance_device_users WHERE device_id = $1 AND employee_id = $2 AND device_user_id <> $3)`,
			req.DeviceId, req.Body.EmployeeId, req.DeviceUser).Scan(&other); err != nil {
			return err
		}
		if other {
			return module.Conflict("employee_mapped", "This employee already has another user ID on this device. Remove it first.")
		}
		if _, err := tx.Exec(ctx, `DELETE FROM attendance_device_users WHERE device_id = $1 AND device_user_id = $2`, req.DeviceId, req.DeviceUser); err != nil {
			return err
		}
		if _, err := tx.Exec(ctx, `INSERT INTO attendance_device_users (tenant_id, device_id, device_user_id, employee_id) VALUES ($1, $2, $3, $4)`,
			b.TenantID, req.DeviceId, req.DeviceUser, req.Body.EmployeeId); err != nil {
			return err
		}
		if out, err = scanDeviceUser(tx.QueryRow(ctx, `SELECT `+deviceUserCols+` WHERE m.device_id = $1 AND m.device_user_id = $2`, req.DeviceId, req.DeviceUser)); err != nil {
			return err
		}
		return auditDetails(ctx, tx, b, "attendance.device_user_mapped", "attendance_device", req.DeviceId.String(),
			map[string]string{"deviceUserId": req.DeviceUser, "employeeId": req.Body.EmployeeId.String()})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.MapDeviceUser200JSONResponse{Body: out}, nil
}

func (h *Handlers) UnmapDeviceUser(ctx context.Context, req api.UnmapDeviceUserRequestObject) (api.UnmapDeviceUserResponseObject, error) {
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		if err := needManageAll(ctx, tx); err != nil {
			return err
		}
		if _, err := readDevice(ctx, tx, req.DeviceId); err != nil {
			return err
		}
		tag, err := tx.Exec(ctx, `DELETE FROM attendance_device_users WHERE device_id = $1 AND device_user_id = $2`, req.DeviceId, req.DeviceUser)
		if err != nil {
			return err
		}
		if tag.RowsAffected() == 0 {
			return module.NotFound()
		}
		return auditDetails(ctx, tx, b, "attendance.device_user_unmapped", "attendance_device", req.DeviceId.String(), map[string]string{"deviceUserId": req.DeviceUser})
	})
	if p, ok, err := answer(ctx, err); ok || err != nil {
		return p, err
	}
	return api.UnmapDeviceUser204Response{}, nil
}
