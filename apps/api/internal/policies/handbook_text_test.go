package policies

import (
	"bytes"
	"context"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"testing"
	"time"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/authn"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/pdf"
)

// D-66: the handbook's markup, its checks and the PDF drawn from it.

func TestParseBody(t *testing.T) {
	body := "Intro line one\nline two\n\n## Leave\n- 18 days\n- Carry **5**\n12. Apply\n> Ask HR.\n| Kind | Days |\n|---|:-:|\n| Annual | 18 |\nAfter"
	got := parseBody(body)
	want := []struct {
		kind blockKind
		text string
	}{
		{blockParagraph, "Intro line one line two"}, {blockHeading, "Leave"}, {blockBullet, "18 days"}, {blockBullet, "Carry **5**"},
		{blockNumbered, "Apply"}, {blockNote, "Ask HR."}, {blockTable, ""}, {blockParagraph, "After"},
	}
	if len(got) != len(want) {
		t.Fatalf("blocks: %+v", got)
	}
	for i, w := range want {
		if got[i].kind != w.kind || got[i].text != w.text {
			t.Fatalf("block %d: %+v, want %+v", i, got[i], w)
		}
	}
	if got[4].number != "12" {
		t.Fatalf("number: %q", got[4].number)
	}
	if rows := got[6].rows; len(rows) != 2 || rows[0][0] != "Kind" || rows[1][1] != "18" {
		t.Fatalf("table without its separator row: %+v", rows)
	}
}

func TestParseInline(t *testing.T) {
	got := parseInline("A **bold** [site](https://example.com) and [app](/leave) and [bad](javascript:x) **open")
	want := []span{{text: "A "}, {text: "bold", bold: true}, {text: " "}, {text: "site", link: "https://example.com"}, {text: " and "},
		{text: "app", link: "/leave"}, {text: " and [bad](javascript:x) **open"}}
	if len(got) != len(want) {
		t.Fatalf("spans: %+v", got)
	}
	for i := range want {
		if got[i] != want[i] {
			t.Fatalf("span %d: %+v, want %+v", i, got[i], want[i])
		}
	}
}

func pointerOf(t *testing.T, err error) string {
	t.Helper()
	if err == nil {
		return ""
	}
	_, p, ok := authn.Refusal(context.Background(), err)
	if !ok || len(p.Errors) == 0 {
		t.Fatalf("not a field refusal: %v", err)
	}
	return p.Errors[0].Pointer + " " + p.Errors[0].Code
}

func TestCheckChapters(t *testing.T) {
	yes := true
	ok, err := checkChapters([]api.PolicyChapterInput{{Title: " Welcome ", Body: "Hi\r\n\tthere\n\n", Changed: &yes}})
	if err != nil || ok[0].title != "Welcome" || ok[0].body != "Hi\n there" || !ok[0].changed {
		t.Fatalf("normalised: %+v %v", ok, err)
	}
	for body, want := range map[string]string{
		"<script>x</script>":       "/chapters/0/body html",
		"a </p> b":                 "/chapters/0/body html",
		"<!-- x -->":               "/chapters/0/body html",
		"[x](javascript:alert(1))": "/chapters/0/body link",
		"[x](//evil.example)":      "/chapters/0/body link",
		"[x](data:text/html,1)":    "/chapters/0/body link",
		// Security review of 5c20cce0: a link hidden from a whole-line scan by "**".
		"[a](https://ok**[b](javascript:alert(1))": "/chapters/0/body link",
		"[a](https://ok**[b](data:text/html,x)":    "/chapters/0/body link",
		"[x](http://plain.example)":                "/chapters/0/body link",
		"[x](  javascript:alert(1))":               "/chapters/0/body link",
		"   \n ":                                   "/chapters/0/body invalid",
		strings.Repeat("a", 100001):                "/chapters/0/body invalid",
		"bell \a":                                  "/chapters/0/body invalid",
		"1 < 2 and [ok](https://x.y/z)":            "",
	} {
		_, err := checkChapters([]api.PolicyChapterInput{{Title: "T", Body: body}})
		if got := pointerOf(t, err); got != want {
			t.Errorf("%.30q: %q, want %q", body, got, want)
		}
	}
	if got := pointerOf(t, func() error {
		_, err := checkChapters([]api.PolicyChapterInput{{Title: "T", Body: "b"}, {Title: "", Body: "b"}})
		return err
	}()); got != "/chapters/1/title invalid" {
		t.Fatal(got)
	}
	// No raw HTML is stored anywhere: titles and change notes are checked too.
	tag := "<b>x</b>"
	for _, c := range []api.PolicyChapterInput{{Title: "<img src=x>", Body: "b"}, {Title: "T", Body: "b", ChangeNote: &tag}} {
		if _, err := checkChapters([]api.PolicyChapterInput{c}); err == nil {
			t.Errorf("raw HTML in %+v was accepted", c)
		}
	}
	many := make([]api.PolicyChapterInput, 201)
	if got := pointerOf(t, func() error { _, err := checkChapters(many); return err }()); got != "/chapters too_many" {
		t.Fatal(got)
	}
	for label, valid := range map[string]bool{"4": true, "4.2": true, "10.0.1": true, "v4": false, "4.": false, "1.2.3.4": false, "0.9": true, "04.2": false, "4.02": false, "4.0": true} {
		if _, err := checkLabel(&label); (err == nil) != valid {
			t.Errorf("label %q: %v", label, err)
		}
	}
}

