package module

import (
	"net/http"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
)

// Problem is a refusal written through httpx. Module packages give it the Visit methods
// their operations need by embedding it in a local type.
type Problem struct {
	R *http.Request
	P httpx.Problem
}

// Write writes the problem.
func (x Problem) Write(w http.ResponseWriter) error {
	httpx.WriteProblem(w, x.R, x.P)
	return nil
}
