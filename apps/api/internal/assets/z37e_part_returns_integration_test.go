//go:build integration

package assets_test

import (
	"net/http"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// Z-37e (KL-145): part of an accessory issue comes back while the rest stays with the person.
// Synthetic data only.

type partIssue struct {
	ID          string
	Quantity    int
	Held        int
	ReturnedOn  *string
	PartReturns []struct {
		Quantity   int
		ReturnedOn string
		Outcome    string
		Note       *string
		ReturnedBy *string
	}
}

func TestAccessoryPartReturns(t *testing.T) {
	e, it, _, _, _, a := setup(t)
	s := apitest.JSON[accessorySettings](t, e.Do(http.MethodGet, "/api/v1/accessory-settings", it, nil), 200)
	x := apitest.JSON[struct{ ID string }](t, e.Do(http.MethodPost, "/api/v1/accessories", it,
		map[string]any{"name": "USB-C charger", "categoryId": categoryID(t, s, "Charger"), "inStock": 10}), 201)
	item := "/api/v1/accessories/" + x.ID
	type detail struct {
		InStock, Issued int
		Assignments     []partIssue
	}
	d := apitest.JSON[detail](t, e.Do(http.MethodPost, item+"/issue", it, map[string]any{"employeeId": asha, "quantity": 5, "issuedOn": "2026-12-01"}), 200)
	back := "/api/v1/accessory-assignments/" + d.Assignments[0].ID + "/return"

	d = apitest.JSON[detail](t, e.Do(http.MethodPost, back, it, map[string]any{"returnedOn": "2026-12-05", "outcome": "returned", "quantity": 2}), 200)
	if d.InStock != 7 || d.Issued != 3 || d.Assignments[0].Held != 3 || d.Assignments[0].ReturnedOn != nil || len(d.Assignments[0].PartReturns) != 1 ||
		d.Assignments[0].PartReturns[0].ReturnedBy == nil || *d.Assignments[0].PartReturns[0].ReturnedBy != "IT person" {
		t.Fatalf("two back: %+v", d)
	}
	problem(t, e.Do(http.MethodPost, back, it, map[string]any{"returnedOn": "2026-12-06", "outcome": "lost", "quantity": 1}), 422, "required")
	d = apitest.JSON[detail](t, e.Do(http.MethodPost, back, it, map[string]any{"returnedOn": "2026-12-06", "outcome": "lost", "quantity": 1, "note": "Left on a train"}), 200)
	if d.InStock != 7 || d.Assignments[0].Held != 2 {
		t.Fatalf("one lost: %+v", d)
	}
	problem(t, e.Do(http.MethodPost, back, it, map[string]any{"returnedOn": "2026-12-07", "outcome": "returned", "quantity": 3}), 422, "more_than_held")
	problem(t, e.Do(http.MethodPost, back, it, map[string]any{"returnedOn": "2026-12-05", "outcome": "returned"}), 422, "out_of_range")

	type mine struct {
		Data []struct{ Quantity int }
	}
	if m := apitest.JSON[mine](t, e.Do(http.MethodGet, "/api/v1/me/accessories", a, nil), 200); len(m.Data) != 1 || m.Data[0].Quantity != 2 {
		t.Fatalf("Asha holds two: %+v", m)
	}

	// The last two: the quantity they hold closes the issue, as leaving it out does.
	d = apitest.JSON[detail](t, e.Do(http.MethodPost, back, it, map[string]any{"returnedOn": "2026-12-08", "outcome": "returned", "quantity": 2}), 200)
	if d.InStock != 9 || d.Issued != 0 || d.Assignments[0].Held != 0 || d.Assignments[0].ReturnedOn == nil || len(d.Assignments[0].PartReturns) != 2 {
		t.Fatalf("closed: %+v", d)
	}
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'accessory.returned'`); n != 3 {
		t.Fatalf("each return audited: %d", n)
	}
}
