//go:build integration

package apitest

import (
	"net/http"
	"strings"
)

// Download fetches an export's file through its download link, as s, the person who exported it
// (owner decision D-08: export files are private to their starter). It fails the test unless both
// answer 200.
func (e *Env) Download(s Session, fileID string) []byte {
	e.T.Helper()
	type link struct{ URL string }
	l := JSON[link](e.T, e.Do(http.MethodGet, "/api/v1/files/"+fileID+"/download-link", s, nil), 200)
	w := e.Raw(http.MethodGet, l.URL, nil)
	if w.Code != 200 {
		e.T.Fatalf("download of %s: %d %s", fileID, w.Code, strings.TrimSpace(w.Body.String()))
	}
	return w.Body.Bytes()
}
