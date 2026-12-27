package payroll

// The declaration reminder (UX-D-039; owner decision D-80 (7); Declarations "Remind pending"):
// payroll tells each employee of the declarations list whose declaration for the tax year is not
// submitted, in the app and by email, at most once a day per person.

import (
	"context"
	"errors"
	"net/http"
	"slices"
	"strconv"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/module"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
)

func (x problem) VisitRemindTaxDeclarationsResponse(w http.ResponseWriter) error { return x.Write(w) }

func (h *Handlers) RemindTaxDeclarations(ctx context.Context, req api.RemindTaxDeclarationsRequestObject) (api.RemindTaxDeclarationsResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("payroll: no body")
	}
	var out api.ReminderResult
	err := h.Write(ctx, func(ctx context.Context, tx db.Tx, b db.Binding) error {
		// The list as the caller reads it, its read check included.
		list, err := taxDeclarationList(ctx, tx, &req.Body.TaxYear)
		if err != nil {
			return err
		}
		var named []string
		if req.Body.EmployeeIds != nil {
			for _, id := range *req.Body.EmployeeIds {
				named = append(named, id.String())
			}
		}
		var waiting []string
		for _, r := range list.Data {
			id := r.Employee.Id.String()
			if r.Status != api.TaxDeclarationListItemStatusSubmitted && (named == nil || slices.Contains(named, id)) {
				waiting = append(waiting, id)
			}
		}
		year := strconv.Itoa(list.TaxYear)
		told, already, err := module.Remind(ctx, tx, b, module.Reminder{Kind: "tax_declaration", Item: year, Waiting: waiting,
			Notice: module.Notice{Type: "tax.declaration_reminder", Params: map[string]string{"year": year}}})
		if err != nil {
			return err
		}
		out = api.ReminderResult{Reminded: told, AlreadyToday: already}
		if named != nil {
			out.NotPending = len(named) - len(waiting)
		}
		return nil
	})
	if pr, ok, err := declAnswer(ctx, err); ok || err != nil {
		return pr, err
	}
	return api.RemindTaxDeclarations200JSONResponse{Body: out}, nil
}
