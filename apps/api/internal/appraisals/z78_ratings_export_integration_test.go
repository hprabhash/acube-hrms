//go:build integration

package appraisals_test

import (
	"net/http"
	"strconv"
	"strings"
	"testing"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

// UX-E-407 (D-78 (7), D-08): "Export ratings" makes a cycle's ratings into a private CSV export
// file of the caller's. It needs appraisals.export, held by no role by default, besides
// appraisals.manage; it holds the appraisals HR's cycle list shows, with the rating and its label
// and never a comment or a review; it is audited without its content. Fictional data only.
func TestAppraisalRatingsExport(t *testing.T) {
	e, hr, asha, mohan := setup(t)
	o := open(t, e, hr, "open-export")
	a := find(apitest.JSON[list](t, e.Do(http.MethodGet, "/api/v1/me/appraisals", asha, nil), 200), ashaEmployee)
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/me/appraisals/"+a.Id+"/self-review", asha, map[string]any{"selfReview": "Fictional: shipped the leave module."}), 200, "self-review")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/team/appraisals/"+a.Id+"/rating", mohan, map[string]any{"rating": 4, "comments": "Secret comment: mentors joiners."}), 200, "rated")
	path := "/api/v1/hr/appraisal-cycles/" + o.Cycle.Id + "/exports"

	// No default role uses it; an organisation administrator may assign it.
	e.DefaultRoles(apitest.TenantA)
	if n := e.Count(`SELECT count(*) FROM role_permissions rp JOIN roles r ON r.tenant_id = rp.tenant_id AND r.id = rp.role_id
		WHERE rp.tenant_id = $1 AND rp.permission_code = 'appraisals.export' AND (rp.grant_kind <> 'may_assign' OR r.key <> 'org_admin')`, apitest.TenantA); n != 0 {
		t.Fatalf("held by %d default roles", n)
	}
	// Managing appraisals is not exporting them, nor is the export permission alone.
	apitest.Status(t, e.Do(http.MethodPost, path, hr, map[string]any{}), 403, "HR without the export permission")
	only := e.User(apitest.TenantA, "only.export@tenant-a.example", "Export only")
	e.Grant(only, "appraisals.export")
	apitest.Status(t, e.Do(http.MethodPost, path, e.SignIn("only.export@tenant-a.example"), map[string]any{}), 403, "the export permission alone")
	apitest.Status(t, e.Do(http.MethodPost, path, mohan, map[string]any{}), 403, "the appraiser")

	who := e.User(apitest.TenantA, "ratings.export@tenant-a.example", "Rita Exporter")
	e.Grant(who, "appraisals.manage", "appraisals.export")
	s := e.SignIn("ratings.export@tenant-a.example")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/hr/appraisal-cycles/00000000-0000-7000-8000-00000000ffff/exports", s, map[string]any{}), 404, "an unknown cycle")
	type made struct {
		ExportID, FileID, FileName string
		Rows                       int
	}
	m := apitest.JSON[made](t, e.Do(http.MethodPost, path, s, map[string]any{}), 200)
	raw := string(e.Download(s, m.FileID))
	header := "Employee code,Employee,Department,Appraiser,Stage,Self-review submitted,Rating,Rating label,Rated on,Signed off,Removed"
	if m.FileName != "appraisal-ratings-2026.csv" || !strings.HasPrefix(raw, "\ufeff"+header+"\r\n") {
		t.Fatalf("file %s: %q", m.FileName, raw[:min(len(raw), 300)])
	}
	if lines := strings.Count(raw, "\r\n") - 1; m.Rows != lines || m.Rows != o.Counts.Total {
		t.Fatalf("rows %d, lines %d, in the cycle %d", m.Rows, lines, o.Counts.Total)
	}
	if !strings.Contains(raw, "\r\nATS-000001,Asha A,") || !strings.Contains(raw, ",Mohan M,HR sign-off,") || !strings.Contains(raw, ",4,Exceeded,") {
		t.Fatalf("Asha's line: %q", raw)
	}
	if strings.Contains(raw, "Secret comment") || strings.Contains(raw, "shipped the leave module") || strings.Contains(raw, "TBX-") {
		t.Fatalf("a comment, a review or another company in the file: %q", raw)
	}
	// The file is the exporter's alone, and the export is audited without its content.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+m.FileID+"/download-link", hr, nil), 404, "HR downloads someone else's file")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'appraisals.ratings_exported' AND entity_id = $1 AND details->>'rows' = $2
		AND details->>'cycleId' = $3`, m.ExportID, strconv.Itoa(m.Rows), o.Cycle.Id); n != 1 {
		t.Fatalf("audited: %d", n)
	}
	if n := e.Count(`SELECT count(*) FROM export_jobs WHERE id::text = $1 AND kind = 'appraisal_ratings'`, m.ExportID); n != 1 {
		t.Fatalf("export kind: %d", n)
	}
}
