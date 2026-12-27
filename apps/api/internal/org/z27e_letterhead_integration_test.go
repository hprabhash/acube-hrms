//go:build integration

package org_test

import (
	"bytes"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/apitest"
)

func testPNG(t *testing.T) []byte {
	t.Helper()
	img := image.NewNRGBA(image.Rect(0, 0, 60, 20))
	for x := 0; x < 60; x++ {
		img.Set(x, 10, color.NRGBA{B: 180, A: 255})
	}
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}

// Z-27e (owner decision D-14 (4)): the org admin uploads the company logo and the signatory's
// signature and sets them on the legal details (a version, audited, If-Match); HR sets the relieving
// letter's wording; the letters carry both, and the service certificate keeps the built-in wording.
func TestLettersCarryTheLetterhead(t *testing.T) {
	e := apitest.New(t)
	s := admin(e)
	hrUser := e.User(apitest.TenantA, "lh-hr@tenant-a.example", "Hema HR")
	e.Grant(hrUser, "exits.manage", "employees.documents.manage")
	hr := e.SignIn("lh-hr@tenant-a.example")
	pic := testPNG(t)

	// Only the org admin uploads a letterhead image, and only a PNG or JPEG.
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", hr, map[string]any{"purpose": "letterhead_image", "originalName": "logo.png",
		"contentType": "image/png", "sizeBytes": len(pic), "checksumSha256": strings.Repeat("0", 64)}, "Idempotency-Key", "lh-1"), 403, "HR uploads no letterhead")
	apitest.Status(t, e.Do(http.MethodPost, "/api/v1/files/uploads", s, map[string]any{"purpose": "letterhead_image", "originalName": "logo.pdf",
		"contentType": "application/pdf", "sizeBytes": 100, "checksumSha256": strings.Repeat("0", 64)}, "Idempotency-Key", "lh-2"), 422, "no PDF")
	logo := e.UploadFor(s, "letterhead_image", "logo.png", "image/png", pic)
	sign := e.UploadFor(s, "letterhead_image", "sign.png", "image/png", pic)
	other := e.UploadFor(hr, "employee_document", "x.png", "image/png", pic)

	w := e.Do(http.MethodGet, "/api/v1/organization/legal-details", s, nil)
	before := apitest.JSON[legalDetails](t, w, 200)
	etag := w.Header().Get("ETag")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details/letterhead", s, map[string]any{"logoFileId": other, "signatureFileId": nil},
		"If-Match", etag), 422, "not a letterhead image")
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details/letterhead", hr, map[string]any{"logoFileId": logo, "signatureFileId": sign},
		"If-Match", etag), 403, "HR sets no letterhead")
	w = e.Do(http.MethodPut, "/api/v1/organization/legal-details/letterhead", s, map[string]any{"logoFileId": logo, "signatureFileId": sign}, "If-Match", etag)
	got := apitest.JSON[struct {
		LogoFileId, SignatureFileId *string
		DetailsVersion              int
	}](t, w, 200)
	if got.LogoFileId == nil || *got.LogoFileId != logo || got.SignatureFileId == nil || *got.SignatureFileId != sign || got.DetailsVersion != before.DetailsVersion+1 {
		t.Fatalf("set: %+v", got)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/organization/legal-details/letterhead", s, map[string]any{"logoFileId": nil, "signatureFileId": nil},
		"If-Match", etag), 412, "a stale ETag")
	if n := e.Count(`SELECT count(*) FROM audit_events WHERE action = 'organization.legal_details_updated' AND details ->> 'fields' = 'logoFileId,signatureFileId'`); n != 1 {
		t.Fatalf("audited %d times", n)
	}
	// Another settings admin sees the image.
	apitest.Status(t, e.Do(http.MethodGet, "/api/v1/files/"+sign+"/download-link", s, nil), 200, "the admin reads the signature")

	// HR's wording for the relieving letter; an unknown placeholder is refused on its field.
	w = e.Do(http.MethodGet, "/api/v1/hr/exits/settings", hr, nil)
	cfg := apitest.JSON[struct {
		NoticeDaysProbation, NoticeDaysConfirmed int
		DefaultRelievingLetter                   string
		Version                                  string
	}](t, w, 200)
	if !strings.Contains(cfg.DefaultRelievingLetter, "{name}") {
		t.Fatalf("built-in wording: %q", cfg.DefaultRelievingLetter)
	}
	put := func(letter string) map[string]any {
		return map[string]any{"noticeDaysProbation": cfg.NoticeDaysProbation, "noticeDaysConfirmed": cfg.NoticeDaysConfirmed,
			"noticeRecoveryTypes": []string{"resignation"}, "relievingLetter": letter}
	}
	body := apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/exits/settings", hr, put("Dear {first_name},"), "If-Match", cfg.Version), 422, "unknown placeholder")
	if !strings.Contains(body, "/relievingLetter") {
		t.Fatalf("refusal: %s", body)
	}
	apitest.Status(t, e.Do(http.MethodPut, "/api/v1/hr/exits/settings", hr, put("Dear {name},\r\n\r\nYou leave {company} on {lwd}."), "If-Match", cfg.Version), 200, "wording saved")

	// A confirmed exit whose last working day has passed.
	days := e.Count(`SELECT (now() AT TIME ZONE timezone)::date - date '2000-01-01' FROM tenants WHERE id = $1`, apitest.TenantA)
	lwd := time.Date(2000, 1, 1, 0, 0, 0, 0, time.UTC).AddDate(0, 0, days-3)
	const lata, exit = "00000000-0000-7000-8000-0000000027e1", "00000000-0000-7000-8000-0000000027e2"
	e.Exec(`INSERT INTO employees (id, tenant_id, employee_code, first_name, last_name, joining_date, status) VALUES ($1, $2, 'ATS-000271', 'Lata', 'Rao', '2024-01-08', 'active')`, lata, apitest.TenantA)
	e.Exec(`INSERT INTO employee_positions (tenant_id, employee_id, effective_from, branch_id, department_id, designation_id)
		VALUES ($1, $2, '2024-01-08', '00000000-0000-7000-8000-0000000000a2', '00000000-0000-7000-8000-0000000000a3', '00000000-0000-7000-8000-0000000000a4')`, apitest.TenantA, lata)
	e.Exec(`INSERT INTO exit_cases (id, tenant_id, employee_id, separation_type, reason, submitted_on, requested_lwd, notice_days, policy_lwd,
		final_lwd, shortfall_days, waived_days, recovery_consent, status, created_by, confirmed_by, confirmed_at, updated_by) VALUES
		($1, $2, $3, 'resignation', 'Moving', $4::date - 60, $4, 60, $4, $4, 0, 0, false, 'confirmed', $5, $5, now(), $5)`, exit, apitest.TenantA, lata, lwd, hrUser)

	rel := e.Do(http.MethodGet, "/api/v1/hr/exits/"+exit+"/letters/relieving_letter", hr, nil)
	if rel.Code != 200 {
		t.Fatalf("relieving letter: %d %s", rel.Code, rel.Body.String())
	}
	pdf := apitest.PDFText(rel.Body.Bytes())
	if !strings.Contains(pdf, "(Dear Lata Rao,) Tj") || !strings.Contains(pdf, "You leave") || strings.Contains(pdf, "This is to confirm") {
		t.Error("the relieving letter does not carry HR's wording")
	}
	if n := strings.Count(pdf, "/Subtype /Image"); n != 2 {
		t.Errorf("the relieving letter carries %d images, want the logo and the signature", n)
	}
	cert := apitest.PDFText(e.Do(http.MethodGet, "/api/v1/hr/exits/"+exit+"/letters/service_certificate", hr, nil).Body.Bytes())
	if !strings.Contains(cert, "This is to certify that Lata Rao") || strings.Count(cert, "/Subtype /Image") != 2 {
		t.Error("the service certificate lost its built-in wording or its letterhead")
	}
}
