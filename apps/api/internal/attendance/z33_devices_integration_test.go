//go:build integration

package attendance_test

import (
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices/devicesim"
)

type attDevice struct {
	ID, Name, Serial, BranchID, BranchName, Status, Connection string
	LastPushAt                                                 *string
	MappedUsers                                                int
}
type deviceUser struct{ DeviceUserID, EmployeeID, EmployeeCode, DisplayName string }

// Z-33b (owner decision D-22): HR registers a biometric device for a branch and is shown its secret
// and push path once; devices are switched on for the company in the attendance rules (off by
// default); a device's user IDs are mapped to employees; a device is online, offline after 15
// minutes without a push, or never seen; retiring one is final. Synthetic data, with the simulator.
func TestDevices(t *testing.T) {
	e, h, ltd, a := shiftSetup(t)
	type list struct {
		DevicesEnabled bool
		Data           []attDevice
	}
	l := apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/attendance/devices", h, nil), 200)
	if l.DevicesEnabled || len(l.Data) != 0 {
		t.Fatalf("off by default, none: %+v", l)
	}
	reg := func(s apitest.Session, body map[string]any) *httptest.ResponseRecorder {
		return e.Do(http.MethodPost, "/api/v1/attendance/devices", s, body)
	}
	ok := map[string]any{"name": "Front door", "serial": "CQZ7231260001", "branchId": headOffice}
	problem(t, reg(h, map[string]any{"name": " ", "serial": "CQZ7231260001", "branchId": headOffice}), 422, "required")
	problem(t, reg(h, map[string]any{"name": "Front door", "serial": "x", "branchId": headOffice}), 422, "pattern")
	apitest.Status(t, reg(h, map[string]any{"name": "Front door", "serial": "CQZ7231260001", "branchId": "00000000-0000-7000-8000-00000000ffff"}), 404, "unknown branch")
	apitest.Status(t, reg(ltd, ok), 403, "HR for one branch")
	apitest.Status(t, reg(a, ok), 403, "an employee")
	got := apitest.JSON[struct {
		Device   attDevice
		PushPath string
		Secret   string
	}](t, reg(h, ok), 201)
	if len(got.Secret) != 43 || got.PushPath != "/api/devices/"+got.Secret || got.Device.Connection != "never" || got.Device.Status != "active" || got.Device.BranchName == "" {
		t.Fatalf("registered: %+v", got)
	}
	problem(t, reg(h, ok), 409, "serial_taken")
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.device_registered' AND entity_id = $1 AND details::text NOT LIKE '%' || $2 || '%'`, got.Device.ID, got.Secret) != 1 {
		t.Fatal("audited, without the secret")
	}

	sim := devicesim.Device{Server: e.H, Key: got.Secret, Serial: "CQZ7231260001"}
	if code, _ := sim.Handshake(); code != http.StatusForbidden {
		t.Fatalf("refused while switched off: %d", code)
	}
	st := e.Do(http.MethodGet, "/api/v1/attendance-settings", h, nil)
	w := e.Do(http.MethodPut, "/api/v1/attendance-settings", h, map[string]any{"graceMinutes": 15, "devicesEnabled": true}, "If-Match", st.Header().Get("ETag"))
	if s := apitest.JSON[struct{ DevicesEnabled bool }](t, w, 200); !s.DevicesEnabled {
		t.Fatal("switched on")
	}
	if code, _ := sim.Handshake(); code != http.StatusOK {
		t.Fatalf("handshake: %d", code)
	}
	l = apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/attendance/devices", h, nil), 200)
	if !l.DevicesEnabled || len(l.Data) != 1 || l.Data[0].Connection != "online" || l.Data[0].LastPushAt == nil {
		t.Fatalf("online: %+v", l)
	}

	users := "/api/v1/attendance/devices/" + got.Device.ID + "/users/"
	problem(t, e.Do(http.MethodPut, users+"a-b", h, map[string]any{"employeeId": asha}), 422, "invalid")
	apitest.Status(t, e.Do(http.MethodPut, users+"7", h, map[string]any{"employeeId": "00000000-0000-7000-8000-00000000ffff"}), 404, "unknown employee")
	apitest.Status(t, e.Do(http.MethodPut, users+"7", ltd, map[string]any{"employeeId": asha}), 403, "HR for one branch")
	m := apitest.JSON[deviceUser](t, e.Do(http.MethodPut, users+"7", h, map[string]any{"employeeId": asha}), 200)
	if m.DeviceUserID != "7" || m.EmployeeID != asha || m.DisplayName == "" {
		t.Fatalf("mapped: %+v", m)
	}
	apitest.JSON[deviceUser](t, e.Do(http.MethodPut, users+"7", h, map[string]any{"employeeId": asha}), 200)
	problem(t, e.Do(http.MethodPut, users+"8", h, map[string]any{"employeeId": asha}), 409, "employee_mapped")
	if u := apitest.JSON[struct{ Data []deviceUser }](t, e.Do(http.MethodGet, "/api/v1/attendance/devices/"+got.Device.ID+"/users", h, nil), 200); len(u.Data) != 1 {
		t.Fatalf("users: %+v", u)
	}
	if code, body := sim.Push(devicesim.Punch{User: "7", At: "2026-11-12 09:00:00"}); code != 200 || body != "OK: 1" {
		t.Fatalf("push: %d %q", code, body)
	}
	if e.Count(`SELECT count(*) FROM attendance_punches WHERE employee_id = $1 AND source = 'device'`, asha) != 1 {
		t.Fatal("a device punch")
	}
	e.Exec(`UPDATE attendance_devices SET last_push_at = now() - interval '16 minutes' WHERE id = $1`, got.Device.ID)
	l = apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/attendance/devices", h, nil), 200)
	if l.Data[0].Connection != "offline" || l.Data[0].MappedUsers != 1 {
		t.Fatalf("offline after 15 minutes: %+v", l.Data[0])
	}
	apitest.Status(t, e.Do(http.MethodDelete, users+"7", h, nil), 204, "unmapped")
	apitest.Status(t, e.Do(http.MethodDelete, users+"7", h, nil), 404, "gone")
	sim.Push(devicesim.Punch{User: "7", At: "2026-11-12 18:00:00"})
	if e.Count(`SELECT count(*) FROM attendance_punches WHERE employee_id = $1 AND source = 'device'`, asha) != 1 {
		t.Fatal("an unmapped user's punch is not kept")
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action IN ('attendance.device_user_mapped', 'attendance.device_user_unmapped')`) != 3 {
		t.Fatal("mapping audited")
	}

	retire := "/api/v1/attendance/devices/" + got.Device.ID + "/retire"
	apitest.Status(t, e.Do(http.MethodPost, retire, ltd, nil), 403, "HR for one branch")
	if d := apitest.JSON[attDevice](t, e.Do(http.MethodPost, retire, h, nil), 200); d.Status != "retired" {
		t.Fatalf("retired: %+v", d)
	}
	problem(t, e.Do(http.MethodPost, retire, h, nil), 409, "device_retired")
	problem(t, e.Do(http.MethodPut, users+"7", h, map[string]any{"employeeId": asha}), 409, "device_retired")
	if code, _ := sim.Poll(); code != http.StatusNotFound {
		t.Fatalf("a retired device is refused: %d", code)
	}
	// The serial is free again once retired.
	apitest.Status(t, reg(h, ok), 201, "a replacement with the same serial")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/attendance/devices/00000000-0000-7000-8000-00000000ffff/users", h, nil), 404, "unknown device")
}
