package module

// CSV imports (owner decision D-37; Z-37d, Z-43): the file's form, read the same way by every
// import. ReadCSV checks the header (known columns, none twice, the required ones, refused ones
// such as passwords), the quoting, the row count and each row's width, and hands each import its
// rows by line; the import checks the values and what only the database knows.

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"slices"
	"strings"
)

// ImportProblem is one problem in a file: its line (the header is line 1), the column at fault
// (empty for the whole row or file) and what to fix.
type ImportProblem struct {
	Line    int
	Column  string
	Message string
}

// ImportProblems collects problems.
type ImportProblems []ImportProblem

// Add records a problem.
func (p *ImportProblems) Add(line int, column, message string) {
	*p = append(*p, ImportProblem{Line: line, Column: column, Message: message})
}

// Sorted returns the problems by line, keeping each line's order.
func (p ImportProblems) Sorted() ImportProblems {
	out := slices.Clone(p)
	slices.SortStableFunc(out, func(a, b ImportProblem) int { return a.Line - b.Line })
	return out
}

// CSVRow is one data row.
type CSVRow struct {
	Line int
	rec  []string
	at   map[string]int
}

// Cell is the trimmed value of a column, empty when the file has no such column.
func (r CSVRow) Cell(column string) string {
	i := r.at[column]
	if i == 0 {
		return ""
	}
	return strings.TrimSpace(r.rec[i-1])
}

// CSVSpec is an import's columns.
type CSVSpec struct {
	Columns  []string
	Required []string
	// Refused names a column the import never reads and refuses outright, with its reason, or "".
	Refused func(column string) string
	MaxRows int
}

// ReadCSV reads the file's form. A problem with the header, the quoting or the size stops the
// reading (no rows); a row of the wrong width is a problem of that row, and the rest are read.
// Rows read is the number of data rows in the file when it could be read.
func ReadCSV(text string, spec CSVSpec) (rows []CSVRow, read int, ps ImportProblems) {
	r := csv.NewReader(strings.NewReader(strings.TrimPrefix(text, "\ufeff")))
	r.FieldsPerRecord = -1
	header, err := r.Read()
	if errors.Is(err, io.EOF) {
		ps.Add(1, "", "The file has no rows to import.")
		return nil, 0, ps
	}
	if err != nil {
		ps.Add(csvLine(err, 1), "", "The file is not valid CSV: check its quotes.")
		return nil, 0, ps
	}
	at := map[string]int{}
	fatal := false
	for i, h := range header {
		h = strings.ToLower(strings.TrimSpace(h))
		why := ""
		if spec.Refused != nil {
			why = spec.Refused(h)
		}
		switch {
		case why != "":
			ps.Add(1, h, why)
			fatal = true
		case !slices.Contains(spec.Columns, h):
			ps.Add(1, h, "This column is not one the import reads.")
		case at[h] != 0:
			ps.Add(1, h, "This column appears twice.")
			fatal = true
		default:
			at[h] = i + 1
		}
	}
	for _, need := range spec.Required {
		if at[need] == 0 {
			ps.Add(1, need, "This column is required.")
			fatal = true
		}
	}
	if fatal {
		return nil, 0, ps
	}
	var records [][]string
	var lines []int
	for {
		rec, err := r.Read()
		if errors.Is(err, io.EOF) {
			break
		}
		if err != nil {
			return nil, 0, ImportProblems{{Line: csvLine(err, 2), Message: "The file is not valid CSV: check its quotes."}}
		}
		line, _ := r.FieldPos(0)
		records, lines = append(records, rec), append(lines, line)
	}
	if len(records) == 0 {
		return nil, 0, ImportProblems{{Line: 1, Message: "The file has no rows to import."}}
	}
	if len(records) > spec.MaxRows {
		return nil, 0, ImportProblems{{Line: 1, Message: fmt.Sprintf("The file has %d rows; import up to %s at a time.", len(records), thousands(spec.MaxRows))}}
	}
	for k, rec := range records {
		if len(rec) != len(header) {
			ps.Add(lines[k], "", fmt.Sprintf("This row has %d values; the header has %d.", len(rec), len(header)))
			continue
		}
		rows = append(rows, CSVRow{Line: lines[k], rec: rec, at: at})
	}
	return rows, len(records), ps
}

func csvLine(err error, fallback int) int {
	var pe *csv.ParseError
	if errors.As(err, &pe) {
		return pe.StartLine
	}
	return fallback
}

func thousands(n int) string {
	s := fmt.Sprint(n)
	if len(s) <= 3 {
		return s
	}
	return s[:len(s)-3] + "," + s[len(s)-3:]
}
