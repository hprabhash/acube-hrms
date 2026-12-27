package settlementdoc

import "github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"

// plain is a PDF with its drawn text written back as literal strings, "(Net pay) Tj" (UX-D-011:
// the text is drawn as glyphs of the embedded Inter, so the file itself holds glyph numbers).
func plain(b []byte) []byte { return []byte(pdf.PlainText(b)) }
