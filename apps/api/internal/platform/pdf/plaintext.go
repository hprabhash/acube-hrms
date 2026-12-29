package pdf

import (
	"regexp"
	"strconv"
	"strings"
)

// textRun is one drawn string: the font, and the glyphs in hex (as Text writes it).
var textRun = regexp.MustCompile(`/(F1|F2) ([0-9.]+) Tf ([0-9.-]+) ([0-9.-]+) Td <([0-9A-F]*)> Tj`)

// PlainText is a document of this package with every drawn string written back as a literal
// string, "(Net pay) Tj", for tests and checks that read what a PDF says. The glyphs are read back
// through the same font they were drawn in; a glyph without a character (the "?" drawn for a
// missing one) reads as "?". Characters outside printable ASCII are written as Go writes them,
// except \, ( and ), which are escaped as in a PDF literal.
func PlainText(doc []byte) string {
	return textRun.ReplaceAllStringFunc(string(doc), func(m string) string {
		p := textRun.FindStringSubmatch(m)
		f := fontFor(p[1] == "F2")
		var s strings.Builder
		for i := 0; i+4 <= len(p[5]); i += 4 {
			g, _ := strconv.ParseUint(p[5][i:i+4], 16, 16)
			r, ok := f.runeOf[uint16(g)]
			switch {
			case !ok:
				s.WriteByte('?')
			case r == '\\' || r == '(' || r == ')':
				s.WriteByte('\\')
				s.WriteRune(r)
			default:
				s.WriteRune(r)
			}
		}
		return "/" + p[1] + " " + p[2] + " Tf " + p[3] + " " + p[4] + " Td (" + s.String() + ") Tj"
	})
}
