package exits

import (
	"bytes"
	"image"
	"image/png"
	"slices"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/legaldetails"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// Z-27e (owner decision D-14 (4)): HR's wording, checked as the web form checks it.
func TestNormalizeLetter(t *testing.T) {
	if got, msg := normalizeLetter("  Dear {name},\r\n\r\nRelieved on {lwd}.  "); msg != "" || got != "Dear {name},\n\nRelieved on {lwd}." {
		t.Errorf("good wording: %q %q", got, msg)
	}
	for in, want := range map[string]string{
		"Dear {first_name},":      `"{first_name}" is not a placeholder. Use {name}, {code}, {designation}, {company}, {joined} or {lwd}.`,
		"Dear {name,":             "Use braces only around a placeholder.",
		"Dear\t{name}":            "Remove tabs and other control characters; use line breaks only.",
		"   ":                     "Write the letter, or use the built-in wording.",
		strings.Repeat("x", 4001): "Keep the letter to 4,000 characters.",
	} {
		if _, msg := normalizeLetter(in); msg != want {
			t.Errorf("%.20q: %q, want %q", in, msg, want)
		}
	}
	for _, d := range []string{DefaultRelievingLetter, DefaultServiceCertificate} {
		if _, msg := normalizeLetter(d); msg != "" {
			t.Errorf("the built-in wording is refused: %s", msg)
		}
	}
}

func TestFillLetter(t *testing.T) {
	got := fillLetter(DefaultServiceCertificate, map[string]string{"name": "Ravi Das", "code": "ATS-000171", "company": "Fictional Example Private Limited",
		"joined": "10 January 2025", "lwd": "14 March 2025"})
	want := []string{"To whom it may concern",
		"This is to certify that Ravi Das (employee code ATS-000171) was employed with Fictional Example Private Limited as an employee from 10 January 2025 to 14 March 2025.",
		"This certificate is issued at the employee's request on leaving the company."}
	if !slices.Equal(got, want) {
		t.Errorf("got %q", got)
	}
}

// The letter carries the company's wording, the logo at the top and the signature above the name.
func TestTheLetterCarriesTheLetterhead(t *testing.T) {
	img, err := pdf.DecodeImage(tinyPNG(t))
	if err != nil {
		t.Fatal(err)
	}
	name, role := "Asha Rao", "Director"
	legal := legaldetails.Details{SignatoryName: &name, SignatoryDesignation: &role}
	who := api.PersonRef{DisplayName: "Ravi Das", EmployeeCode: "ATS-000171"}
	day := time.Date(2025, 3, 14, 0, 0, 0, 0, time.UTC)
	body, file := letterOn(letterhead{wording: "Dear {name},\n\nYou leave on {lwd}.", logo: img, signature: img},
		api.RelievingLetter, "Fictional", legal, who, "Engineer", day, day, day)
	out := string(plain(body))
	if file != "Relieving_letter_ATS-000171.pdf" {
		t.Errorf("file %q", file)
	}
	for _, want := range []string{"(Dear Ravi Das,) Tj", "(You leave on 14 March 2025.) Tj", "/Im1 Do", "/Subtype /Image"} {
		if !strings.Contains(out, want) {
			t.Errorf("missing %q", want)
		}
	}
	if strings.Contains(out, "This is to confirm") {
		t.Error("the built-in wording was used")
	}
	if n := strings.Count(out, "/Im1 Do"); n != 2 {
		t.Errorf("the image is drawn %d times, want 2 (logo and signature)", n)
	}
	// Without images or wording: the built-in letter, as before.
	body, _ = letterPDF(api.RelievingLetter, "Fictional", legal, who, "Engineer", day, day, day)
	body = plain(body)
	if out := string(body); !strings.Contains(out, "This is to confirm that you are relieved of your duties as Engineer") || strings.Contains(out, "/Subtype /Image") {
		t.Error("the plain letter changed")
	}
}

func tinyPNG(t *testing.T) []byte {
	t.Helper()
	var b bytes.Buffer
	if err := png.Encode(&b, image.NewGray(image.Rect(0, 0, 8, 4))); err != nil {
		t.Fatal(err)
	}
	return b.Bytes()
}
