//go:build integration

package attendance_test

import (
	"net/http"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices"
	"github.com/hprabhash/acube-hrms/apps/api/internal/devices/devicesim"
)

const simKey = "SIMULATEDdeviceSECRETkeyForTests_0123456789"

// Z-33b (owner decision D-22): a biometric device pushes attendance through the push protocol, found by
// the secret in its address and its serial; refused while the company has devices switched off (the
// default); each record of a mapped user becomes a device punch at the device's local time, the
// opposite of the day's last punch; repeats, records out of order or in the future are ignored, and
// unmapped users counted; every push marks the device seen. Synthetic data, with the simulator.
func TestDevicePush(t *testing.T) {
	e, h, _, _ := shiftSetup(t)
	const device = "00000000-0000-7000-8000-000000000d01"
	e.Exec(`INSERT INTO attendance_devices (id, tenant_id, branch_id, name, serial, key_hash) VALUES ($1, $2, $3, 'Front door', 'SIM0001', $4)`,
		device, apitest.TenantA, headOffice, devices.KeyHash(simKey))
	sim := devicesim.Device{Server: e.H, Key: simKey, Serial: "SIM0001"}
	if code, _ := sim.Handshake(); code != http.StatusForbidden {
		t.Fatalf("switched off by default: %d", code)
	}
	e.Exec(`UPDATE attendance_settings SET devices_enabled = true WHERE tenant_id = $1`, apitest.TenantA)
	for _, other := range []devicesim.Device{
		{Server: e.H, Key: strings.Replace(simKey, "SIM", "XYZ", 1), Serial: "SIM0001"},
		{Server: e.H, Key: simKey, Serial: "SIM0002"},
		{Server: e.H, Key: "short", Serial: "SIM0001"},
	} {
		if code, _ := other.Handshake(); code != http.StatusNotFound {
			t.Fatalf("an unknown secret or serial: %d", code)
		}
	}
	code, body := sim.Handshake()
	if code != http.StatusOK || !strings.HasPrefix(body, "GET OPTION FROM: SIM0001\n") || !strings.Contains(body, "TransFlag=TransData AttLog") {
		t.Fatalf("handshake: %d %q", code, body)
	}
	if e.Count(`SELECT count(*) FROM attendance_devices WHERE id = $1 AND last_push_at > now() - interval '1 minute'`, device) != 1 {
		t.Fatal("marked seen")
	}

	e.Exec(`INSERT INTO attendance_device_users (tenant_id, device_id, device_user_id, employee_id) VALUES ($1, $2, '7', $3)`, apitest.TenantA, device, asha)
	code, body = sim.Push(
		devicesim.Punch{User: "7", At: "2026-11-10 09:02:00"},
		devicesim.Punch{User: "7", At: "2026-11-10 18:05:00"},
		devicesim.Punch{User: "7", At: "2026-11-10 09:02:00"},
		devicesim.Punch{User: "99", At: "2026-11-10 09:10:00"},
		devicesim.Punch{User: "7", At: "2099-01-01 09:00:00"},
	)
	if code != http.StatusOK || body != "OK: 5" {
		t.Fatalf("push: %d %q", code, body)
	}
	if n := e.Count(`SELECT count(*) FROM attendance_punches WHERE employee_id = $1 AND source = 'device' AND device_id = $2 AND work_date = '2026-11-10'
		AND ((direction = 'in' AND punched_at = '2026-11-10 09:02+05:30') OR (direction = 'out' AND punched_at = '2026-11-10 18:05+05:30'))`, asha, device); n != 2 {
		t.Fatalf("an in and an out at the device's local time: %d", n)
	}
	if e.Count(`SELECT count(*) FROM audit_events WHERE action = 'attendance.device_punches_received' AND entity_id = $1 AND actor_type = 'system'
		AND details = '{"accepted": 2, "ignored": 2, "unknownUsers": 1}'::jsonb`, device) != 1 {
		t.Fatal("audited by the database with the counts")
	}
	// Out of order is ignored; other tables are acknowledged and not kept.
	if code, body := sim.Push(devicesim.Punch{User: "7", At: "2026-11-10 12:00:00"}); code != 200 || body != "OK: 1" {
		t.Fatalf("out of order: %d %q", code, body)
	}
	if code, body := sim.PushRaw("OPERLOG", "OPLOG 4\t0\t2026-11-10 09:00:00\t0\t0\t0\t0\n"); code != 200 || body != "OK: 0" {
		t.Fatalf("other tables: %d %q", code, body)
	}
	if e.Count(`SELECT count(*) FROM attendance_punches WHERE device_id = $1`, device) != 2 {
		t.Fatal("nothing more kept")
	}
	// HR's month shows the device punches.
	m := apitest.JSON[struct {
		Data []struct {
			Date    string
			Punches []struct{ Source string }
		}
	}](t, e.Do(http.MethodGet, "/api/v1/employees/"+asha+"/attendance/days?month=2026-11", h, nil), 200)
	for _, d := range m.Data {
		if d.Date == "2026-11-10" && (len(d.Punches) != 2 || d.Punches[0].Source != "device") {
			t.Fatalf("the day: %+v", d)
		}
	}
	// Switched off again, or the device retired: refused.
	e.Exec(`UPDATE attendance_settings SET devices_enabled = false WHERE tenant_id = $1`, apitest.TenantA)
	if code, _ := sim.Poll(); code != http.StatusForbidden {
		t.Fatalf("switched off: %d", code)
	}
	e.Exec(`UPDATE attendance_settings SET devices_enabled = true WHERE tenant_id = $1`, apitest.TenantA)
	if code, body := sim.Poll(); code != 200 || body != "OK" {
		t.Fatalf("poll: %d %q", code, body)
	}
	e.Exec(`UPDATE attendance_devices SET status = 'retired' WHERE id = $1`, device)
	if code, _ := sim.Poll(); code != http.StatusNotFound {
		t.Fatalf("retired: %d", code)
	}
}
