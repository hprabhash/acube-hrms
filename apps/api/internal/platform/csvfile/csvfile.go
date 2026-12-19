// Package csvfile writes the CSV files people download (saved reports, exports): UTF-8 with a byte
// order mark, CRLF line ends, and text a spreadsheet would run as a formula prefixed with an
// apostrophe, as the browser exports do.
package csvfile

import (
	"bytes"
	"strings"
)

// BOM starts every file, so spreadsheets read it as UTF-8.
const BOM = "\ufeff"

// Field is one CSV field: quoted when it holds a comma, quote or line break; text that a
// spreadsheet would run as a formula is prefixed with an apostrophe, also when blanks or line
// breaks come before the formula character.
func Field(s string) string {
	lead := strings.TrimLeft(s, " \t\r\n")
	if s != "" && (strings.ContainsRune("\t\r", rune(s[0])) || (lead != "" && strings.ContainsRune("=+-@", rune(lead[0])))) {
		s = "'" + s
	}
	if strings.ContainsAny(s, "\",\r\n") {
		return `"` + strings.ReplaceAll(s, `"`, `""`) + `"`
	}
	return s
}

// Bytes writes the header and rows after the byte order mark.
func Bytes(header []string, rows [][]string) []byte {
	var buf bytes.Buffer
	buf.WriteString(BOM)
	for _, line := range append([][]string{header}, rows...) {
		for i, f := range line {
			if i > 0 {
				buf.WriteByte(',')
			}
			buf.WriteString(Field(f))
		}
		buf.WriteString("\r\n")
	}
	return buf.Bytes()
}
