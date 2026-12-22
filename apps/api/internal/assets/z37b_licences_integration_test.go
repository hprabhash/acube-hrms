//go:build integration

package assets_test

import (
	"net/http"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/jobs"
	"github.com/hprabhash/acube-hrms/apps/api/internal/testdb"
)

// Z-37b (owner decision D-27 (6); KL-95): software licences with seats, assignments and an expiry
// warning. Synthetic data only.

type licence struct {
	ID, Name  string
	Publisher *string
	Seats     int
	SeatsUsed int
	ExpiresOn *string
	Branch    *struct{ ID, Name string }
	SeatList  []struct {
		ID, AssignedOn string
		ReleasedOn     *string
		Employee       person
	}
}

func figma(branch any) map[string]any {
	return map[string]any{"name": "Figma Professional", "publisher": "Figma", "seats": 2, "expiresOn": "2027-01-20", "branchId": branch, "notes": nil}
}

func TestLicences(t *testing.T) {
	e, it, hr, branchIT, other, a := setup(t)
	addBranch(e)
	ravi, uma := "00000000-0000-7000-8000-0000000037f1", "00000000-0000-7000-8000-0000000037f2"
	addEmployee(e, ravi, "ATS-003711", "Ravi", "ravi@tenant-a.example")
	addEmployee(e, uma, "ATS-003712", "Uma", "uma@tenant-a.example")
	place(e, asha, headOffice)

	l := apitest.JSON[licence](t, e.Do(http.MethodPost, "/api/v1/licences", it, figma(headOffice)), 201)
	if l.Seats != 2 || l.SeatsUsed != 0 || l.Branch == nil || l.Branch.ID != headOffice || len(l.SeatList) != 0 {
		t.Fatalf("created: %+v", l)
	}
	problem(t, e.Do(http.MethodPost, "/api/v1/licences", it, map[string]any{"name": " figma professional ", "seats": 1}), 409, "name_taken")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/licences", hr, figma(nil)), 403, "a viewer adds nothing")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/licences", branchIT, map[string]any{"name": "Office", "seats": 3, "branchId": coimbatore}), 403, "branch IT adds none elsewhere")
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/licences", other, nil), 403, "nobody else reads them")
	cbe := apitest.JSON[licence](t, e.Do(http.MethodPost, "/api/v1/licences", it, map[string]any{"name": "Office", "seats": 3, "branchId": coimbatore}), 201)
	list := apitest.JSON[struct {
		Data        []licence
		WarningDays int
	}](t, e.Do(http.MethodGet, "/api/v1/licences", branchIT, nil), 200)
	if len(list.Data) != 1 || list.Data[0].Name != "Figma Professional" || list.WarningDays != 30 {
		t.Fatalf("branch IT reads its own: %+v", list)
	}
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/licences/"+cbe.ID, branchIT, nil), 404, "not another branch's")

	seats := "/api/v1/licences/" + l.ID + "/seats"
	problem(t, e.Do(http.MethodPost, seats, it, map[string]any{"employeeId": asha, "assignedOn": "2099-01-01"}), 422, "future")
	apitest.JSON[licence](t, e.Do(http.MethodPost, seats, it, map[string]any{"employeeId": asha, "assignedOn": "2026-12-01"}), 200)
	problem(t, e.Do(http.MethodPost, seats, it, map[string]any{"employeeId": asha, "assignedOn": "2026-12-01"}), 409, "already_assigned")
	l = apitest.JSON[licence](t, e.Do(http.MethodPost, seats, branchIT, map[string]any{"employeeId": ravi, "assignedOn": "2026-12-01"}), 200)
	if l.SeatsUsed != 2 || len(l.SeatList) != 2 {
		t.Fatalf("two seats: %+v", l)
	}
	problem(t, e.Do(http.MethodPost, seats, it, map[string]any{"employeeId": uma, "assignedOn": "2026-12-02"}), 409, "no_seat_free")
	w := figma(headOffice)
	w["seats"] = 1
	problem(t, e.Do(http.MethodPut, "/api/v1/licences/"+l.ID, it, w), 409, "seats_in_use")

	var raviSeat string
	for _, s := range l.SeatList {
		if s.Employee.ID == ravi {
			raviSeat = s.ID
		}
	}
	release := "/api/v1/licences/" + l.ID + "/seats/" + raviSeat + "/release"
	problem(t, e.Do(http.MethodPost, release, it, map[string]any{"releasedOn": "2026-11-30"}), 422, "out_of_range")
	l = apitest.JSON[licence](t, e.Do(http.MethodPost, release, it, map[string]any{"releasedOn": "2026-12-05"}), 200)
	if l.SeatsUsed != 1 {
		t.Fatalf("released: %+v", l)
	}
	problem(t, e.Do(http.MethodPost, release, it, map[string]any{"releasedOn": "2026-12-06"}), 409, "already_released")
	apitest.JSON[licence](t, e.Do(http.MethodPost, seats, it, map[string]any{"employeeId": uma, "assignedOn": "2026-12-06"}), 200)

	mine := apitest.JSON[struct {
		Data []struct {
			Licence    struct{ Name string }
			AssignedOn string
		}
	}](t, e.Do(http.MethodGet, "/api/v1/me/licences", a, nil), 200)
	if len(mine.Data) != 1 || mine.Data[0].Licence.Name != "Figma Professional" || mine.Data[0].AssignedOn != "2026-12-01" {
		t.Fatalf("Asha's licences: %+v", mine.Data)
	}
	for _, action := range []string{"licence.created", "licence.seat_assigned", "licence.seat_released"} {
		if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = $1`, action); n == 0 {
			t.Fatalf("%s not audited", action)
		}
	}

	// The expiry warning, through the worker: 30 days ahead by default, a company setting.
	worker := e.D.Pool(t, testdb.Worker)
	run := func(day string) int {
		t.Helper()
		d, _ := time.Parse(time.DateOnly, day)
		n, err := jobs.LicencesExpiring(t.Context(), worker, d.Add(6*time.Hour))
		if err != nil {
			t.Fatal(err)
		}
		return n
	}
	if x, y := run("2026-12-20"), run("2026-12-21"); x != 0 || y != 1 {
		t.Fatalf("expiry warnings: %d %d", x, y)
	}
	e.WantNotified("licence.expiring", "branch-it@tenant-a.example,it@tenant-a.example")
}

// The warning days are a company setting with the accessories' (the assets settings).
func TestLicenceWarningSetting(t *testing.T) {
	e, it, _, _, _, _ := setup(t)
	w := e.Do(http.MethodGet, "/api/v1/accessory-settings", it, nil)
	s := apitest.JSON[struct {
		LowStockLevel, LicenceWarningDays int
		Categories                        []map[string]any
	}](t, w, 200)
	if s.LicenceWarningDays != 30 {
		t.Fatalf("default: %+v", s)
	}
	cats := []map[string]any{}
	for _, c := range s.Categories {
		cats = append(cats, map[string]any{"id": c["id"], "name": c["name"], "active": c["active"]})
	}
	body := map[string]any{"lowStockLevel": s.LowStockLevel, "licenceWarningDays": 0, "categories": cats}
	problem(t, e.Do(http.MethodPut, "/api/v1/accessory-settings", it, body, "If-Match", w.Header().Get("ETag")), 422, "out_of_range")
	body["licenceWarningDays"] = 45
	s2 := apitest.JSON[struct{ LicenceWarningDays int }](t, e.Do(http.MethodPut, "/api/v1/accessory-settings", it, body, "If-Match", w.Header().Get("ETag")), 200)
	if s2.LicenceWarningDays != 45 {
		t.Fatalf("saved: %+v", s2)
	}
}
