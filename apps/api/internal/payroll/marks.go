package payroll

// Input fingerprints (IMP-101). When a run is computed, app.payroll_input_marks (migration 00043)
// gives a SHA-256 per category of what the computation reads, kept on the run. Asking again and
// comparing tells which inputs changed since, whoever asks, without any of the values.

import (
	"context"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

// inputCategories in the order they are reported.
var inputCategories = []string{"people", "salaries", "leave", "bank", "tax_ids", "earlier_pay", "settings"}

// changedInputs lists the categories whose fingerprint differs, in report order; none when the
// run was computed before fingerprints were kept, or when the caller may not be told.
func changedInputs(stored, now map[string]string) []string {
	out := []string{}
	if len(stored) == 0 || len(now) == 0 {
		return out
	}
	for _, c := range inputCategories {
		if stored[c] != now[c] {
			out = append(out, c)
		}
	}
	return out
}

// inputsChangedSince lists the inputs of a computed run that changed since it was computed; none
// for a run in any other state.
func inputsChangedSince(ctx context.Context, tx db.Tx, run openapi_types.UUID) ([]string, error) {
	var status string
	var stored, now map[string]string
	if err := tx.QueryRow(ctx, `SELECT status, input_marks, CASE WHEN status = 'computed' AND input_marks IS NOT NULL
		THEN app.payroll_input_marks(id) END FROM payroll_runs WHERE id = $1`, run).Scan(&status, &stored, &now); err != nil {
		return nil, err
	}
	if status != "computed" {
		return []string{}, nil
	}
	return changedInputs(stored, now), nil
}
