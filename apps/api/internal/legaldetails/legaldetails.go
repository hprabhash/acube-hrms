// Package legaldetails reads and checks the company's legal details (IMP-174; owner decision
// 2026-12-16 item 28, BR-ORG-002) for the documents that print them: payslips, letters and the
// statutory outputs. A field not yet entered prints as "Not set". Only formats are checked; a value
// of the right shape is not verified with any department, and nothing here is a compliance claim.
package legaldetails

import (
	"context"
	"encoding/json"
	"fmt"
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
	// Z-28b (D-28 (4)): PT, LWF and Shops Act registrations by branch id; a null one is the company's.
	BranchRegistrations map[string]BranchRegistrations `json:"branch_registrations"`
	Version             int                            `json:"version"`
}

// BranchRegistrations are one branch's own registrations (migration 00161).
type BranchRegistrations struct {
	PtRegistration       *string `json:"pt_registration"`
	LwfRegistration      *string `json:"lwf_registration"`
	ShopsActRegistration *string `json:"shops_act_registration"`
}

// For is the details as a branch's documents print them: the branch's own PT, LWF and Shops Act
// registrations over the company's (Z-28b; owner decision D-28 (4)). An empty branch, or one without
// its own, has the company's.
func (d Details) For(branchID string) Details {
	b, ok := d.BranchRegistrations[branchID]
	if !ok {
		return d
	}
	if b.PtRegistration != nil {
		d.PtRegistration = b.PtRegistration
	}
	if b.LwfRegistration != nil {
		d.LwfRegistration = b.LwfRegistration
	}
	if b.ShopsActRegistration != nil {
		d.ShopsActRegistration = b.ShopsActRegistration
	}
	return d
}

// ForEmployee is the details as an employee's documents print them: their branch's own registrations
// on the day given (Z-28b).
func (d Details) ForEmployee(ctx context.Context, tx db.Tx, employeeID string, on time.Time) (Details, error) {
	b, err := BranchOn(ctx, tx, employeeID, on)
	return d.For(b), err
}

// BranchOn is the employee's branch on a day (their position in force then), "" when none.
func BranchOn(ctx context.Context, tx db.Tx, employeeID string, on time.Time) (string, error) {
	var id *string
	err := tx.QueryRow(ctx, `SELECT (SELECT p.branch_id::text FROM employee_positions p
		WHERE p.tenant_id = app.current_tenant_id() AND p.employee_id = $1 AND p.effective_from <= $2::date
		ORDER BY p.effective_from DESC LIMIT 1)`, employeeID, on).Scan(&id)
	if err != nil || id == nil {
		return "", err
	}
	return *id, nil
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

// ---- Official check rules (Z-28a; owner decision D-28 (3)) ----

// PANStatus reports whether a PAN's 4th character is a holder status the Income Tax Department
// lists ("About PAN", primary): A association of persons, B body of individuals, C company, F firm,
// G government, H Hindu undivided family, J artificial juridical person, L local authority,
// P individual, T trust.
func PANStatus(pan string) bool {
	return len(pan) == 10 && strings.IndexByte("ABCFGHJLPT", pan[3]) >= 0
}

const base36 = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ"

// GSTINCheck reports whether a GSTIN's 15th character is its check character: Luhn mod 36 over the
// first 14 characters, weights 1 and 2 alternating from the first, each product's base-36 digits
// summed (GSTN's validation, as python-stdnum's stdnum.in_.gstin implements it; secondary).
func GSTINCheck(g string) bool {
	if len(g) != 15 {
		return false
	}
	sum := 0
	for i := 0; i < 14; i++ {
		v := strings.IndexByte(base36, g[i])
		if v < 0 {
			return false
		}
		p := v * (1 + i%2)
		sum += p/36 + p%36
	}
	return g[14] == base36[(36-sum%36)%36]
}

// ---- Formats (migration 00083's checks, applied first so a refusal names its field) ----

// Field is one legal detail: its column, its JSON pointer, how it is normalised and checked.
type Field struct {
	Column, Pointer string
	kind            kind
	pattern         *regexp.Regexp
	check           func(string) bool // an official check rule beyond the pattern (Z-28a; D-28 (3))
	// Format names the field's pattern in the statutory rule family id_formats (Z-28a2): epf, esi, pt,
	// lwf or shops; empty for a field with a fixed format. noun names the field in a message.
	Format, noun string
	max          int
	Message      string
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
	{Column: "pan", Pointer: "/pan", kind: identifier, pattern: panRe, check: PANStatus, Message: "Enter the PAN as 10 characters, like AAACA1234F; its 4th letter is the holder's status (C for a company)."},
	{Column: "tan", Pointer: "/tan", kind: identifier, pattern: tanRe, Message: "Enter the TAN as 10 characters, like BLRA12345B."},
	{Column: "gstin", Pointer: "/gstin", kind: identifier, pattern: gstinRe, check: GSTINCheck,
		Message: "Enter the GSTIN as 15 characters, like 29AAACA1234F1Z6; its last character is a check character."},
	{Column: "epf_establishment_code", Pointer: "/epfEstablishmentCode", kind: identifier, pattern: epfRe, Format: "epf", noun: "the EPF establishment code",
		Message: "Enter the EPF establishment code as 5 letters and 10 digits, like KNBNG0012345000."},
	{Column: "esi_employer_code", Pointer: "/esiEmployerCode", kind: identifier, pattern: esiRe, Format: "esi", noun: "the ESI employer code",
		Message: "Enter the ESI employer code as 17 digits."},
	{Column: "pt_registration", Pointer: "/ptRegistration", kind: registration, pattern: registrationRe, Format: "pt", noun: "the professional tax registration",
		Message: "Use 3 to 30 letters, digits, / or -."},
	{Column: "lwf_registration", Pointer: "/lwfRegistration", kind: registration, pattern: registrationRe, Format: "lwf", noun: "the labour welfare fund registration",
		Message: "Use 3 to 30 letters, digits, / or -."},
	{Column: "shops_act_registration", Pointer: "/shopsActRegistration", kind: registration, pattern: registrationRe, Format: "shops",
		noun:    "the shops and establishments registration",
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
		return &s, f.pattern.MatchString(s) && (f.check == nil || f.check(s))
	case address:
		return &s, len([]rune(s)) <= f.max && !hasControl(strings.ReplaceAll(s, "\n", ""))
	default:
		return &s, len([]rune(s)) <= f.max && !hasControl(s)
	}
}

// Pattern is the field's own (default) format.
func (f Field) Pattern() string {
	if f.pattern == nil {
		return ""
	}
	return f.pattern.String()
}

// NormalizeAs normalises like Normalize but checks the value against a format in force (Z-28a2): a
// pattern that does not compile accepts nothing.
func (f Field) NormalizeAs(v *string, pattern string) (*string, bool) {
	re, err := regexp.Compile(pattern)
	if err != nil {
		n, _ := f.Normalize(v)
		return n, n == nil
	}
	g := f
	g.pattern = re
	return g.Normalize(v)
}

// MessageFor is the refusal for a value not in the format given: the field's own words for its
// default, else the format itself.
func (f Field) MessageFor(pattern string) string {
	if f.Format == "" || pattern == f.Pattern() {
		return f.Message
	}
	return fmt.Sprintf("Enter %s in the format the payroll adviser set: %s.", f.noun, pattern)
}

func hasControl(s string) bool {
	for _, r := range s {
		if unicode.IsControl(r) {
			return true
		}
	}
	return false
}
