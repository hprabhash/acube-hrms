// Package legaldetails reads and checks the company's legal details (IMP-174; owner decision
// 2026-12-16 item 28, BR-ORG-002) for the documents that print them: payslips, letters and the
// statutory outputs. A field not yet entered prints as "Not set". Only formats are checked; a value
// of the right shape is not verified with any department, and nothing here is a compliance claim.
package legaldetails

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"
	"time"
	"unicode"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// NotSet is what a document prints for a field not yet entered.
const NotSet = "Not set"

// Details are the legal details as migration 00083's app.legal_details_at answers them.
type Details struct {
	LegalName            *string `json:"legal_name"`
	RegisteredAddress    *string `json:"registered_address"`
	Pan                  *string `json:"pan"`
	Tan                  *string `json:"tan"`
	Gstin                *string `json:"gstin"`
	EpfEstablishmentCode *string `json:"epf_establishment_code"`
	EsiEmployerCode      *string `json:"esi_employer_code"`
	PtRegistration       *string `json:"pt_registration"`
	LwfRegistration      *string `json:"lwf_registration"`
	ShopsActRegistration *string `json:"shops_act_registration"`
	SignatoryName        *string `json:"signatory_name"`
	SignatoryDesignation *string `json:"signatory_designation"`
	LogoFileID           *string `json:"logo_file_id"`      // Z-27e: the company logo on letters and statements
	SignatureFileID      *string `json:"signature_file_id"` // Z-27e: the signatory's signature on letters
	Version              int     `json:"version"`
}

// At reads the bound company's details as of a moment (a payroll run's approval), or with nil the
// current ones. Before anything was recorded every field is nil.
func At(ctx context.Context, tx db.Tx, at *time.Time) (Details, error) {
	return read(ctx, tx, `SELECT app.legal_details_at($1::timestamptz)::text`, at)
}

// ForRun is what a payroll run's payslips print: the version its approval recorded (migration 00083),
// so nothing committed after the approval ever shows on them.
func ForRun(ctx context.Context, tx db.Tx, runID string) (Details, error) {
	return read(ctx, tx, `SELECT app.legal_details_for_run($1::uuid)::text`, runID)
}

func read(ctx context.Context, tx db.Tx, query string, arg any) (Details, error) {
	var raw *string
	if err := tx.QueryRow(ctx, query, arg).Scan(&raw); err != nil {
		return Details{}, err
	}
	var d Details
	if raw == nil {
		return d, nil
	}
	err := json.Unmarshal([]byte(*raw), &d)
	return d, err
}

// Show is a field as a document prints it: the value, or "Not set".
func Show(v *string) string {
	if v == nil || strings.TrimSpace(*v) == "" {
		return NotSet
	}
	return *v
}

// AddressLines is the registered address as printed lines, or "Not set".
func AddressLines(v *string) []string {
	if v == nil || strings.TrimSpace(*v) == "" {
		return []string{NotSet}
	}
	var out []string
	for _, l := range strings.Split(*v, "\n") {
		if l = strings.TrimSpace(l); l != "" {
			out = append(out, l)
		}
	}
	return out
}

// OnDocument is the part a payslip carries.
func (d Details) OnDocument() api.LegalDetailsOnDocument {
	return api.LegalDetailsOnDocument{LegalName: d.LegalName, RegisteredAddress: d.RegisteredAddress, Pan: d.Pan, Tan: d.Tan,
		Gstin: d.Gstin, EpfEstablishmentCode: d.EpfEstablishmentCode, EsiEmployerCode: d.EsiEmployerCode,
		PtRegistration: d.PtRegistration, LwfRegistration: d.LwfRegistration, ShopsActRegistration: d.ShopsActRegistration}
}

// ---- Formats (migration 00083's checks, applied first so a refusal names its field) ----

// Field is one legal detail: its column, its JSON pointer, how it is normalised and checked.
type Field struct {
	Column, Pointer string
	kind            kind
	pattern         *regexp.Regexp
	max             int
	Message         string
}

type kind int

const (
	text kind = iota
	address
	identifier
	registration
)

