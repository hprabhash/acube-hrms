package policies

// The handbook's text (D-66): each chapter's body is plain text in a small markup, stored as
// written and rendered without HTML (the web draws it as text; the API draws it into a PDF).
//
//	## Heading           a section heading
//	- item               a bullet
//	1. item              a numbered item (any number, then ". ")
//	> note               a note
//	| a | b |            a table row (the first row is the header; a |---| row is optional)
//	(blank line)         ends a paragraph; other lines join the paragraph they are in
//
// Inline, **bold** and [text](target) links, where the target is http://, https:// or a path
// starting with "/" (not "//"). No HTML is ever stored: a "<" followed by a letter, "/", "!" or
// "?" is refused, so nothing reads as a tag, a closing tag, a comment or a processing instruction.

import (
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
)

const (
	maxChapters    = 200
	maxChapterBody = 100000
	maxChapterName = 150
)

// labelPattern is a version label such as "4" or "4.2" or "4.2.1" (the database's check). No
// leading zeros, so "4.02" and "4.2" can never be two versions that look alike.
var labelPattern = regexp.MustCompile(`^(0|[1-9][0-9]{0,3})(\.(0|[1-9][0-9]{0,3})){0,2}$`)

var (
	rawTag   = regexp.MustCompile(`<[A-Za-z/!?]`)
	linkSpan = regexp.MustCompile(`\[([^\]\n]*)\]\(([^)\n]*)\)`)
	numbered = regexp.MustCompile(`^([0-9]{1,4})\. (.*)$`)
)

// chapterIn is a checked chapter, ready to store.
type chapterIn struct {
	title, body string
	changed     bool
	note        *string
}

// checkLabel trims a version label; empty is none; anything else not like "4.2" is refused.
func checkLabel(label *string) (*string, error) {
	if label == nil {
		return nil, nil
	}
	l := strings.TrimSpace(*label)
	if l == "" {
		return nil, nil
	}
	if !labelPattern.MatchString(l) {
		return nil, module.Invalid("/versionLabel", "invalid", `Write the version as numbers and dots, such as "4.2".`)
	}
	return &l, nil
}

// checkChapters checks every chapter (pointers /chapters/{i}/...), numbering them from 1 in order.
func checkChapters(in []api.PolicyChapterInput) ([]chapterIn, error) {
	if len(in) > maxChapters {
		return nil, module.Invalid("/chapters", "too_many", fmt.Sprintf("Keep to %d chapters.", maxChapters))
	}
	out := make([]chapterIn, 0, len(in))
	for i, c := range in {
		at := fmt.Sprintf("/chapters/%d", i)
		title := strings.TrimSpace(c.Title)
		if n := utf8.RuneCountInString(title); n < 1 || n > maxChapterName || !plainText(title, false) || rawTag.MatchString(title) {
			return nil, module.Invalid(at+"/title", "invalid", fmt.Sprintf("Give the chapter a title of 1 to %d characters.", maxChapterName))
		}
		body, err := checkBody(c.Body, at+"/body")
		if err != nil {
			return nil, err
		}
		note, err := optionalText(c.ChangeNote, at+"/changeNote", "Keep the note on what changed to 500 characters.")
		if err != nil {
			return nil, err
		}
		out = append(out, chapterIn{title: title, body: body, changed: c.Changed != nil && *c.Changed, note: note})
	}
	return out, nil
}

// checkBody normalises line breaks and tabs and refuses an empty, overlong or unsafe body.
func checkBody(raw, pointer string) (string, error) {
	body := strings.ReplaceAll(strings.ReplaceAll(raw, "\r\n", "\n"), "\r", "\n")
	body = strings.ReplaceAll(body, "\t", " ")
	body = strings.TrimRight(body, " \n")
	if strings.TrimSpace(body) == "" || utf8.RuneCountInString(body) > maxChapterBody {
		return "", module.Invalid(pointer, "invalid", fmt.Sprintf("Write the chapter's text, up to %d characters.", maxChapterBody))
	}
	if !plainText(body, true) {
		return "", module.Invalid(pointer, "invalid", "Remove the control characters from the text.")
	}
	if rawTag.MatchString(body) {
		return "", module.Invalid(pointer, "html", `The text is plain: remove the HTML ("<" followed by a letter). Use the handbook's markup instead.`)
	}
	for _, target := range linkTargets(body) {
		if !safeLink(target) {
			return "", module.Invalid(pointer, "link", "Links go to an https address, or to a page of the app starting with /.")
		}
	}
	return body, nil
}

// linkTargets is what follows every "](" up to the next ")" or line end, each "](" on its own.
// Checking every one, not only the spans one scan finds, means no way of splitting the text (on
// "**" or otherwise) can turn up a link target that was never checked (security review of D-66).
func linkTargets(body string) []string {
	var out []string
	for i := 0; ; {
		at := strings.Index(body[i:], "](")
		if at < 0 {
			return out
		}
		start := i + at + 2
		end := strings.IndexAny(body[start:], ")\n")
		if end < 0 {
			end = len(body) - start
		}
		out = append(out, body[start:start+end])
		i = start
	}
}

