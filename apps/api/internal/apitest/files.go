//go:build integration

package apitest

import (
	"bytes"
	"crypto/sha256"
	"encoding/hex"
	"image"
	"image/color"
	"image/png"
	"net/http"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// SamplePDF is a small, valid, fictional one-page PDF: a title and a "Sample document" line.
// Never a real ID or certificate (IMP-119 demo data).
func SamplePDF(title string) []byte {
	d := pdf.New()
	d.Page()
	d.Text(56, 80, 18, true, title)
	d.Text(56, 110, 11, false, "Sample document for the ACUBE HRMS demo. Fictional; not a real record.")
	return d.Bytes(pdf.Info{Title: title, Created: time.Date(2026, 12, 1, 9, 0, 0, 0, time.UTC)})
}

// SamplePNG is a small, valid PNG of one flat colour.
func SamplePNG() []byte {
	img := image.NewRGBA(image.Rect(0, 0, 8, 8))
	for x := 0; x < 8; x++ {
		for y := 0; y < 8; y++ {
			img.Set(x, y, color.RGBA{R: 0x2b, G: 0x6c, B: 0xb0, A: 0xff})
		}
	}
	var b bytes.Buffer
	if err := png.Encode(&b, img); err != nil {
		panic(err)
	}
	return b.Bytes()
}

// Checksum is the hex SHA-256 the upload contract asks for.
func Checksum(b []byte) string {
	s := sha256.Sum256(b)
	return hex.EncodeToString(s[:])
}

// UploadTicket is createUpload's answer.
type UploadTicket struct {
	File struct {
		ID     string `json:"id"`
		Status string `json:"status"`
	} `json:"file"`
	Upload struct {
		Method  string            `json:"method"`
		URL     string            `json:"url"`
		Headers map[string]string `json:"headers"`
	} `json:"upload"`
}

// StartUpload registers an employee_document upload as the session and returns its ticket.
func (e *Env) StartUpload(s Session, name, contentType string, body []byte) UploadTicket {
	e.T.Helper()
	return e.StartUploadFor(s, "employee_document", name, contentType, body)
}

// StartUploadFor registers an upload for the purpose as the session and returns its ticket.
func (e *Env) StartUploadFor(s Session, purpose, name, contentType string, body []byte) UploadTicket {
	e.T.Helper()
	return JSON[UploadTicket](e.T, e.Do(http.MethodPost, "/api/v1/files/uploads", s, map[string]any{
		"purpose": purpose, "originalName": name, "contentType": contentType,
		"sizeBytes": len(body), "checksumSha256": Checksum(body)}), 201)
}

// PutUpload sends the body to the ticket's pre-signed URL and returns the storage's status.
func (e *Env) PutUpload(t UploadTicket, body []byte) int {
	e.T.Helper()
	var h []string
	for k, v := range t.Upload.Headers {
		h = append(h, k, v)
	}
	return e.Raw(t.Upload.Method, t.Upload.URL, body, h...).Code
}

// Upload registers, uploads and completes a file as the session, and returns its ID once it
// is ready.
func (e *Env) Upload(s Session, name, contentType string, body []byte) string {
	e.T.Helper()
	return e.UploadFor(s, "employee_document", name, contentType, body)
}

// UploadFor is Upload for the purpose (tax_proof, IMP-137).
func (e *Env) UploadFor(s Session, purpose, name, contentType string, body []byte) string {
	e.T.Helper()
	t := e.StartUploadFor(s, purpose, name, contentType, body)
	if code := e.PutUpload(t, body); code != http.StatusNoContent {
		e.T.Fatalf("upload of %s: storage answered %d", name, code)
	}
	f := JSON[struct{ Status string }](e.T, e.Do(http.MethodPost, "/api/v1/files/"+t.File.ID+"/complete", s, nil), 200)
	if f.Status != "ready" {
		e.T.Fatalf("upload of %s is %s, want ready", name, f.Status)
	}
	return t.File.ID
}

// PDFText is a PDF the API made with its drawn text written back as literal strings, "(Net pay) Tj":
// the text is drawn as glyphs of the embedded Inter (UX-D-011), so the file itself holds glyph numbers.
func PDFText(b []byte) string { return pdf.PlainText(b) }