var (
	panRe          = regexp.MustCompile(`^[A-Z]{5}[0-9]{4}[A-Z]$`)
	tanRe          = regexp.MustCompile(`^[A-Z]{4}[0-9]{5}[A-Z]$`)
	gstinRe        = regexp.MustCompile(`^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$`)
	epfRe          = regexp.MustCompile(`^[A-Z]{5}[0-9]{10}$`)
	esiRe          = regexp.MustCompile(`^[0-9]{17}$`)
	registrationRe = regexp.MustCompile(`^[A-Z0-9][A-Z0-9/-]{2,29}$`)
)

// Fields lists the legal details in the order the API and the screen show them.
var Fields = []Field{
	{Column: "legal_name", Pointer: "/legalName", kind: text, max: 300, Message: "Enter the registered name in up to 300 characters, on one line."},
	{Column: "registered_address", Pointer: "/registeredAddress", kind: address, max: 1000, Message: "Enter the registered address in up to 1000 characters."},
	{Column: "pan", Pointer: "/pan", kind: identifier, pattern: panRe, Message: "Enter the PAN as 10 characters, like AAACA1234F."},
	{Column: "tan", Pointer: "/tan", kind: identifier, pattern: tanRe, Message: "Enter the TAN as 10 characters, like BLRA12345B."},
	{Column: "gstin", Pointer: "/gstin", kind: identifier, pattern: gstinRe, Message: "Enter the GSTIN as 15 characters, like 29AAACA1234F1Z5."},
	{Column: "epf_establishment_code", Pointer: "/epfEstablishmentCode", kind: identifier, pattern: epfRe,
		Message: "Enter the EPF establishment code as 5 letters and 10 digits, like KNBNG0012345000."},
	{Column: "esi_employer_code", Pointer: "/esiEmployerCode", kind: identifier, pattern: esiRe, Message: "Enter the ESI employer code as 17 digits."},
	{Column: "pt_registration", Pointer: "/ptRegistration", kind: registration, pattern: registrationRe,
		Message: "Use 3 to 30 letters, digits, / or -."},
	{Column: "lwf_registration", Pointer: "/lwfRegistration", kind: registration, pattern: registrationRe,
		Message: "Use 3 to 30 letters, digits, / or -."},
	{Column: "shops_act_registration", Pointer: "/shopsActRegistration", kind: registration, pattern: registrationRe,
		Message: "Use 3 to 30 letters, digits, / or -."},
	{Column: "signatory_name", Pointer: "/signatoryName", kind: text, max: 120, Message: "Enter the signatory's name in up to 120 characters, on one line."},
	{Column: "signatory_designation", Pointer: "/signatoryDesignation", kind: text, max: 120, Message: "Enter the designation in up to 120 characters, on one line."},
}

// Normalize trims a value (blank is nil), and for identifiers and registrations upper-cases it and
// drops spaces (identifiers also drop / and -, which the EPF code is often written with). It reports
// whether the result has the field's format; a value is never shortened to fit.
func (f Field) Normalize(v *string) (*string, bool) {
	if v == nil {
		return nil, true
	}
	s := strings.TrimSpace(*v)
	switch f.kind {
	case identifier, registration:
		drop := " \t"
		if f.kind == identifier {
			drop += "/-"
		}
		s = strings.ToUpper(strings.Map(func(r rune) rune {
			if strings.ContainsRune(drop, r) {
				return -1
			}
			return r
		}, s))
	case address:
		lines := strings.Split(strings.ReplaceAll(s, "\r\n", "\n"), "\n")
		for i, l := range lines {
			lines[i] = strings.TrimSpace(l)
		}
		s = strings.TrimSpace(strings.Join(lines, "\n"))
	}
	if s == "" {
		return nil, true
	}
	switch f.kind {
	case identifier, registration:
		return &s, f.pattern.MatchString(s)
	case address:
		return &s, len([]rune(s)) <= f.max && !hasControl(strings.ReplaceAll(s, "\n", ""))
	default:
		return &s, len([]rune(s)) <= f.max && !hasControl(s)
	}
}

func hasControl(s string) bool {
	for _, r := range s {
		if unicode.IsControl(r) {
			return true
		}
	}
	return false
}
