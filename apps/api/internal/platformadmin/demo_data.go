package platformadmin

// D-86 (IMP-415): demo data for a company marked Demo when it was created. The platform admin types
// the password the demo users share; it is checked by the normal password rules, hashed, held in
// memory for the load and never logged or returned.

import (
	"context"
	"errors"
	"net/http"

	openapi_types "github.com/oapi-codegen/runtime/types"

	"github.com/hprabhash/acube-hrms/apps/api/internal/api"
	"github.com/hprabhash/acube-hrms/apps/api/internal/demodata"
	"github.com/hprabhash/acube-hrms/apps/api/internal/identity/password"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/db"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/httpx"
	"github.com/hprabhash/acube-hrms/apps/api/internal/platform/ratelimit"
)

// DemoLoader runs a started load in the background; *demodata.Loader implements it.
type DemoLoader interface {
	Start(s db.DemoDataStart, password, passwordHash string) error
}

func demoDataBody(s db.DemoDataState) api.DemoData {
	out := api.DemoData{State: api.DemoDataState(s.Status), Problem: s.Problem, StartedAt: utcPtr(s.StartedAt), FinishedAt: utcPtr(s.FinishedAt),
		Steps: []api.DemoDataStep{}, Users: []api.DemoDataUser{}}
	for i, st := range demodata.Steps() {
		out.Steps = append(out.Steps, api.DemoDataStep{Key: st.Key, Title: st.Title, Done: s.Status == "loaded" || i < s.StepsDone})
	}
	for _, u := range demodata.Users(s.Slug) {
		out.Users = append(out.Users, api.DemoDataUser{Email: openapi_types.Email(u.Email), DisplayName: u.DisplayName, Role: u.RoleName, SetsUpTwoStep: u.SetsUpTwoStep})
	}
	return out
}

// demoState reads a demo company's load; 404 for an unknown company or one that is not demo.
func (h *Handlers) demoState(ctx context.Context, tok, id string) (api.DemoData, error) {
	s, err := h.DB.DemoData(ctx, tok, id)
	if err != nil {
		return api.DemoData{}, err
	}
	if s == nil || !s.Demo {
		return api.DemoData{}, refuse(httpx.NotFound())
	}
	return demoDataBody(*s), nil
}

// GetTenantDemoData implements getTenantDemoData.
func (h *Handlers) GetTenantDemoData(ctx context.Context, req api.GetTenantDemoDataRequestObject) (api.GetTenantDemoDataResponseObject, error) {
	var out api.DemoData
	err := func() error {
		c, err := h.guard(ctx, true, false, ratelimit.StandardRead)
		if err != nil {
			return err
		}
		out, err = h.demoState(ctx, c.tok, req.TenantId.String())
		return err
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.GetTenantDemoData200JSONResponse{Body: out}, nil
}

// demoPassword checks the shared password for every demo user (BR-SEC-001).
func demoPassword(pw, slug string) error {
	for _, u := range demodata.Users(slug) {
		code := ""
		switch err := password.Check(pw, u.Email); {
		case errors.Is(err, password.ErrTooShort):
			code = "too_short"
		case errors.Is(err, password.ErrTooLong):
			code = "too_long"
		case errors.Is(err, password.ErrIsEmail):
			code = "not_allowed"
		case err != nil:
			code = "invalid"
		default:
			continue
		}
		return refuse(httpx.Validation(httpx.FieldError{Pointer: "/password", Code: code, Message: "Choose a password that meets the password rules."}))
	}
	return nil
}

// LoadTenantDemoData implements loadTenantDemoData.
func (h *Handlers) LoadTenantDemoData(ctx context.Context, req api.LoadTenantDemoDataRequestObject) (api.LoadTenantDemoDataResponseObject, error) {
	if req.Body == nil {
		return nil, errors.New("platformadmin: no request body")
	}
	var out api.DemoData
	err := func() error {
		c, err := h.guard(ctx, true, true, ratelimit.StandardWrite)
		if err != nil {
			return err
		}
		id := req.TenantId.String()
		s, err := h.DB.DemoData(ctx, c.tok, id)
		if err != nil {
			return err
		}
		if s == nil {
			return refuse(httpx.NotFound())
		}
		if s.Demo {
			if err := demoPassword(deref(req.Body.Password), s.Slug); err != nil {
				return err
			}
		}
		if h.Demo == nil {
			return refuse(httpx.Unavailable())
		}
		hash, err := h.PasswordParams.Hash(deref(req.Body.Password))
		if err != nil {
			return err
		}
		start, err := h.DB.StartDemoData(ctx, c.tok, id, len(demodata.Steps()))
		if err != nil {
			if db.SQLState(err) == db.StateNotPermitted {
				return refuse(httpx.NotFound())
			}
			return err
		}
		switch start.Outcome {
		case "started":
		case "not_demo":
			return refuse(httpx.Conflict("not_demo", "Only a company marked Demo when it was created can have demo data"))
		case "suspended":
			return refuse(httpx.Conflict("company_suspended", "Reactivate the company first"))
		case "running":
			return refuse(httpx.Conflict("demo_data_running", "The demo data is being loaded"))
		case "loaded":
			return refuse(httpx.Conflict("demo_data_loaded", "The demo data is already loaded"))
		default:
			return errors.New("platformadmin: unknown demo data outcome")
		}
		if err := h.Demo.Start(start, deref(req.Body.Password), hash); err != nil {
			return refuse(httpx.Unavailable())
		}
		out, err = h.demoState(ctx, c.tok, id)
		return err
	}()
	if p, ok := respond(ctx, err); ok {
		return p, nil
	}
	if err != nil {
		return nil, err
	}
	return api.LoadTenantDemoData202JSONResponse{Body: out}, nil
}

func (x problem) VisitGetTenantDemoDataResponse(w http.ResponseWriter) error  { return x.write(w) }
func (x problem) VisitLoadTenantDemoDataResponse(w http.ResponseWriter) error { return x.write(w) }