// safeLink is an https address or a path of the app ("/x", never "//host"). Plain http is refused:
// the handbook links only to encrypted addresses.
func safeLink(target string) bool {
	t := strings.TrimSpace(target)
	if t == "" || strings.ContainsAny(t, " \"'<>\\") {
		return false
	}
	l := strings.ToLower(t)
	switch {
	case strings.HasPrefix(l, "https://") && len(l) > len("https://"):
		return true
	case strings.HasPrefix(t, "/") && !strings.HasPrefix(t, "//"):
		return true
	}
	return false
}

// ---- Parsing, for the PDF ----

type blockKind int

const (
	blockParagraph blockKind = iota
	blockHeading
	blockBullet
	blockNumbered
	blockNote
	blockTable
)

// block is one piece of a chapter's body.
type block struct {
	kind   blockKind
	text   string     // the inline text (not for tables)
	number string     // a numbered item's number
	rows   [][]string // a table's rows, the header first
}

// span is a run of inline text: bold or not, and a link's target if it is one.
type span struct {
	text string
	bold bool
	link string
}

// parseBody splits a body into blocks. Unknown shapes are paragraphs, so nothing is lost.
func parseBody(body string) []block {
	var out []block
	var para []string
	var table [][]string
	flushPara := func() {
		if len(para) > 0 {
			out = append(out, block{kind: blockParagraph, text: strings.Join(para, " ")})
			para = nil
		}
	}
	flushTable := func() {
		if len(table) > 0 {
			out = append(out, block{kind: blockTable, rows: table})
			table = nil
		}
	}
	for _, raw := range strings.Split(body, "\n") {
		line := strings.TrimSpace(raw)
		if len(line) >= 2 && strings.HasPrefix(line, "|") && strings.HasSuffix(line, "|") {
			flushPara()
			cells := strings.Split(line[1:len(line)-1], "|")
			for i := range cells {
				cells[i] = strings.TrimSpace(cells[i])
			}
			if !separatorRow(cells) {
				table = append(table, cells)
			}
			continue
		}
		flushTable()
		switch {
		case line == "":
			flushPara()
		case strings.HasPrefix(line, "## "):
			flushPara()
			out = append(out, block{kind: blockHeading, text: strings.TrimSpace(line[3:])})
		case strings.HasPrefix(line, "- "):
			flushPara()
			out = append(out, block{kind: blockBullet, text: strings.TrimSpace(line[2:])})
		case strings.HasPrefix(line, "> "), line == ">":
			flushPara()
			out = append(out, block{kind: blockNote, text: strings.TrimSpace(strings.TrimPrefix(line, ">"))})
		default:
			if m := numbered.FindStringSubmatch(line); m != nil {
				flushPara()
				out = append(out, block{kind: blockNumbered, number: m[1], text: strings.TrimSpace(m[2])})
				continue
			}
			para = append(para, line)
		}
	}
	flushPara()
	flushTable()
	return out
}

// separatorRow is a table's |---|:--:| line.
func separatorRow(cells []string) bool {
	for _, c := range cells {
		if strings.Trim(c, "-: ") != "" || !strings.Contains(c, "-") {
			return false
		}
	}
	return len(cells) > 0
}

// parseInline splits text into bold, plain and link spans. A "**" without its pair is text.
func parseInline(text string) []span {
	var out []span
	add := func(s string, bold bool, link string) {
		if s == "" {
			return
		}
		if n := len(out); n > 0 && out[n-1].bold == bold && out[n-1].link == "" && link == "" {
			out[n-1].text += s
			return
		}
		out = append(out, span{text: s, bold: bold, link: link})
	}
	plain := func(s string, bold bool) {
		rest := s
		for {
			loc := linkSpan.FindStringSubmatchIndex(rest)
			if loc == nil {
				add(rest, bold, "")
				return
			}
			add(rest[:loc[0]], bold, "")
			label, target := rest[loc[2]:loc[3]], rest[loc[4]:loc[5]]
			if safeLink(target) {
				if label == "" {
					label = target
				}
				add(label, bold, strings.TrimSpace(target))
			} else {
				add(rest[loc[0]:loc[1]], bold, "")
			}
			rest = rest[loc[1]:]
		}
	}
	parts := strings.Split(text, "**")
	if len(parts)%2 == 0 {
		// An odd number of "**": the last one is plain text.
		last := len(parts) - 1
		parts[last-1] = parts[last-1] + "**" + parts[last]
		parts = parts[:last]
	}
	for i, p := range parts {
		plain(p, i%2 == 1)
	}
	return out
}