func sampleHandbook(chapters int) handbookPDF {
	label := "4.2"
	who := "Priya HR"
	v := handbookPDF{document: "Employee handbook", label: &label, number: 3, publisher: &who,
		effective: time.Date(2027, 1, 1, 0, 0, 0, 0, time.UTC), published: time.Date(2026, 12, 20, 9, 0, 0, 0, time.UTC)}
	note := "Annual leave is now 20 days."
	for i := 1; i <= chapters; i++ {
		v.chapters = append(v.chapters, pdfChapter{ordinal: i, title: "Leave and holidays", changed: i%2 == 0, note: &note,
			body: "## Annual leave\nEveryone gets **20 days** a year; see [the leave page](https://example.com/leave).\n\n- Carry over up to 5\n- Ask your manager\n1. Apply in the app\n2. Wait for approval\n> Ask HR about anything unclear.\n| Kind | Days |\n|---|---|\n| Annual | 20 |\n| Sick | 12 |\n" +
				strings.Repeat("A long paragraph that wraps across the page width many times over. ", 12) + "Supercalifragilisticexpialidocious" + strings.Repeat("x", 120)})
	}
	return v
}

func TestRenderHandbook(t *testing.T) {
	one := plain(renderHandbook(sampleHandbook(1)))
	if !bytes.HasPrefix(one, []byte("%PDF-1.4")) || !bytes.Contains(one, []byte("(Employee handbook) Tj")) || !bytes.Contains(one, []byte("(Page 1 of 1) Tj")) {
		t.Fatalf("one chapter: %.300s", one)
	}
	for _, want := range []string{"(1. Leave and holidays)", "(Annual leave)", "(Everyone gets) Tj", "(20 days) Tj", "(a year; see the leave page \\(https://example.com/leave\\).) Tj", "(Kind)", "Version 4.2"} {
		if !bytes.Contains(one, []byte(want)) {
			t.Errorf("missing %s", want)
		}
	}
	many := plain(renderHandbook(sampleHandbook(12)))
	pages := regexp.MustCompile(`/Type /Pages /Kids \[[^\]]*\] /Count (\d+)`).FindSubmatch(many)
	if pages == nil || string(pages[1]) == "1" {
		t.Fatalf("twelve chapters on one page? %s", pages)
	}
	n := string(pages[1])
	if !bytes.Contains(many, []byte("(Page "+n+" of "+n+") Tj")) || !bytes.Contains(many, []byte("(Changed in this version: Annual leave is now 20 days.) Tj")) {
		t.Fatalf("the last page's number, or the change mark, of %s pages", n)
	}
	if !bytes.Equal(many, plain(renderHandbook(sampleHandbook(12)))) {
		t.Fatal("the same version drew two different files")
	}
	// Outside WinAnsi prints as "?" (platform/pdf), never breaks the file.
	v := sampleHandbook(1)
	v.chapters[0].title = "छुट्टी Leave"
	if out := plain(renderHandbook(v)); !bytes.Contains(out, []byte("(1. ?????? Leave)")) {
		t.Fatal("non-WinAnsi title")
	}
	if name := pdfFileName("Employee handbook (India) / 2027", v); name != "Employee-handbook-India-2027-v4.2.pdf" {
		t.Fatal(name)
	}
	v.label = nil
	if name := pdfFileName("छुट्टी", v); name != "policy-v3.pdf" {
		t.Fatal(name)
	}
}

// A table row taller than a page continues on the next page: no line of it is drawn below the
// bottom margin (review finding, 2026-12-25).
func TestRenderHandbookSplitsATallTableRow(t *testing.T) {
	var cell strings.Builder
	for i := 0; i < 900; i++ {
		fmt.Fprintf(&cell, "t%04d ", i)
	}
	v := sampleHandbook(1)
	v.chapters[0].body = "| Rule | Detail |\n|---|---|\n| Long | " + strings.TrimSpace(cell.String()) + " |\n| After | the long row |\n"
	out := plain(renderHandbook(v))
	for _, tok := range []string{"t0000", "t0450", "t0899", "the long row"} {
		if !bytes.Contains(out, []byte(tok)) {
			t.Fatalf("%s is not in the PDF", tok)
		}
	}
	// Text in the table's size: its baseline, in PDF coordinates, stays above the bottom margin.
	floor := pdf.PageHeight - pdfBottom
	lines := regexp.MustCompile(`/F[12] 9\.5 Tf [0-9.]+ (-?[0-9.]+) Td`).FindAllSubmatch(out, -1)
	if len(lines) < 60 {
		t.Fatalf("table lines found: %d", len(lines))
	}
	for _, m := range lines {
		y, err := strconv.ParseFloat(string(m[1]), 64)
		if err != nil || y < floor {
			t.Fatalf("a table line is drawn at y=%s, below the bottom margin (%.2f)", m[1], floor)
		}
	}
}
