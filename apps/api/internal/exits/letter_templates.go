package exits

// The wording of the relieving letter and the service certificate (Z-27e; owner decision D-14 (4)):
// HR edits each on the exit settings, as paragraphs with placeholders; the built-in wording applies
// until then. The letterhead, date, title and signature are drawn around it (letterPDF).

import (
	"regexp"
	"slices"
	"strings"
	"unicode"
	"unicode/utf8"
)

// DefaultRelievingLetter and DefaultServiceCertificate are the built-in wording (the text the letters
// carried before Z-27e).
const (
	DefaultRelievingLetter    = "Dear {name},\n\nThis is to confirm that you are relieved of your duties as {designation} with {company} at the close of business on {lwd}, your last working day.\n\nYour full-and-final settlement is handled separately, and its statement is issued once it is approved.\n\nWe thank you for your contribution and wish you well."
	DefaultServiceCertificate = "To whom it may concern\n\nThis is to certify that {name} (employee code {code}) was employed with {company} as {designation} from {joined} to {lwd}.\n\nThis certificate is issued at the employee's request on leaving the company."
)

// letterPlaceholders are the names a letter may use, in braces.
var letterPlaceholders = []string{"name", "code", "designation", "company", "joined", "lwd"}

var (
	placeholder = regexp.MustCompile(`\{([^{}]*)\}`)
	paragraphs  = regexp.MustCompile(`\n[ \t]*\n+`)
)

// normalizeLetter checks a letter's wording as the web form does: line breaks as \n, trimmed, 1 to
// 4,000 characters, no control character but the line break, and braces only around a placeholder.
// It answers the stored text, or a message.
func normalizeLetter(typed string) (string, string) {
	t := strings.TrimSpace(strings.ReplaceAll(strings.ReplaceAll(typed, "\r\n", "\n"), "\r", "\n"))
	switch {
	case t == "":
		return "", "Write the letter, or use the built-in wording."
	case utf8.RuneCountInString(t) > 4000:
		return "", "Keep the letter to 4,000 characters."
	case strings.ContainsFunc(t, func(r rune) bool { return r != '\n' && unicode.IsControl(r) }):
		return "", "Remove tabs and other control characters; use line breaks only."
	}
	for _, m := range placeholder.FindAllStringSubmatch(t, -1) {
		if !slices.Contains(letterPlaceholders, m[1]) {
			return "", `"` + m[0] + `" is not a placeholder. Use {name}, {code}, {designation}, {company}, {joined} or {lwd}.`
		}
	}
	if strings.ContainsAny(placeholder.ReplaceAllString(t, ""), "{}") {
		return "", "Use braces only around a placeholder."
	}
	return t, ""
}

// fillLetter puts the values in the wording and splits it into paragraphs. A designation not on
// record reads "an employee".
func fillLetter(wording string, values map[string]string) []string {
	if values["designation"] == "" {
		values["designation"] = "an employee"
	}
	text := placeholder.ReplaceAllStringFunc(wording, func(m string) string { return values[m[1:len(m)-1]] })
	var out []string
	for _, p := range paragraphs.Split(text, -1) {
		if p = strings.Join(strings.Fields(p), " "); p != "" {
			out = append(out, p)
		}
	}
	return out
}
