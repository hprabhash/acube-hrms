//go:build integration

package assets_test

import (
	"net/http"
	"net/url"
	"slices"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-104 and UX-E-109 (D-79): the inventory in another order, paged by cursor through every
// device once, the devices without the value last in either direction; and the fleet by category.
func TestAssetSortAndCategories(t *testing.T) {
	e, it, _, _, _, _ := setup(t)
	for _, a := range []struct{ tag, cat, name, status, bought string }{
		{"T-1", "laptop", "Zen book", "in_stock", "2025-03-01"},
		{"T-2", "monitor", "Dell U27", "assigned", ""},
		{"T-3", "laptop", "air", "in_stock", "2024-01-15"},
		{"T-4", "phone", "Pixel", "in_repair", "2025-03-01"},
		{"T-5", "laptop", "Mac", "assigned", ""},
		{"T-6", "accessory", "Dock", "in_stock", "2023-07-30"},
	} {
		var bought any
		if a.bought != "" {
			bought = a.bought
		}
		e.Exec(`INSERT INTO assets (tenant_id, tag, category, name, status, purchase_date) VALUES ($1, $2, $3, $4, $5, $6::date)`, apitest.TenantA, a.tag, a.cat, a.name, a.status, bought)
	}
	// every pages through the list two at a time and returns the tags in order.
	every := func(query string) []string {
		t.Helper()
		var tags []string
		cursor := ""
		for range 10 {
			q := "/api/v1/assets?limit=2&" + query
			if cursor != "" {
				q += "&cursor=" + url.QueryEscape(cursor)
			}
			page := apitest.JSON[struct {
				Data []struct{ Tag string }
				Page struct{ NextCursor *string }
			}](t, e.Do(http.MethodGet, q, it, nil), 200)
			for _, d := range page.Data {
				tags = append(tags, d.Tag)
			}
			if page.Page.NextCursor == nil {
				return tags
			}
			cursor = *page.Page.NextCursor
		}
		t.Fatalf("%s: no end", query)
		return nil
	}
	for query, want := range map[string][]string{
		"":                            {"T-1", "T-2", "T-3", "T-4", "T-5", "T-6"},
		"dir=desc":                    {"T-6", "T-5", "T-4", "T-3", "T-2", "T-1"},
		"sort=name":                   {"T-3", "T-2", "T-6", "T-5", "T-4", "T-1"}, // case does not matter
		"sort=name&dir=desc":          {"T-1", "T-4", "T-5", "T-6", "T-2", "T-3"},
		"sort=purchaseDate":           {"T-6", "T-3", "T-1", "T-4", "T-2", "T-5"}, // a tie by tag; none last
		"sort=purchaseDate&dir=desc":  {"T-1", "T-4", "T-3", "T-6", "T-2", "T-5"}, // none last here too
		"sort=category":               {"T-6", "T-1", "T-3", "T-5", "T-2", "T-4"},
		"sort=status&status=in_stock": {"T-1", "T-3", "T-6"},
		"sort=holder":                 {"T-1", "T-2", "T-3", "T-4", "T-5", "T-6"}, // nobody holds any: by tag
	} {
		if got := every(query); !slices.Equal(got, want) {
			t.Errorf("%q: %v, want %v", query, got, want)
		}
	}
	// A cursor is for its own order.
	first := apitest.JSON[struct{ Page struct{ NextCursor *string } }](t, e.Do(http.MethodGet, "/api/v1/assets?limit=2&sort=name", it, nil), 200)
	problem(t, e.Do(http.MethodGet, "/api/v1/assets?limit=2&cursor="+url.QueryEscape(*first.Page.NextCursor), it, nil), 422, "invalid")
	problem(t, e.Do(http.MethodGet, "/api/v1/assets?sort=colour", it, nil), 422, "invalid")
	problem(t, e.Do(http.MethodGet, "/api/v1/assets?dir=up", it, nil), 422, "invalid")

	s := apitest.JSON[struct {
		ByCategory, InStockByCategory map[string]int
	}](t, e.Do(http.MethodGet, "/api/v1/asset-summary", it, nil), 200)
	if s.ByCategory["laptop"] != 3 || s.ByCategory["monitor"] != 1 || s.ByCategory["phone"] != 1 || s.ByCategory["accessory"] != 1 || s.ByCategory["tablet"] != 0 || len(s.ByCategory) != 7 {
		t.Fatalf("by category: %v", s.ByCategory)
	}
	if s.InStockByCategory["laptop"] != 2 || s.InStockByCategory["accessory"] != 1 || s.InStockByCategory["phone"] != 0 {
		t.Fatalf("in stock by category: %v", s.InStockByCategory)
	}
}
